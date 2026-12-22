// 내보내기: PNG/JPG(오프스크린 고해상도), 편집 가능한 SVG, 프레임 순차 렌더 + WebCodecs + mp4-muxer MP4.
// 화면 녹화가 아니라 고정 시간 간격(1/60s)으로 한 프레임씩 그려 인코더에 넣으므로 프레임 드랍이 없다.
import { createAscii } from './generators/ascii3d';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { outputNodes } from '../state/graph';
import { runtime } from '../state/runtime';
import { useStore, type ExportFps } from '../state/store';
import type { Doc } from '../state/types';
import { FFT_SIZE, sliceMono, Spectrum } from './audio';
import { engine, reactValues } from './engine';
import { hudToSvg } from './hud';
import { lookAt } from '../state/markers';
import { buildCells, type Cell } from './quadtree';
import { lfoValue, initTrackSig, trackSignals } from './mods';
import { T, tf } from '../state/i18n';
import { exportLayers, syncLayerVideos } from './layers';
import { needsTracking, trackingParams } from './masks';
import { segmentSubject } from './subject';
import { MASK } from '../fx/params';
import { Renderer, type FrameInput } from './renderer';
import { toGray, Tracker, type Track } from './tracker';
import { layoutTypo, typoToSvg } from './typo';

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function baseName(): string {
  const src = useStore.getState().source;
  const stem = (src?.name ?? 'untitled').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w가-힣-]+/g, '_');
  return `fract_${stem}`;
}

const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2);

function sourceEl() {
  const s = engine.sourceElement;
  if (!s) throw new Error(T('내보낼 소스가 없습니다'));
  return s;
}

const glLostMsg = (): string => T('GPU 컨텍스트가 손실되어 내보내기를 중단했습니다 — 복구된 뒤 다시 시도해 주세요');

function makeRenderer(w: number, h: number): Renderer {
  // 메인 컨텍스트가 손실 중이면 GPU 리셋 중이다 — 새 컨텍스트도 대개 실패하므로 원인을 바로 알린다
  if (engine.renderer?.contextLost()) throw new Error(glLostMsg());
  const canvas = document.createElement('canvas');
  let r: Renderer;
  try {
    r = new Renderer(canvas, { preserve: true });
  } catch (e) {
    throw new Error(tf('내보내기용 WebGL 컨텍스트를 만들 수 없습니다 ({e})', { e: e instanceof Error ? e.message : String(e) }));
  }
  try {
    r.setSource(sourceEl(), engine.srcW, engine.srcH, {
      video: !!engine.video || !!engine.procedural,
      hasAlpha: useStore.getState().source?.hasAlpha ?? false,
      bgLuma: engine.analysis?.bgLuma,
      fgLuma: engine.analysis?.fgLuma,
      balance: engine.analysis?.balance,
      loLuma: engine.analysis?.loLuma,
      hiLuma: engine.analysis?.hiLuma,
    });
    r.resize(w, h);
  } catch (e) {
    r.dispose();
    throw e;
  }
  return r;
}

/** 렌더 직후 호출 — 손실된 컨텍스트의 빈 캔버스를 결과로 저장하지 않는다 */
function assertAlive(r: Renderer): void {
  if (r.contextLost()) throw new Error(glLostMsg());
}

async function prepareEffects(doc: Doc) {
  if (engine.image && outputNodes(doc).some((n) => n.enabled && n.shader?.p.fxMask === MASK.subject)) {
    await segmentSubject(engine.image);
  }
  return exportLayers(doc);
}

function stillFrame(doc: Doc, tracks: Track[]): FrameInput {
  const rv = engine.currentReact();
  return {
    doc,
    time: runtime.time,
    loop: runtime.loop,
    bass: rv.bass,
    treble: rv.treble,
    reactGlow: rv.glow,
    reactStretch: rv.stretch,
    reactHud: rv.hud,
    cells: engine.cells,
    cellsVersion: engine.cellsVersion,
    tracks,
    split: -1,
    liveStroke: null,
    signals: engine.signals,
  };
}

export function imageSize(scale: number): { w: number; h: number } {
  const max = engine.renderer?.maxTex ?? 4096;
  let w = engine.srcW * scale;
  let h = engine.srcH * scale;
  const k = Math.min(1, max / Math.max(w, h));
  w = Math.round(w * k);
  h = Math.round(h * k);
  return { w, h };
}

/** 소스 FPS 옵션을 실제 인코딩 FPS 로 확정한다(측정값이 없으면 30) */
export function resolveFps(choice: ExportFps, measured = engine.srcFps): number {
  if (choice !== 'source') return choice;
  if (!measured) return 30;
  return Math.max(12, Math.min(60, Math.round(measured)));
}

