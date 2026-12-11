// 내보내기: PNG/JPG(오프스크린 고해상도), 편집 가능한 SVG, 프레임 순차 렌더 + WebCodecs + mp4-muxer MP4.
// 화면 녹화가 아니라 고정 시간 간격(1/60s)으로 한 프레임씩 그려 인코더에 넣으므로 프레임 드랍이 없다.
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { runtime } from '../state/runtime';
import { useStore } from '../state/store';
import type { Doc } from '../state/types';
import { FFT_SIZE, sliceMono, Spectrum } from './audio';
import { engine, reactValues } from './engine';
import { hudToSvg } from './hud';
import type { Cell } from './quadtree';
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

function sourceEl(): ImageBitmap | HTMLVideoElement {
  const s = engine.video ?? engine.image;
  if (!s) throw new Error('내보낼 소스가 없습니다');
  return s;
}

function makeRenderer(w: number, h: number): Renderer {
  const canvas = document.createElement('canvas');
  const r = new Renderer(canvas, { preserve: true });
  r.setSource(sourceEl(), engine.srcW, engine.srcH, {
    video: !!engine.video,
    hasAlpha: useStore.getState().source?.hasAlpha ?? false,
    bgLuma: engine.analysis?.bgLuma,
    fgLuma: engine.analysis?.fgLuma,
  });
  r.resize(w, h);
  return r;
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

export type FpsChoice = 'source' | 24 | 30 | 60;

/** 소스 FPS 옵션을 실제 인코딩 FPS 로 확정한다(측정값이 없으면 30) */
export function resolveFps(choice: FpsChoice): number {
  if (choice !== 'source') return choice;
  const measured = engine.srcFps;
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

export async function exportImage(format: 'png' | 'jpg', scale: number): Promise<void> {
  const st = useStore.getState();
  const { w, h } = imageSize(scale);
  const r = makeRenderer(w, h);
  try {
    const hudOn = st.doc.pipeline.some((n) => n.type === 'hud' && n.enabled);
    r.render(stillFrame(st.doc, hudOn ? engine.tracker.visible(st.doc.hud.maxBlobs) : []));
    const blob = await new Promise<Blob | null>((res) =>
      r.canvas.toBlob(res, format === 'png' ? 'image/png' : 'image/jpeg', 0.94),
    );
    if (!blob) throw new Error('이미지 인코딩 실패');
    download(blob, `${baseName()}_${w}x${h}.${format}`);
    st.notify(`${format.toUpperCase()} 저장 완료 · ${w}×${h}`);
  } finally {
    r.dispose();
  }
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
  const doc = st.doc;
  const W = engine.srcW;
  const H = engine.srcH;
  const snap = engine.snapshot(2048);
  if (!snap) throw new Error('내보낼 소스가 없습니다');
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
  if (on('shader')) {
    const k = Math.min(1, 2048 / Math.max(W, H));
    const r = makeRenderer(Math.round(W * k), Math.round(H * k));
    try {
      const raster: Doc = { ...doc, pipeline: doc.pipeline.filter((n) => n.type !== 'typo' && n.type !== 'hud') };
      r.render(stillFrame(raster, []));
      out += `  <image id="shader-raster" width="${W}" height="${H}" preserveAspectRatio="none" href="${r.canvas.toDataURL('image/jpeg', 0.9)}"/>\n`;
    } finally {
      r.dispose();
    }
  }

  if (on('typo')) out += typoToSvg(layoutTypo(cells, doc.typo, W, H));
  if (on('hud')) out += hudToSvg(W, H, engine.tracker.visible(doc.hud.maxBlobs), doc.hud);
  out += '</svg>\n';

  download(new Blob([out], { type: 'image/svg+xml' }), `${baseName()}.svg`);
  st.notify(`SVG 저장 완료 · 슬라이스 ${cells.length}개`);
}

// ── MP4 ──────────────────────────────────────────────────────────────
export interface Mp4Options {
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
  encodeSeconds: number;
}

const VIDEO_CODECS: { codec: string; mux: 'avc' | 'vp9' | 'av1' }[] = [
  { codec: 'avc1.640033', mux: 'avc' },
  { codec: 'avc1.4d0033', mux: 'avc' },
  { codec: 'avc1.42003e', mux: 'avc' },
  { codec: 'vp09.00.40.08', mux: 'vp9' },
  { codec: 'av01.0.08M.08', mux: 'av1' },
];

function seekVideo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) {
      resolve();
      return;
    }
    const done = () => {
      v.removeEventListener('seeked', done);
      resolve();
    };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

const nextTask = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export function mp4Supported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

type AudioCodec = 'aac' | 'opus';

/**
 * isConfigSupported 는 AAC 를 지원한다고 답해도 실제 encode 에서 실패하는 브라우저가 있다(Chrome/Windows).
 * 짧은 무음 프레임을 실제로 인코딩해 보고 쓸 수 있는 코덱만 고른다.
 */
async function probeAudio(codec: AudioCodec, sampleRate: number, channels: number): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
  const cfg = { codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate, numberOfChannels: channels, bitrate: 192000 };
  try {
    const sup = await AudioEncoder.isConfigSupported(cfg);
    if (!sup.supported) return false;
    let failed = false;
    let out = 0;
    const enc = new AudioEncoder({
      output: () => {
        out++;
      },
      error: () => {
        failed = true;
      },
    });
    enc.configure(cfg);
    const n = 960;
    const ad = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: n,
      numberOfChannels: channels,
      timestamp: 0,
      data: new Float32Array(n * channels),
    });
    enc.encode(ad);
    ad.close();
    await enc.flush();
    if (enc.state !== 'closed') enc.close();
    return !failed && out > 0;
  } catch {
    return false;
  }
}