/** MP4 출력 크기 — 패널 표기와 인코더가 같은 값을 쓰도록 한 곳에서 계산한다 */
export function mp4Size(maxSide: number): { w: number; h: number } {
  const maxTex = engine.renderer?.maxTex ?? 8192;
  const long = Math.max(1, Math.max(engine.srcW, engine.srcH));
  const k = Math.min(1, maxSide / long, maxTex / long);
  return { w: even(engine.srcW * k), h: even(engine.srcH * k) };
}

/** Freeze the source texture once. Each candidate has independent tracking, cells and feedback. */
export async function renderFrames(docs: Doc[], scale: number, capture: (canvas: HTMLCanvasElement, index: number) => void) {
  const { w, h } = imageSize(scale);
  if (Math.max(w, h) > 4096 || w * h > 12_000_000) throw new Error('Frame too large. Reduce scale.');
  const source = sourceEl();
  const time = runtime.time;
  const signals = engine.signals;
  const analysis = engine.analysis;
  const aspect = engine.srcW / engine.srcH;
  const sample = docs.some((doc) => outputNodes(doc).some(needsTracking)) ? engine.sample(160) : null;
  const gray = sample && toGray(sample);
  const r = makeRenderer(w, h);
  try {
    for (const [index, doc] of docs.entries()) {
      await prepareEffects(doc);
      if (source !== sourceEl()) throw new Error('Source changed during capture');
      r.clearHistory();
      let tracks: Track[] = [];
      if (sample && gray) {
        const hud = trackingParams(doc, analysis);
        if (engine.lastFrame && trackingParams(engine.lastFrame.doc, analysis) === hud) {
          tracks = engine.tracker.visible(doc.hud.maxBlobs);
        } else {
          const tracker = new Tracker();
          tracker.prime(tracker.detect(gray, sample.width, sample.height, hud));
          tracks = tracker.visible(doc.hud.maxBlobs);
        }
      }
      const rv = reactValues(doc.reactive, signals);
      r.render({
        doc, time, loop: (time % doc.reactive.loopSec) / doc.reactive.loopSec,
        bass: signals.bass, treble: signals.treble,
        reactGlow: rv.glow, reactHud: rv.hud, reactStretch: rv.stretch,
        cells: buildCells(analysis, doc.stretch, aspect), cellsVersion: index,
        tracks, split: -1, liveStroke: null, signals: { ...signals, lfo: lfoValue(time, doc.lfo) },
      });
      assertAlive(r);
      capture(r.canvas, index);
    }
  } finally {
    r.dispose();
  }
}

export async function exportImage(format: 'png' | 'jpg', scale: number, transparent = false): Promise<void> {
  const st = useStore.getState();
  const { w, h } = imageSize(scale);
  const r = makeRenderer(w, h);
  try {
    const doc = lookAt(st.doc, runtime.time);
    // Freeze the glyph matte alongside the source texture, before asynchronous layer loading.
    const matte = transparent && format === 'png' && st.sources.mode === 'ascii3d' ? document.createElement('canvas') : null;
    if (matte) {
      matte.width = w;
      matte.height = h;
      matte.getContext('2d')!.drawImage(engine.procedural!.ascii.glyphs, 0, 0, w, h);
    }
    await prepareEffects(doc);
    const hudOn = outputNodes(doc).some(needsTracking);
    r.render(stillFrame(doc, hudOn ? engine.tracker.visible(doc.hud.maxBlobs) : []));
    assertAlive(r);
    if (matte) {
      const ctx = matte.getContext('2d')!;
      ctx.globalCompositeOperation = 'source-in';
      ctx.drawImage(r.canvas, 0, 0);
    }
    const blob = await new Promise<Blob | null>((res) =>
      (matte ?? r.canvas).toBlob(res, format === 'png' ? 'image/png' : 'image/jpeg', 0.94),
    );
    if (!blob) throw new Error(T('이미지 인코딩 실패'));
    download(blob, `${baseName()}_${w}x${h}.${format}`);
    st.notify(tf('{fmt} 저장 완료 · {w}×{h}', { fmt: format.toUpperCase(), w, h }));
  } finally {
    r.dispose();
  }
}

// Plain text has no alpha channel. With transparency enabled omit right-side
// paper padding, retaining leading spaces so the projected columns stay aligned.
export async function exportAscii(kind: 'copy' | 'txt' | 'html', transparent = false) {
  const { sources, notify } = useStore.getState();
  const gen = engine.procedural;
  if (sources.mode !== 'ascii3d' || !gen) throw new Error(T('Select 3D ASCII first'));
  if (kind !== 'html') {
    const text = gen.ascii.text(transparent);
    if (kind === 'copy') {
      await navigator.clipboard.writeText(text);
      notify(T('Copied plain text'));
    } else download(new Blob([text], { type: 'text/plain;charset=utf-8' }), baseName() + '.txt');
    return;
  }
  const p = sources.ascii3d;
  const image = p.scene === 'Image' || p.scene === 'SVG' ? gen.input?.toDataURL() : null;
  // No external scripts or media URLs. Only include a raster for scenes that use it.
  const options = JSON.stringify({ ...p, svg: '' }).replaceAll('<', '\\u003c');
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>FRACT · 3D ASCII</title>
<style>body{margin:0;background:${p.background};display:grid;place-items:center;height:100dvh}
canvas{max-width:100%;max-height:100dvh}</style>
<canvas width="${engine.srcW}" height="${engine.srcH}"></canvas>
<script>
const renderer = (${createAscii.toString()})(document.querySelector("canvas"));
const options = ${options};
const src = ${JSON.stringify(image)};
const input = new Image();
const duration = ${sources.duration * 1000};
function frame(ms) {
  renderer.draw(options, ms % duration / duration, src ? input : null);
  requestAnimationFrame(frame);
}
if (src) {
  input.onload = () => requestAnimationFrame(frame);
  input.src = src;
} else requestAnimationFrame(frame);
</script>`;
  download(new Blob([html], { type: 'text/html;charset=utf-8' }), baseName() + '.html');
}

// ── SVG ──────────────────────────────────────────────────────────────
const n2 = (v: number): string => (Math.round(v * 100) / 100).toString();
const hex2 = (v: number): string => v.toString(16).padStart(2, '0');

function slicesSvg(cells: Cell[], doc: Doc, W: number, H: number, px: ImageData): string {
  const strength = doc.stretch.strength / 100;
  const colorAt = (x: number, y: number): string => {
    // 미러 랩 (셰이더와 동일)
    const mx = Math.abs(((x + 1) % 2 + 2) % 2 - 1);
    const my = Math.abs(((y + 1) % 2 + 2) % 2 - 1);
    const ix = Math.min(px.width - 1, Math.max(0, Math.floor(mx * px.width)));
    const iy = Math.min(px.height - 1, Math.max(0, Math.floor(my * px.height)));
    const o = (iy * px.width + ix) * 4;
    return `#${hex2(px.data[o])}${hex2(px.data[o + 1])}${hex2(px.data[o + 2])}`;
  };
  let defs = '';
  let body = '';
  cells.forEach((c, i) => {
    const x = c.x0 * W;
    const y = c.y0 * H;
    const cw = (c.x1 - c.x0) * W;
    const ch = (c.y1 - c.y0) * H;
    const sw = c.x1 - c.x0;
    const sh = c.y1 - c.y0;
    if (c.dir === 0 || strength < 0.5) {
      // 원본 고정 셀: 소스 래스터를 뷰포트 크롭으로 배치
      body += `    <svg id="slice-${i + 1}" x="${n2(x)}" y="${n2(y)}" width="${n2(cw)}" height="${n2(ch)}" viewBox="${n2((c.x0 + c.ox * sw) * W)} ${n2((c.y0 + c.oy * sh) * H)} ${n2(cw)} ${n2(ch)}" preserveAspectRatio="none"><use href="#source"/></svg>\n`;
      return;
    }
    // 스트레치 셀: 1D 픽셀 스트립 = 그라디언트
    const stops = 10;
    const horizontal = c.dir === 1;
    let g = `    <linearGradient id="g${i + 1}" x1="0" y1="0" x2="${horizontal ? 0 : 1}" y2="${horizontal ? 1 : 0}">`;
    for (let s = 0; s <= stops; s++) {
      const f = s / stops;
      const sx = horizontal ? c.x0 + (c.ox + c.anchor) * sw : c.x0 + (c.ox + f) * sw;
      const sy = horizontal ? c.y0 + (c.oy + f) * sh : c.y0 + (c.oy + c.anchor) * sh;
      g += `<stop offset="${n2(f)}" stop-color="${colorAt(sx, sy)}"/>`;
    }
    defs += `${g}</linearGradient>\n`;
    body += `    <rect id="slice-${i + 1}" x="${n2(x)}" y="${n2(y)}" width="${n2(cw)}" height="${n2(ch)}" fill="url(#g${i + 1})"/>\n`;
  });
  return `<defs>\n${defs}  </defs>\n  <g id="slices" shape-rendering="crispEdges">\n${body}  </g>\n`;
}