async function pickAudioCodec(buffer: AudioBuffer): Promise<{ codec: AudioCodec; sampleRate: number; channels: number } | null> {
  const channels = Math.min(2, buffer.numberOfChannels);
  if (await probeAudio('aac', buffer.sampleRate, channels)) return { codec: 'aac', sampleRate: buffer.sampleRate, channels };
  // AAC 인코딩이 없는 브라우저에서는 Opus(MP4)로 대체한다 — 대부분의 플레이어가 읽는다
  if (await probeAudio('opus', 48000, channels)) return { codec: 'opus', sampleRate: 48000, channels };
  return null;
}

export async function renderMp4(opts: Mp4Options): Promise<Mp4Result> {
  if (!mp4Supported()) throw new Error('이 브라우저는 WebCodecs(VideoEncoder)를 지원하지 않습니다');
  const st = useStore.getState();
  const doc = st.doc;
  const fps = Math.max(1, Math.round(opts.fps ?? 30));
  const total = Math.max(1, Math.round(opts.seconds * fps));
  const { w: W, h: H } = mp4Size(opts.maxSide);
  const bitrate = Math.round(Math.max(4e6, Math.min(45e6, W * H * fps * 0.11)));
  const t0 = performance.now();

  let chosen: (typeof VIDEO_CODECS)[number] | null = null;
  for (const c of VIDEO_CODECS) {
    const sup = await VideoEncoder.isConfigSupported({ codec: c.codec, width: W, height: H, bitrate, framerate: fps });
    if (sup.supported) {
      chosen = c;
      break;
    }
  }
  if (!chosen) throw new Error('지원되는 비디오 인코더(H.264/VP9/AV1)를 찾지 못했습니다');

  // 업로드한 오디오가 우선, 없으면 영상 자체의 오디오 트랙을 쓴다
  const buffer = engine.audio.buffer ?? engine.audio.videoBuffer;
  const audioCfg0 = buffer ? await pickAudioCodec(buffer) : null;
  let audioCfgSafe = audioCfg0;

  const wasPlaying = st.playing;
  const video = engine.video;
  const restoreTime = runtime.time;
  engine.suspended = true;
  st.ui({ playing: false });
  video?.pause();

  // 오디오는 영상 루프 전에 전부 인코딩해 둔다 — 실패하면 오디오 트랙만 조용히 빠진다.
  const audioChunks: { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[] = [];
  if (audioCfgSafe && buffer) {
    const codecCfg = audioCfgSafe;
    opts.onProgress(0.01, '오디오 인코딩');
    let audioErr = false;
    try {
      const { codec, sampleRate: sr, channels: ch } = codecCfg;
      const aenc = new AudioEncoder({
        output: (chunk, meta) => audioChunks.push({ chunk, meta: meta ?? undefined }),
        error: () => {
          audioErr = true;
        },
      });
      aenc.configure({ codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate: sr, numberOfChannels: ch, bitrate: 192000 });
      const srcRate = buffer.sampleRate;
      const chans: Float32Array[] = [];
      for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
      const totalSamples = Math.round(opts.seconds * sr);
      const CHUNK = 4096;
      for (let off = 0; off < totalSamples; off += CHUNK) {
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
        if (aenc.encodeQueueSize > 16) await nextTask();
      }
      await aenc.flush();
      if (aenc.state !== 'closed') aenc.close();
      if (audioErr || !audioChunks.length) {
        audioChunks.length = 0;
        audioCfgSafe = null;
      }
    } catch {
      audioChunks.length = 0;
      audioCfgSafe = null;
    }
  }

  const r = makeRenderer(W, H);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: chosen.mux, width: W, height: H, frameRate: fps },
    audio: audioCfgSafe
      ? { codec: audioCfgSafe.codec, sampleRate: audioCfgSafe.sampleRate, numberOfChannels: audioCfgSafe.channels }
      : undefined,
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encError: Error | null = null;
  const venc = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta ?? undefined),
    error: (e) => {
      encError = e;
    },
  });
  venc.configure({ codec: chosen.codec, width: W, height: H, bitrate, framerate: fps, latencyMode: 'quality' });

  try {
    const tracker = new Tracker();
    const spectrum = new Spectrum();
    const mono = new Float32Array(FFT_SIZE);
    const hudOn = doc.pipeline.some((n) => n.type === 'hud' && n.enabled);
    const rc = doc.reactive;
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

    for (let i = 0; i < total; i++) {
      if (opts.signal.aborted) throw new DOMException('aborted', 'AbortError');
      if (encError) throw encError;
      const t = i * dt;
      const loop = (t % rc.loopSec) / rc.loopSec;

      if (video) {
        await seekVideo(video, t % (video.duration || 1));
        r.updateVideo(video);
      }

      if (buffer) spectrum.process(sliceMono(buffer, t, mono), buffer.sampleRate, rc, dt);
      else spectrum.synth(loop, rc, dt);
      const rv = reactValues(rc, spectrum);

      let tracks: Track[] = [];
      if (hudOn) {
        if (i === 0) {
          sampleGray();
          if (gray) {
            const first = tracker.detect(gray, gw, gh, doc.hud);
            // 모션 모드는 첫 프레임에 이전 프레임이 없으므로 prime 대상이 없다 → 이후 프레임에서 정상 추적
            tracker.prime(first);
          }
        } else if (i % 2 === 0) {
          if (video) sampleGray();
          if (gray) tracker.update(tracker.detect(gray, gw, gh, doc.hud));
        }
        tracker.step(dt, doc.hud.smoothing);
        tracks = tracker.visible(doc.hud.maxBlobs);
      }

      r.render({
        doc,
        time: t,
        loop,
        bass: spectrum.bass,
        treble: spectrum.treble,
        reactGlow: rv.glow,
        reactStretch: rv.stretch,
        reactHud: rv.hud,
        cells: engine.cells,
        cellsVersion: engine.cellsVersion,
        tracks,
        split: -1,
        liveStroke: null,
      });

      const frame = new VideoFrame(r.canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();

      // 인코더 백프레셔: 큐가 쌓이면 비워질 때까지 기다린다(프레임을 버리지 않는다)
      while (venc.encodeQueueSize > 8) await nextTask();
      if (i % 3 === 0) {
        opts.onProgress((i / total) * 0.94, `프레임 ${i + 1} / ${total}`);
        await nextTask();
      }
    }
    await venc.flush();
    if (encError) throw encError;

    if (audioCfgSafe && audioChunks.length) {
      opts.onProgress(0.96, '오디오 합치기');
      for (const c of audioChunks) muxer.addAudioChunk(c.chunk, c.meta);
    }

    muxer.finalize();
    opts.onProgress(1, '완료');
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    return {
      blob,
      frames: total,
      fps,
      width: W,
      height: H,
      codec: chosen.codec,
      hasAudio: !!audioCfgSafe && audioChunks.length > 0,
      audioCodec: audioCfgSafe?.codec ?? null,
      encodeSeconds: (performance.now() - t0) / 1000,
    };
  } finally {
    if (venc.state !== 'closed') venc.close();
    r.dispose();
    if (video) {
      video.currentTime = Math.min(restoreTime, (video.duration || 1) - 0.01);
    }
    engine.suspended = false;
    useStore.getState().ui({ playing: wasPlaying });
  }
}

export async function exportMp4(opts: Mp4Options): Promise<Mp4Result> {
  const res = await renderMp4(opts);
  download(res.blob, `${baseName()}_${res.width}x${res.height}_${res.fps}fps.mp4`);
  return res;
}