export async function exportSvg(): Promise<void> {
  const st = useStore.getState();
  const doc = lookAt(st.doc, runtime.time);
  const W = engine.srcW;
  const H = engine.srcH;
  const snap = engine.snapshot(2048);
  if (!snap) throw new Error(T('내보낼 소스가 없습니다'));
  const on = (t: string): boolean => doc.pipeline.some((n) => n.type === t && n.enabled);
  const cells = engine.cells;

  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n`;
  out += `  <title>${baseName()}</title>\n`;
  out += `  <defs>\n    <image id="source" width="${W}" height="${H}" preserveAspectRatio="none" href="${snap.toDataURL('image/jpeg', 0.9)}"/>\n  </defs>\n`;
  out += `  <rect id="background" width="${W}" height="${H}" fill="${doc.bg}"/>\n`;

  if (on('stretch') && cells.length) {
    const px = snap.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, snap.width, snap.height);
    out += `  ${slicesSvg(cells, doc, W, H, px)}`;
  } else {
    out += '  <use id="source-layer" href="#source"/>\n';
  }

  // 셰이더는 벡터로 표현할 수 없으므로, 켜져 있으면 타이포/HUD 를 뺀 렌더 결과를 래스터 레이어로 얹는다.
  if (on('shader') || doc.branches.some(branch => branch.blend?.opacity)) {
    const k = Math.min(1, 2048 / Math.max(W, H));
    const r = makeRenderer(Math.round(W * k), Math.round(H * k));
    try {
      const raster: Doc = { ...doc, pipeline: doc.pipeline.filter((n) => n.type !== 'typo' && n.type !== 'hud') };
      await prepareEffects(raster);
      r.render(stillFrame(raster, engine.tracker.visible(doc.hud.maxBlobs)));
      assertAlive(r);
      out += `  <image id="shader-raster" width="${W}" height="${H}" preserveAspectRatio="none" href="${r.canvas.toDataURL('image/jpeg', 0.9)}"/>\n`;
    } finally {
      r.dispose();
    }
  }

  if (on('typo')) out += typoToSvg(layoutTypo(cells, doc.typo, W, H));
  if (on('hud')) out += hudToSvg(W, H, engine.tracker.visible(doc.hud.maxBlobs), doc.hud);
  out += '</svg>\n';

  download(new Blob([out], { type: 'image/svg+xml' }), `${baseName()}.svg`);
  st.notify(tf('SVG 저장 완료 · 슬라이스 {n}개', { n: cells.length }));
}

// ── MP4 ──────────────────────────────────────────────────────────────
export interface Mp4Options {
  format?: 'mp4' | 'webm';
  seconds: number;
  /** 긴 변 최대 px */
  maxSide: number;
  fps?: number;
  onProgress: (p: number, label: string) => void;
  signal: AbortSignal;
}

export interface Mp4Result {
  blob: Blob;
  frames: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
  hasAudio: boolean;
  audioCodec: 'aac' | 'opus' | null;
  /** 결과 파일의 호환성 경고(예: Opus-in-MP4) */
  compatWarning: string | null;
  encodeSeconds: number;
}

const VIDEO_CODECS: { codec: string; mux: 'avc' | 'vp9' | 'av1' }[] = [
  { codec: 'avc1.640033', mux: 'avc' },
  { codec: 'avc1.4d0033', mux: 'avc' },
  { codec: 'avc1.42003e', mux: 'avc' },
  { codec: 'vp09.00.40.08', mux: 'vp9' },
  { codec: 'av01.0.08M.08', mux: 'av1' },
];

const abortError = (): DOMException => new DOMException('aborted', 'AbortError');
const nextTask = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** 디코더가 응답하지 않을 때 내보내기가 영원히 멈추지 않도록 한 프레임 시크의 상한 */
const SEEK_TIMEOUT_MS = 10000;
/** 인코더 큐가 이 시간 이상 줄지 않으면 멈춘 것으로 본다 */
const ENCODER_STALL_MS = 20000;

/** 시크 완료 대기 — 취소 신호·비디오 오류·타임아웃에서 빠져나온다 */
function seekVideo(v: HTMLVideoElement, t: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2 && !v.seeking) {
      resolve();
      return;
    }
    let timer = 0;
    const cleanup = (): void => {
      window.clearTimeout(timer);
      v.removeEventListener('seeked', done);
      v.removeEventListener('error', fail);
      signal.removeEventListener('abort', onAbort);
    };
    const done = (): void => {
      cleanup();
      resolve();
    };
    const fail = (): void => {
      cleanup();
      reject(new Error(T('비디오 디코딩 오류로 내보내기를 중단했습니다')));
    };
    const onAbort = (): void => {
      cleanup();
      reject(abortError());
    };
    timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(tf('비디오 프레임을 불러오지 못했습니다 ({t}s 시크 응답 없음)', { t: t.toFixed(2) })));
    }, SEEK_TIMEOUT_MS);
    v.addEventListener('seeked', done);
    v.addEventListener('error', fail);
    signal.addEventListener('abort', onAbort);
    v.currentTime = t;
  });
}

/** 인코더 백프레셔: 큐가 limit 이하가 될 때까지 기다린다(프레임을 버리지 않는다). 취소·오류·정체를 감지한다. */
async function drainQueue(
  size: () => number,
  limit: number,
  signal: AbortSignal,
  failure: () => Error | null,
  label: string,
): Promise<void> {
  const t0 = performance.now();
  while (size() > limit) {
    if (signal.aborted) throw abortError();
    const err = failure();
    if (err) throw err;
    if (performance.now() - t0 > ENCODER_STALL_MS) throw new Error(tf('{label} 인코더가 응답하지 않습니다', { label }));
    await nextTask();
  }
}

export function mp4Supported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

type AudioCodec = 'aac' | 'opus';
interface AudioPlan {
  codec: AudioCodec;
  sampleRate: number;
  channels: number;
}

const audioCodecString = (c: AudioCodec): string => (c === 'aac' ? 'mp4a.40.2' : 'opus');
const AUDIO_BITRATE = 192000;
/** AAC 는 1024 샘플 단위로 인코딩된다 — 여러 프레임 분량을 넣어야 flush 패딩이 없는 인코더도 출력을 낸다 */
const PROBE_SAMPLES = 4096;

/** Opus-in-MP4 는 QuickTime·Final Cut·Premiere 등에서 오디오가 인식되지 않을 수 있다 */
export const opusCompatWarning = (): string =>
  T('Opus 오디오는 QuickTime·Final Cut·Premiere 등에서 인식되지 않을 수 있습니다 (Chrome·Firefox·VLC 에서는 재생됨)');

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** AAC-LC AudioSpecificConfig (인코더가 description 을 주지 않을 때 esds 에 넣는다) */
function aacSpecificConfig(sampleRate: number, channels: number): Uint8Array | null {
  const idx = AAC_RATES.indexOf(sampleRate);
  if (idx < 0) return null;
  return new Uint8Array([(2 << 3) | (idx >> 1), ((idx & 1) << 7) | (channels << 3)]);
}

/** Opus 식별 헤더(OpusHead, RFC 7845) — mp4-muxer 가 여기서 dOps 의 PreSkip 을 읽는다 */
function opusHead(channels: number, inputRate: number, preSkip = 312): Uint8Array {
  const b = new Uint8Array(19);
  const v = new DataView(b.buffer);
  b.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64]); // "OpusHead"
  v.setUint8(8, 1); // version
  v.setUint8(9, channels);
  v.setUint16(10, preSkip, true); // libopus 48kHz lookahead
  v.setUint32(12, inputRate, true);
  v.setInt16(16, 0, true); // output gain
  v.setUint8(18, 0); // channel mapping family 0 (mono/stereo)
  return b;
}

/**
 * 오디오 청크 메타의 decoderConfig.description 을 확인한다.
 * 없거나 너무 짧으면 mp4-muxer 가 Opus pre-skip 을 3840(80ms)으로 가정하거나 AAC esds 를 비운 채 쓰므로 직접 채운다.
 */
function ensureAudioDescription(
  meta: EncodedAudioChunkMetadata | undefined,
  plan: AudioPlan,
  first: boolean,
): EncodedAudioChunkMetadata | undefined {
  if (!first && !meta?.decoderConfig) return meta;
  const desc = meta?.decoderConfig?.description;
  const need = plan.codec === 'opus' ? 18 : 2;
  if (desc && desc.byteLength >= need) return meta;
  const synth = plan.codec === 'opus' ? opusHead(plan.channels, plan.sampleRate) : aacSpecificConfig(plan.sampleRate, plan.channels);
  if (!synth) return meta;
  console.info(`[FRACT] ${plan.codec} encoder gave no decoder description — using a synthesized one`);
  return {
    ...meta,
    decoderConfig: {
      codec: audioCodecString(plan.codec),
      sampleRate: plan.sampleRate,
      numberOfChannels: plan.channels,
      ...meta?.decoderConfig,
      description: synth,
    },
  };
}

/**
 * isConfigSupported 는 AAC 를 지원한다고 답해도 실제 encode 에서 실패하는 브라우저가 있다(Chrome/Windows).
 * 여러 프레임 분량의 무음을 실제로 인코딩해 보고 출력이 나오는 코덱만 쓴다.
 */
async function probeAudio(plan: AudioPlan): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  const cfg = { codec: audioCodecString(plan.codec), sampleRate: plan.sampleRate, numberOfChannels: plan.channels, bitrate: AUDIO_BITRATE };
  let enc: AudioEncoder | null = null;
  try {
    const sup = await AudioEncoder.isConfigSupported(cfg);
    if (!sup.supported) return false;
    let failed = false;
    let out = 0;
    enc = new AudioEncoder({
      output: () => {
        out++;
      },
      error: () => {
        failed = true;
      },
    });
    enc.configure(cfg);
    const half = PROBE_SAMPLES / 2;
    for (let k = 0; k < 2; k++) {
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: plan.sampleRate,
        numberOfFrames: half,
        numberOfChannels: plan.channels,
        timestamp: Math.round(((k * half) / plan.sampleRate) * 1e6),
        data: new Float32Array(half * plan.channels),
      });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    return !failed && out > 0;
  } catch {
    return false;
  } finally {
    if (enc && enc.state !== 'closed') enc.close();
  }
}

/** AAC(원본 레이트 → 48k → 44.1k) → Opus(48k) 순서로 실제 인코딩이 되는 조합을 고른다 */
async function pickAudioCodec(buffer: AudioBuffer, webm = false): Promise<AudioPlan | null> {
  const channels = Math.min(2, buffer.numberOfChannels);
  const rates = [...new Set([buffer.sampleRate, 48000, 44100])];
  for (const sampleRate of webm ? [] : rates) {
    if (await probeAudio({ codec: 'aac', sampleRate, channels })) return { codec: 'aac', sampleRate, channels };
  }
  const opus: AudioPlan = { codec: 'opus', sampleRate: 48000, channels };
  if (await probeAudio(opus)) return opus;
  return null;
}

/** 내보낼 오디오 코덱 미리보기(Export 패널 경고용) — 결과는 브라우저별로 고정이므로 캐시한다 */
const codecGuess = new Map<string, Promise<AudioCodec | null>>();
export function guessAudioCodec(sampleRate: number, channels: number, webm = false): Promise<AudioCodec | null> {
  const key = `${sampleRate}/${Math.min(2, channels)}/${webm}`;
  let p = codecGuess.get(key);
  if (!p) {
    const ch = Math.min(2, channels);
    p = (async () => {
      for (const sr of webm ? [] : [...new Set([sampleRate, 48000, 44100])]) if (await probeAudio({ codec: 'aac', sampleRate: sr, channels: ch })) return 'aac';
      return (await probeAudio({ codec: 'opus', sampleRate: 48000, channels: ch })) ? 'opus' : null;
    })();
    codecGuess.set(key, p);
  }
  return p;
}

interface AudioChunk {
  chunk: EncodedAudioChunk;
  meta?: EncodedAudioChunkMetadata;
}

/** 오디오 전체를 미리 인코딩한다(선형 보간 리샘플·짧은 오디오는 반복). 실패하면 null → 오디오 트랙만 빠진다. */
async function encodeAudio(
  buffer: AudioBuffer,
  plan: AudioPlan,
  seconds: number,
  signal: AbortSignal,
  onProgress: (f: number) => void,
): Promise<AudioChunk[] | null> {
  const chunks: AudioChunk[] = [];
  let failed = false;
  let aenc: AudioEncoder | null = null;
  try {
    aenc = new AudioEncoder({
      output: (chunk, meta) => {
        chunks.push({ chunk, meta: ensureAudioDescription(meta ?? undefined, plan, chunks.length === 0) });
      },
      error: () => {
        failed = true;
      },
    });
    aenc.configure({ codec: audioCodecString(plan.codec), sampleRate: plan.sampleRate, numberOfChannels: plan.channels, bitrate: AUDIO_BITRATE });
    const { sampleRate: sr, channels: ch } = plan;
    const srcRate = buffer.sampleRate;
    const chans: Float32Array[] = [];
    for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
    const totalSamples = Math.round(seconds * sr);
    const CHUNK = 4096;
    for (let off = 0; off < totalSamples; off += CHUNK) {
      if (signal.aborted) throw abortError();
      const n = Math.min(CHUNK, totalSamples - off);
      const data = new Float32Array(n * ch);
      for (let c = 0; c < ch; c++) {
        const src = chans[c];
        const len = src.length;
        for (let s = 0; s < n; s++) {
          const pos = ((off + s) * srcRate) / sr;
          const i0 = Math.floor(pos) % len;
          const i1 = (i0 + 1) % len;
          const fr = pos - Math.floor(pos);
          data[c * n + s] = src[i0] * (1 - fr) + src[i1] * fr;
        }
      }
      const ad = new AudioData({
        format: 'f32-planar',
        sampleRate: sr,
        numberOfFrames: n,
        numberOfChannels: ch,
        timestamp: Math.round((off / sr) * 1e6),
        data,
      });
      aenc.encode(ad);
      ad.close();
      if (aenc.encodeQueueSize > 16) {
        const enc = aenc;
        await drainQueue(() => enc.encodeQueueSize, 4, signal, () => (failed ? new Error('audio') : null), T('오디오'));
      }
      if ((off / CHUNK) % 32 === 0) {
        onProgress(off / totalSamples);
        await nextTask();
      }
    }
    await aenc.flush();
    return failed || !chunks.length ? null : chunks;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return null;
  } finally {
    if (aenc && aenc.state !== 'closed') aenc.close();
  }
}

export async function renderMp4(opts: Mp4Options): Promise<Mp4Result> {
  if (!mp4Supported()) throw new Error(T('이 브라우저는 WebCodecs(VideoEncoder)를 지원하지 않습니다'));
  const { signal } = opts;
  const st = useStore.getState();
  const webm = opts.format === 'webm';
  const generator = engine.procedural;
  const timeline = st.doc;
  const fps = Math.max(1, Math.round(opts.fps ?? (generator ? 60 : 30)));
  const total = Math.max(1, Math.round(opts.seconds * fps));
  const { w: W, h: H } = mp4Size(opts.maxSide);
  const bitrate = Math.round(Math.max(4e6, Math.min(45e6, W * H * fps * 0.11)));
  const t0 = performance.now();

  let chosen: (typeof VIDEO_CODECS)[number] | null = null;
  for (const c of VIDEO_CODECS) {
    if (webm && c.mux === 'avc') continue;
    const sup = await VideoEncoder.isConfigSupported({ codec: c.codec, width: W, height: H, bitrate, framerate: fps });
    if (sup.supported) {
      chosen = c;
      break;
    }
  }
  if (!chosen) throw new Error(T('지원되는 비디오 인코더(H.264/VP9/AV1)를 찾지 못했습니다'));
  const videoCodec = chosen;

  // 업로드한 오디오가 우선, 없으면 영상 자체의 오디오 트랙을 쓴다
  const buffer = engine.audio.buffer ?? (generator ? null : engine.audio.videoBuffer);
  let audioPlan = buffer ? await pickAudioCodec(buffer, webm) : null;
  if (signal.aborted) throw abortError();

  const wasPlaying = st.playing;
  const video = engine.video;
  const restoreTime = runtime.time;
  engine.suspended = true;
  st.ui({ playing: false });
  video?.pause();

  // engine.suspended 이후의 모든 단계(오디오·렌더러·인코더 초기화 포함)는 finally 로 프리뷰를 반드시 복원한다
  let r: Renderer | null = null;
  let venc: VideoEncoder | null = null;
  let webmMuxer: Awaited<ReturnType<typeof import('./webm').createWebm>> | undefined;
  try {
    syncLayerVideos(restoreTime, false);
    // 오디오는 영상 루프 전에 전부 인코딩해 둔다 — 실패하면 오디오 트랙만 조용히 빠진다.
    let audioChunks: AudioChunk[] = [];
    if (audioPlan && buffer) {
      const plan = audioPlan;
      opts.onProgress(0, T('오디오 인코딩'));
      const res = await encodeAudio(buffer, plan, opts.seconds, signal, (f) => opts.onProgress(f * 0.05, T('오디오 인코딩')));
      if (res) audioChunks = res;
      else audioPlan = null;
    }

    r = makeRenderer(W, H);
    if (webm) {
      const { createWebm } = await import('./webm');
      webmMuxer = await createWebm(videoCodec.mux === 'vp9' ? 'vp9' : 'av1', fps, total / fps, !!audioPlan);
    }
    const muxer = webmMuxer ?? new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: videoCodec.mux, width: W, height: H, frameRate: fps },
      audio: audioPlan ? { codec: audioPlan.codec, sampleRate: audioPlan.sampleRate, numberOfChannels: audioPlan.channels } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    // 오디오 청크를 비디오 진행에 맞춰 끼워 넣는다(mdat 인터리브 — 점진 재생·편집 툴 로딩에 유리)
    let audioIdx = 0;
    const pushAudioUntil = (us: number): void => {
      while (audioIdx < audioChunks.length && audioChunks[audioIdx].chunk.timestamp <= us) {
        const a = audioChunks[audioIdx++];
        muxer.addAudioChunk(a.chunk, a.meta);
      }
    };

    let encError: Error | null = null;
    venc = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, meta ?? undefined);
          pushAudioUntil(chunk.timestamp + (chunk.duration ?? 0));
        } catch (e) {
          encError = e instanceof Error ? e : new Error(String(e));
        }
      },
      error: (e) => {
        encError = e;
      },
    });
    venc.configure({ codec: videoCodec.codec, width: W, height: H, bitrate, framerate: fps, latencyMode: 'quality' });
    const enc = venc;

    const tracker = new Tracker();
    const spectrum = new Spectrum();
    const mono = new Float32Array(FFT_SIZE);
    let overlays = new Set<HTMLVideoElement>();
    let previous: Doc | undefined;
    let cells: Cell[] = [];
    let cellsVersion = 0;
    let hudOn = false;
    let tsig = initTrackSig();
    const dt = 1 / fps;
    let gray: Uint8Array | null = null;
    let gw = 0;
    let gh = 0;

    const sampleGray = (): void => {
      const img = engine.sample(160);
      if (!img) return;
      gray = toGray(img, gray ?? undefined);
      gw = img.width;
      gh = img.height;
    };

    const vStart = audioPlan ? 0.05 : 0;
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw abortError();
      if (encError) throw encError;
      const t = i / fps;
      const doc = lookAt(timeline, t);
      const cut = previous !== doc;
      if (cut) {
        previous = doc;
        cells = buildCells(engine.analysis, doc.stretch, engine.srcW / engine.srcH);
        cellsVersion++;
        r.clearHistory();
        tracker.reset();
        tsig = initTrackSig();
        overlays = await prepareEffects(doc);
        hudOn = outputNodes(doc).some(needsTracking) ||
          doc.mods.some(m => m.src === 'motion' || m.src === 'trackX' || m.src === 'trackY');
      }
      const rc = doc.reactive;
      const loop = (t % rc.loopSec) / rc.loopSec;

      if (generator) {
        generator.render(st.sources, t, engine.srcW, engine.srcH);
        r.updateFrame(generator.canvas);
      } else if (video) {
        await seekVideo(video, t % (video.duration || 1), signal);
        r.updateVideo(video);
      }

      for (const layer of overlays) await seekVideo(layer, t % layer.duration, signal);

      if (buffer) spectrum.process(sliceMono(buffer, t, mono), buffer.sampleRate, rc, dt);
      else spectrum.synth(loop, rc, dt);
      const rv = reactValues(rc, spectrum);

      let tracks: Track[] = [];
      if (hudOn) {
        if (cut) {
          sampleGray();
          if (gray) {
            const first = tracker.detect(gray, gw, gh, trackingParams(doc, engine.analysis));
            // 모션 모드는 첫 프레임에 이전 프레임이 없으므로 prime 대상이 없다 → 이후 프레임에서 정상 추적
            tracker.prime(first);
          }
        } else if ((generator || video) && i % Math.max(1, Math.round(fps / 30)) === 0) {
          sampleGray();
          if (gray) tracker.update(tracker.detect(gray, gw, gh, trackingParams(doc, engine.analysis)));
        }
        tracker.step(dt, doc.hud.smoothing);
        tracks = tracker.visible(doc.hud.maxBlobs);
      }
      tsig = trackSignals(tracks, tsig, dt);

      // GPU 리셋 중이면 빈 캔버스를 인코딩하게 된다 → 렌더 전후로 확인하고 중단한다
      assertAlive(r);
      r.render({
        doc,
        time: t,
        loop,
        bass: spectrum.bass,
        treble: spectrum.treble,
        reactGlow: rv.glow,
        reactStretch: rv.stretch,
        reactHud: rv.hud,
        cells,
        cellsVersion,
        tracks,
        split: -1,
        liveStroke: null,
        signals: { lfo: lfoValue(t, doc.lfo), bass: spectrum.bass, treble: spectrum.treble, level: spectrum.level, mid: spectrum.mid, rms: spectrum.rms, motion: tsig.motion, trackX: tsig.x, trackY: tsig.y },
      });
      assertAlive(r);

      const frame = new VideoFrame(r.canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      try {
        enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      } finally {
        frame.close();
      }

      await drainQueue(() => enc.encodeQueueSize, 8, signal, () => encError, T('비디오'));
      if (i % 3 === 0) {
        opts.onProgress(vStart + (i / total) * (0.94 - vStart), tf('프레임 {i} / {n}', { i: i + 1, n: total }));
        await nextTask();
      }
    }
    await enc.flush();
    if (encError) throw encError;

    // 비디오보다 뒤에 남은 오디오(마지막 프레임 이후 꼬리)를 붙인다
    opts.onProgress(0.96, T('마무리'));
    pushAudioUntil(Number.POSITIVE_INFINITY);

    await muxer.finalize();
    opts.onProgress(1, T('완료'));
    const blob = new Blob([muxer.target.buffer!], { type: webm ? 'video/webm' : 'video/mp4' });
    const hasAudio = !!audioPlan && audioChunks.length > 0;
    const audioCodec = hasAudio ? audioPlan!.codec : null;
    return {
      blob,
      frames: total,
      fps,
      width: W,
      height: H,
      codec: videoCodec.codec,
      hasAudio,
      audioCodec,
      compatWarning: !webm && audioCodec === 'opus' ? opusCompatWarning() : null,
      encodeSeconds: (performance.now() - t0) / 1000,
    };
  } finally {
    if (venc && venc.state !== 'closed') venc.close();
    await webmMuxer?.cancel()?.catch(() => undefined);
    r?.dispose();
    if (video) {
      video.currentTime = Math.min(restoreTime, (video.duration || 1) - 0.01);
    }
    engine.suspended = false;
    if (generator && generator === engine.procedural) {
      generator.render(st.sources, restoreTime, engine.srcW, engine.srcH);
      engine.renderer?.updateFrame(generator.canvas);
    }
    useStore.getState().ui({ playing: wasPlaying });
    syncLayerVideos(restoreTime, wasPlaying, lookAt(st.doc, restoreTime), engine.previewActive ? st.doc : undefined);
  }
}

export async function exportMp4(opts: Mp4Options): Promise<Mp4Result> {
  const res = await renderMp4(opts);
  download(res.blob, `${baseName()}_${res.width}x${res.height}_${res.fps}fps.${opts.format ?? 'mp4'}`);
  return res;
}
