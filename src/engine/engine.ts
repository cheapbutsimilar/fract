// 엔진 싱글턴: 소스(이미지/비디오)·클럭·오디오·트래커·쿼드트리를 묶어 requestAnimationFrame 루프로 돌린다.
// React 는 이 루프에 관여하지 않는다. 엔진은 스토어의 Doc 을 getState() 로 읽고, 60Hz 값은 runtime 에만 쓴다.
import { ProceduralSource } from './generators/source';
import { outlineImage } from './generators/ascii3d';
import type { SourceSettings } from '../state/media';
import { emitFrame, runtime } from '../state/runtime';
import { tf, tr } from '../state/i18n';
import { lookAt } from '../state/markers';
import { useStore } from '../state/store';
import type { Doc, ReactiveParams, SourceMeta } from '../state/types';
import { AudioEngine, mapReact, Spectrum } from './audio';
import { analyze, buildCells, cellAt, type Analysis, type Cell } from './quadtree';
import { lfoValue, initTrackSig, trackSignals, ZERO_SIGNALS, type Signals } from './mods';
import { needsTracking, trackingParams } from './masks';
import { syncLayerVideos } from './layers';
import { resetSubject, segmentSubject, wantsSubject, useSubject } from './subject';
import { Renderer, type FrameInput } from './renderer';
import { sameDetection, toGray, Tracker, type DetectParams } from './tracker';

const STAGE_PAD = 28;
const PREVIEW_MAX = 2560;

let sourceSeq = 0;

export function reactValues(r: ReactiveParams, s: { bass: number; treble: number; level: number }) {
  return {
    glow: mapReact(r.glow.src, r.glow.amount, s),
    stretch: 1 - r.stretch.amount + mapReact(r.stretch.src, r.stretch.amount, s),
    hud: mapReact(r.hud.src, r.hud.amount, s),
  };
}

export function stretchKey(d: Doc): string {
  const s = d.stretch;
  return `${s.complexity}|${s.density}|${s.offset}|${s.balance}|${s.seed}|${s.pinned.join(',')}|${s.flipped.join(',')}|${s.split.join(',')}`;
}

class Engine {
  readonly canvas = document.createElement('canvas');
  renderer: Renderer | null = null;
  error: string | null = null;
  readonly audio = new AudioEngine();
  readonly tracker = new Tracker();
  private specLive = new Spectrum();
  private specSynth = new Spectrum();

  private mediaImage: ImageBitmap | null = null;
  private mediaVideo: HTMLVideoElement | null = null;
  private mediaMeta: SourceMeta | null = null;
  private mediaTime = 0;
  private mediaFps = 0;
  private generator?: ProceduralSource;
  private generating = false;
  private outlineKey = '';
  get image() { return this.generating ? null : this.mediaImage; }
  get video() { return this.generating ? null : this.mediaVideo; }
  get procedural() { return this.generating ? this.generator : undefined; }
  get sourceElement() { return this.procedural?.canvas ?? this.video ?? this.image; }
  // 느린 이전 fetch/디코딩이 나중에 선택한 소스를 덮어쓰지 않도록 한다.
  private sourceRequest = 0;
  private videoUrl: string | null = null;
  srcW = 0;
  srcH = 0;
  /** 이번 프레임의 실시간 패칭 신호 (Flow 미터·미니 프리뷰도 읽는다) */
  signals: Signals = { ...ZERO_SIGNALS };
  private trackSig = initTrackSig();
  /** Flow 미니 프리뷰 루프가 도는 중인가 (preview.ts 가 설정) — 떠 있는 HUD 노드의 트래킹 여부에 쓴다 */
  previewActive = false;
  /** 마지막으로 렌더한 프레임 입력 — Flow 미니 프리뷰가 같은 상태로 저해상도 패스를 돌린다 */
  lastFrame: FrameInput | null = null;
  /** 비디오 소스의 실측 프레임레이트(없으면 0) */
  srcFps = 0;
  private fpsDeltas: number[] = [];
  private lastMediaTime = -1;
  private lastPresented = -1;
  /** 직전 프레임의 재생 위치(-1 = 기준 없음) — 룩 전환 시 플레이헤드가 0으로 튀는 것을 감지한다 */
  private prevVideoTime = -1;
  private prevClockAt = 0;

  cells: Cell[] = [];
  cellsVersion = 0;
  analysis: Analysis | null = null;
  private lastStretchRef: unknown = null;
  private lastStretchKey = '';

  private small = document.createElement('canvas');
  private smallCtx = this.small.getContext('2d', { willReadFrequently: true })!;
  private gray: Uint8Array | null = null;
  private grayW = 0;
  private grayH = 0;
  private grayStatic = false;
  private detectAcc = 1;
  private lastHudRef: DetectParams | null = null;
  private segment: Doc | null = null;

  private resetSegment(): void {
    this.tracker.reset();
    this.trackSig = initTrackSig();
    this.detectAcc = 1;
    this.lastHudRef = null;
    this.renderer?.clearHistory();
  }

  private vw = 0;
  private vh = 0;
  private resTimer = 0;
  private raf = 0;
  private last = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private newVideoFrame = false;
  private videoLiveUntil = 0;
  private audioSyncAcc = 0;
  private started = false;
  /** 내보내기 중에는 프리뷰 루프를 멈춘다 */
  suspended = false;
  /** WebGL 컨텍스트 복구 직후 — 손실 중 만들어진 썸네일 등을 다시 만들 때 쓴다(순환 import 를 피하려고 주입) */
  onGlRestored: (() => void) | null = null;

  constructor() {
    this.canvas.style.display = 'block';
    this.canvas.style.imageRendering = 'auto';
    try {
      this.renderer = new Renderer(this.canvas);
      this.renderer.resize(16, 16);
      this.renderer.onEvent = (kind) => {
        const st = useStore.getState();
        if (kind === 'lost') st.notify(tr('GPU 컨텍스트 손실 — 복구 중…', st.lang));
        else if (kind === 'failed') st.notify(tr('GPU 컨텍스트를 복구하지 못했습니다 — 페이지를 새로고침해 주세요', st.lang));
        else {
          st.notify(tr('GPU 컨텍스트가 복구되었습니다', st.lang));
          this.newVideoFrame = true;
          this.onGlRestored?.();
        }
      };
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    useStore.subscribe((s, prev) => {
      if ((s.doc !== prev.doc || s.source !== prev.source) && this.image && useSubject.getState().status === 'idle' && wantsSubject(s.doc)) {
        void segmentSubject(this.image).catch(() => s.notify(tr('피사체를 분리할 수 없습니다. 다시 시도하세요.', s.lang)));
      }
      if (s.zoom !== prev.zoom || s.view !== prev.view) this.layout(true);
      if (s.stillSeconds !== prev.stillSeconds && s.source?.kind === 'image') runtime.duration = s.stillSeconds;
      if (s.playing !== prev.playing) this.applyPlaying(s.playing);
    });
    const redraw = () => this.renderer?.invalidateOverlays();
    void Promise.all([
      document.fonts.load("500 12px 'JetBrains Mono'"),
      document.fonts.load("600 12px 'Inter Variable'"),
    ]).then(redraw, redraw);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ── 레이아웃 ────────────────────────────────────────────────────────
  setViewport(w: number, h: number): void {
    if (w === this.vw && h === this.vh) return;
    this.vw = w;
    this.vh = h;
    this.layout(false);
  }

  /** CSS 표시 크기는 즉시, 렌더 해상도(FBO 재할당)는 크기가 안정된 뒤에 갱신한다 */
  layout(immediate: boolean): void {
    if (!this.srcW || !this.vw) return;
    const state = useStore.getState();
    const zoom = state.view === 'flow' ? 1 : state.zoom;
    const fit = Math.min((this.vw - STAGE_PAD * 2) / this.srcW, (this.vh - STAGE_PAD * 2) / this.srcH);
    const cssW = Math.max(8, this.srcW * fit * zoom);
    const cssH = Math.max(8, this.srcH * fit * zoom);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    const apply = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const long = Math.min(Math.max(cssW, cssH) * dpr, Math.max(this.srcW, this.srcH), PREVIEW_MAX);
      const k = long / Math.max(this.srcW, this.srcH);
      this.renderer?.resize(this.srcW * k, this.srcH * k);
    };
    window.clearTimeout(this.resTimer);
    if (immediate || !this.renderer || this.renderer.w <= 16) apply();
    else this.resTimer = window.setTimeout(apply, 140);
  }

  // ── 소스 ────────────────────────────────────────────────────────────
  async loadFile(file: File, opts?: { muted?: boolean }): Promise<boolean> {
    const ui = useStore.getState();
    try {
      if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name)) return await this.loadVideo(file, ++this.sourceRequest, opts);
      else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif)$/i.test(file.name)) return await this.loadImage(file, file.name, ++this.sourceRequest);
      else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name)) await this.loadAudio(file);
      else {
        ui.notify(tr('지원하지 않는 파일 형식입니다 (PNG · JPG · MP4 · WebM · MP3 · WAV)', ui.lang));
        return false;
      }
      return true;
    } catch (e) {
      console.error(e);
      ui.notify(tr('파일을 열 수 없습니다: {name}', ui.lang).replace('{name}', file.name));
      return false;
    }
  }

  /** URL(퍼블릭 샘플) 로드 — 확장자/ MIME 으로 이미지·영상을 가려 받는다 */
  async loadUrl(url: string, name: string, opts?: { muted?: boolean }): Promise<boolean> {
    const request = ++this.sourceRequest;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url} ${res.status}`);
    const blob = await res.blob();
    if (request !== this.sourceRequest) return false;
    const path = url.split('?')[0].split('#')[0];
    const base = path.slice(path.lastIndexOf('/') + 1) || name;
    const video = blob.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(base) || /\.(mp4|webm|mov|m4v)$/i.test(name);
    if (video) return this.loadVideo(new File([blob], base, { type: blob.type || 'video/mp4' }), request, opts);
    return this.loadImage(blob, name, request);
  }

  // Keep the decoded media alive while the generator is active. Video is sampled
  // at the selected frame so the source also loops deterministically offline.
  async setSources(settings: SourceSettings): Promise<void> {
    const st = useStore.getState();
    const switching = settings.mode !== st.sources.mode;
    if (settings.mode === 'media' && !switching) return;
    const loadOutline = settings.mode === 'ascii3d' && settings.ascii3d.scene === 'SVG'
      && settings.ascii3d.svg !== this.outlineKey;
    if (switching || loadOutline) this.sourceRequest++;
    if (settings.mode === 'media') {
      this.generating = false;
      if (this.generator) this.generator.photo = null;
      this.setSrcFps(this.mediaFps);
      st.ui({ sources: settings, videoAudio: !!this.audio.videoBuffer });
      if (!this.mediaMeta) return this.clearSource();
      this.installSource(this.mediaMeta);
      this.seek(this.mediaTime);
      const video = this.video;
      if (video?.seeking) {
        video.addEventListener('seeked', () => {
          if (this.video === video) this.updateAnalysis();
        }, { once: true });
      } else this.updateAnalysis();
      return;
    }
    const gen = this.generator ??= new ProceduralSource();
    if (loadOutline) {
      const request = this.sourceRequest;
      const outline = await outlineImage(settings.ascii3d.svg);
      if (request !== this.sourceRequest || useStore.getState().sources.ascii3d.scene !== st.sources.ascii3d.scene) return;
      gen.outline = outline;
      this.outlineKey = settings.ascii3d.svg;
    }
    const original = this.mediaMeta;
    const aspect = original ? original.w / original.h : 16 / 9;
    const side = Math.max(1440, Math.min(1920, Math.max(original?.w ?? 0, original?.h ?? 0)));
    const w = Math.max(2, Math.round(side * Math.min(1, aspect)));
    const h = Math.max(2, Math.round(side / Math.max(1, aspect)));
    if (!this.generating) gen.photo = this.snapshot(1920);
    const time = switching ? 0 : runtime.time % settings.duration;
    gen.render(settings, time, w, h);
    if (!this.generating) {
      this.mediaTime = runtime.time;
      this.mediaFps = this.srcFps;
      this.setSrcFps(60);
      this.video?.pause();
      resetSubject();
      this.generating = true;
    }
    const name = settings.mode === 'ascii3d' ? '3D ASCII · ' + settings.ascii3d.scene : 'Hypnotic · ' + settings.hypnotic.preset;
    const meta: SourceMeta = {
      id: switching ? ++sourceSeq : st.source!.id, kind: 'procedural', name, w, h,
      duration: settings.duration, hasAlpha: false,
    };
    st.ui({ sources: settings, videoAudio: false });
    if (switching) this.installSource(meta);
    else {
      runtime.duration = settings.duration;
      runtime.time = time;
      this.renderer?.updateFrame(gen.canvas);
      this.lastHudRef = null;
      if (st.source?.name !== name || st.source.duration !== settings.duration) st.ui({ source: meta });
      if (st.source?.name !== name || st.sources.ascii3d.palette !== settings.ascii3d.palette ||
          st.sources.hypnotic.palette !== settings.hypnotic.palette || st.sources.ascii3d.text !== settings.ascii3d.text) {
        this.updateAnalysis();
      }
    }
  }

  private installSource(meta: SourceMeta): void {
    this.srcW = meta.w;
    this.srcH = meta.h;
    this.refreshAnalysis();
    if (meta.kind === 'image') meta = { ...meta, hasAlpha: this.analysis?.hasAlpha ?? false };
    this.renderer?.setSource(this.sourceElement!, meta.w, meta.h, {
      ...this.analysis, video: meta.kind !== 'image', hasAlpha: meta.hasAlpha,
    });
    this.afterSource(meta);
  }

  private releaseSource(): void {
    this.mediaMeta = null;
    if (this.generating) {
      this.generating = false;
      if (this.generator) this.generator.photo = null;
      const st = useStore.getState();
      st.ui({ sources: { ...st.sources, mode: 'media' } });
    }
    resetSubject();
    this.image?.close();
    this.mediaImage = null;
    this.setSrcFps(0);
    this.fpsDeltas = [];
    this.lastMediaTime = -1;
    this.lastPresented = -1;
    useStore.getState().ui({ videoAudio: false });
    if (this.video) {
      this.audio.detachVideo();
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      this.mediaVideo = null;
    }
    if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
    this.videoUrl = null;
  }

  private async loadImage(blob: Blob, name: string, request: number): Promise<boolean> {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    if (request !== this.sourceRequest) {
      bmp.close();
      return false;
    }
    this.releaseSource();
    this.mediaImage = bmp;
    this.installSource({ id: ++sourceSeq, kind: 'image', name, w: bmp.width, h: bmp.height, duration: 0, hasAlpha: false });
    return true;
  }

  private async loadVideo(file: File, request: number, opts?: { muted?: boolean }): Promise<boolean> {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.src = url;
    v.loop = true;
    // 샘플 영상은 오디오 트랙이 없고, 무음으로 두어야 자동재생 정책에 막히지 않는다
    v.muted = opts?.muted ?? false;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      v.addEventListener('loadeddata', () => resolve(), { once: true });
      v.addEventListener('error', () => {
        URL.revokeObjectURL(url);
        reject(new Error('video decode error'));
      }, { once: true });
    });
    // MediaRecorder 로 만든 WebM 은 길이 메타데이터가 없어 duration 이 Infinity 로 나온다 → 끝까지 시킹해 실제 길이를 얻는다.
    if (!Number.isFinite(v.duration)) {
      await new Promise<void>((resolve) => {
        const onChange = () => {
          if (Number.isFinite(v.duration)) finish();
        };
        const finish = () => {
          v.removeEventListener('durationchange', onChange);
          resolve();
        };
        v.addEventListener('durationchange', onChange);
        v.currentTime = 1e7;
        window.setTimeout(finish, 2000);
      });
      await new Promise<void>((resolve) => {
        v.addEventListener('seeked', () => resolve(), { once: true });
        v.currentTime = 0;
        window.setTimeout(resolve, 800);
      });
    }
    if (request !== this.sourceRequest) {
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      return false;
    }
    this.releaseSource();
    this.mediaVideo = v;
    this.videoUrl = url;
    const hook = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (this.mediaVideo !== v) return;
      this.newVideoFrame = true;
      if (!this.generating) this.sampleFps(v, meta);
      v.requestVideoFrameCallback(hook);
    };
    v.requestVideoFrameCallback(hook);
    // 시크 직후의 프레임 간격은 FPS 와 무관하다 → 기준점을 버린다
    v.addEventListener('seeking', () => {
      if (this.mediaVideo !== v) return;
      this.lastMediaTime = -1;
      this.lastPresented = -1;
    });
    this.audio.attachVideo(v);
    void this.audio.decodeVideoTrack(file, v).then(() => {
      if (this.video === v) useStore.getState().ui({ videoAudio: !!this.audio.videoBuffer });
    });
    this.installSource({
      id: ++sourceSeq,
      kind: 'video',
      name: file.name,
      w: v.videoWidth,
      h: v.videoHeight,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
      hasAlpha: false,
    });
    return true;
  }

  private afterSource(meta: SourceMeta): void {
    if (meta.kind !== 'procedural') this.mediaMeta = meta;
    this.resetSegment();
    this.gray = null;
    this.detectAcc = 1;
    this.prevVideoTime = -1;
    runtime.time = 0;
    runtime.duration = meta.kind === 'image' ? useStore.getState().stillSeconds : meta.duration || 1;
    this.lastStretchRef = null;
    useStore.getState().ui({ source: meta, cellMenu: null, zoom: 1 });
    this.layout(true);
    this.applyPlaying(useStore.getState().playing);
  }

  clearSource(): void {
    this.sourceRequest++;
    this.releaseSource();
    this.srcW = this.srcH = 0;
    this.analysis = null;
    this.cells = [];
    this.cellsVersion++;
    this.renderer?.clearSource();
    this.tracker.reset();
    useStore.getState().ui({ source: null, cellMenu: null });
  }

  async loadAudio(file: File): Promise<void> {
    const { duration } = await this.audio.load(file);
    this.specLive.reset();
    useStore.getState().ui({ audio: { name: file.name, duration, fromVideo: false }, timelineOpen: true });
    if (useStore.getState().playing) this.audio.play(runtime.time);
  }

  clearAudio(): void {
    this.audio.unload();
    useStore.getState().ui({ audio: null });
  }

  // ── 분석 ────────────────────────────────────────────────────────────
  /** 현재 소스 프레임을 maxSide 로 축소한 ImageData */
  sample(maxSide: number): ImageData | null {
    const src = this.sourceElement;
    if (!src || !this.srcW) return null;
    if (this.video && this.video.readyState < 2) return null;
    const k = maxSide / Math.max(this.srcW, this.srcH);
    const w = Math.max(2, Math.round(this.srcW * k));
    const h = Math.max(2, Math.round(this.srcH * k));
    if (this.small.width !== w || this.small.height !== h) {
      this.small.width = w;
      this.small.height = h;
    }
    this.smallCtx.clearRect(0, 0, w, h);
    this.smallCtx.drawImage(src, 0, 0, w, h);
    return this.smallCtx.getImageData(0, 0, w, h);
  }

  /** 원본 프레임을 2D 캔버스로 (SVG 임베드·썸네일용) */
  snapshot(maxSide: number): HTMLCanvasElement | null {
    const src = this.sourceElement;
    if (!src || !this.srcW) return null;
    const k = Math.min(1, maxSide / Math.max(this.srcW, this.srcH));
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(this.srcW * k));
    c.height = Math.max(2, Math.round(this.srcH * k));
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  refreshAnalysis(): void {
    const img = this.sample(256);
    this.analysis = img ? analyze(img) : null;
    this.lastStretchRef = null;
    this.lastStretchKey = '';
  }

  private updateAnalysis(): void {
    this.refreshAnalysis();
    this.renderer?.setAnalysis(this.analysis ?? {});
  }

  /** "다시 분할(Analyze)": 현재 프레임으로 재분석 + (잠금이 아니면) 새 시드 */
  analyzeNow(): void {
    this.updateAnalysis();
    useStore.getState().reseed();
  }

  private syncCells(doc: Doc): void {
    if (doc.stretch === this.lastStretchRef) return;
    this.lastStretchRef = doc.stretch;
    const key = stretchKey(doc);
    if (key === this.lastStretchKey && this.cells.length) return;
    this.lastStretchKey = key;
    this.cells = this.srcW ? buildCells(this.analysis, doc.stretch, this.srcW / this.srcH) : [];
    this.cellsVersion++;
    runtime.cellCount = this.cells.length;
  }

  hitCell(nx: number, ny: number): Cell | null {
    return cellAt(this.cells, nx, ny);
  }

  // ── 재생 ────────────────────────────────────────────────────────────
  private applyPlaying(playing: boolean): void {
    if (this.video) {
      if (playing) {
        this.video.play().catch(() => {
          if (!this.video) return;
          this.video.muted = true;
          void this.video.play().catch(() => undefined);
        });
      } else this.video.pause();
    }
    if (playing) this.audio.play(runtime.time);
    else this.audio.pause();
  }

  private setSrcFps(v: number): void {
    if (v === this.srcFps) return;
    this.srcFps = v;
    useStore.getState().ui({ srcFps: v });
  }

  /**
   * 소스 FPS 실측: 재생 중·시크 아님·배속 1·연속 표시 프레임(presentedFrames 차이 1)일 때만 간격을 모으고,
   * 충분한 지지를 받는 가장 짧은 간격 군집의 평균으로 추정한다(단일 이상값에 오염되지 않는다).
   */
  private sampleFps(v: HTMLVideoElement, meta: VideoFrameCallbackMetadata): void {
    const consecutive = this.lastPresented >= 0 && meta.presentedFrames - this.lastPresented === 1;
    const steady = !v.paused && !v.seeking && v.playbackRate === 1 && !this.suspended;
    if (consecutive && steady && this.lastMediaTime >= 0) {
      const d = meta.mediaTime - this.lastMediaTime;
      if (d > 1 / 250 && d < 0.5) {
        this.fpsDeltas.push(d);
        if (this.fpsDeltas.length > 90) this.fpsDeltas.shift();
        if (this.fpsDeltas.length >= 8) this.setSrcFps(estimateFps(this.fpsDeltas));
      }
    }
    this.lastPresented = meta.presentedFrames;
    this.lastMediaTime = meta.mediaTime;
  }

  seek(t: number): void {
    if (!Number.isFinite(t)) return;
    const d = runtime.duration || 1;
    const time = Math.max(0, Math.min(d - 0.001, t));
    this.resetSegment();
    runtime.time = time;
    this.prevVideoTime = time;
    this.prevClockAt = performance.now();
    if (this.video) {
      this.video.currentTime = time;
      this.newVideoFrame = true;
    }
    this.updateGenerator();
    this.audio.seek(time);
  }

  private updateGenerator(): boolean {
    const gen = this.procedural;
    if (!gen) return false;
    try {
      if (!gen.render(useStore.getState().sources, runtime.time, this.srcW, this.srcH)) return false;
      this.renderer?.updateFrame(gen.canvas);
      return true;
    } catch (err) {
      const st = useStore.getState();
      st.notify(tf('생성기를 표시할 수 없습니다: {e}', { e: err instanceof Error ? err.message : String(err) }));
      void this.setSources({ ...st.sources, mode: 'media' });
      return false;
    }
  }

  // ── 프레임 루프 ──────────────────────────────────────────────────────
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.suspended || !this.renderer || this.renderer.contextLost()) {
      this.last = now;
      // 멈춰 있는 동안 비디오가 진행·루프했을 수 있으므로 되감기 가드의 기준을 버린다
      this.prevVideoTime = -1;
      return;
    }
    const t0 = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const st = useStore.getState();


    // 클럭
    if (this.video) {
      const dur = Number.isFinite(this.video.duration) && this.video.duration > 0 ? this.video.duration : 0;
      const ct = this.video.currentTime;
      const prev = this.prevVideoTime;
      const gapMs = now - this.prevClockAt;
      // 자연스러운 루프(끝→처음)는 허용하고, 직전 프레임 이후 중간에서 0으로 튄 경우만 되돌린다.
      // 기준이 없거나(소스 교체·일시중단·컨텍스트 손실) 프레임 루프가 오래 멈췄던 경우(백그라운드 탭)에는
      // 그 사이 정상 루프가 일어났을 수 있으므로 되돌리지 않는다.
      const elapsed = this.video.paused ? 0 : (gapMs / 1000) * this.video.playbackRate;
      const reachedEnd = dur > 0 && prev + elapsed >= dur - 0.25;
      const trusted = prev >= 0 && gapMs < 250 && !reachedEnd;
      if (trusted && dur > 0 && prev > 0.75 && ct < 0.5 && prev < dur - 1) {
        this.video.currentTime = prev;
        this.newVideoFrame = true;
      } else {
        this.prevVideoTime = ct;
      }
      this.prevClockAt = now;
      runtime.time = this.video.currentTime;
      runtime.duration = dur > 0 ? dur : 1;
    } else {
      runtime.duration = this.generating ? st.sources.duration : st.source?.kind === 'image' ? st.stillSeconds : (this.audio.buffer?.duration ?? st.doc.reactive.loopSec);
      if (st.playing) runtime.time += dt;
      if (runtime.time >= runtime.duration) {
        runtime.time %= runtime.duration;
        this.audio.seek(runtime.time);
      }
      if (this.audio.el && st.playing) {
        this.audioSyncAcc += dt;
        if (this.audioSyncAcc > 1) {
          this.audioSyncAcc = 0;
          if (Math.abs(this.audio.el.currentTime - (runtime.time % (this.audio.buffer?.duration || runtime.duration))) > 0.2) this.audio.seek(runtime.time);
        }
      }
    }
    const doc = lookAt(st.doc, runtime.time);
    syncLayerVideos(runtime.time, st.playing, doc, this.previewActive ? st.doc : undefined);
    const segment = doc === st.doc ? null : doc;
    if (segment !== this.segment) {
      this.resetSegment();
      this.segment = segment;
    }
    const r = doc.reactive;
    runtime.loop = (runtime.time % r.loopSec) / r.loopSec;

    // 오디오 → 밴드
    let live = false;
    if (this.audio.hasFile || (this.video && this.audio.hasVideoAudio)) {
      const td = st.playing ? this.audio.sample() : null;
      if (td) this.specLive.process(td, this.audio.sampleRate, r, dt);
      else this.specLive.process(SILENCE, 48000, r, dt);
      if (this.specLive.level > 0.02) this.videoLiveUntil = now + 1500;
      live = this.audio.hasFile || now < this.videoLiveUntil;
    }
    if (!live) this.specSynth.synth(runtime.loop, r, dt);
    const spec = live ? this.specLive : this.specSynth;
    runtime.bands.set(spec.bands);
    runtime.bass = spec.bass;
    runtime.treble = spec.treble;
    runtime.level = spec.level;
    runtime.liveAudio = live;
    const rv = reactValues(r, spec);
    runtime.reactGlow = rv.glow;
    runtime.reactStretch = rv.stretch;
    runtime.reactHud = rv.hud;

    // 비디오 프레임 업로드
    const generatedFrame = this.updateGenerator();
    const videoFrame = this.newVideoFrame;
    if (this.video && videoFrame) {
      this.newVideoFrame = false;
      this.renderer.updateVideo(this.video);
    }

    this.syncCells(doc);

    // 검출은 재생 중 최대 30Hz, 정지 화면은 프레임이나 검출 설정이 바뀔 때만 수행한다.
    // 트래킹은 메인 체인의 HUD 가 켜져 있거나, 분기에 HUD 가 있거나, 트래킹 신호 와이어가 있거나,
    // 프리뷰 중 떠 있는 HUD 가 있을 때 돈다
    const trackWired = doc.mods.some((m) => m.src === 'motion' || m.src === 'trackX' || m.src === 'trackY');
    const hudOn =
      this.srcW > 0 &&
      (trackWired ||
        doc.pipeline.some(needsTracking) ||
        doc.branches.some((b) => b.pipeline.some(needsTracking)) ||
        // 연결 안 된(loose) HUD 는 미니 프리뷰에만 그려진다 → 프리뷰가 돌 때만 트래킹한다
        (this.previewActive && doc.loose.some(needsTracking)));
    let tracks = EMPTY_TRACKS;
    if (!hudOn && this.lastHudRef) {
      this.lastHudRef = null;
      this.tracker.reset();
    }
    if (hudOn) {
      this.detectAcc += dt;
      const hud = trackingParams(doc, this.analysis);
      const detectVideo = this.video && (this.video.paused ? videoFrame : this.detectAcc >= 1 / 30);
      if (!this.lastHudRef || !sameDetection(hud, this.lastHudRef) || detectVideo || (generatedFrame && this.detectAcc >= 1 / 30)) {
        this.detectAcc = 0;
        this.lastHudRef = hud;
        if (this.video || !this.gray || !this.grayStatic) {
          const img = this.sample(160);
          if (img) {
            this.gray = toGray(img, this.gray ?? undefined);
            this.grayW = img.width;
            this.grayH = img.height;
            this.grayStatic = !this.video && !this.generating;
          }
        }
        if (this.gray) {
          // 정지 이미지에는 이전 프레임이 없다. 앞선 검출의 히스테리시스를 비워 같은 설정이면 늘 같은 박스가 나오게 한다
          if (this.grayStatic) this.tracker.reset();
          const blobs = this.tracker.detect(this.gray, this.grayW, this.grayH, hud);
          if (this.generating ? !st.playing : !this.video || this.video.paused) this.tracker.prime(blobs);
          else this.tracker.update(blobs);
        }
      }
      this.tracker.step(dt, doc.hud.smoothing);
      tracks = this.tracker.visible(doc.hud.maxBlobs);
    }
    runtime.trackCount = tracks.length;
    this.trackSig = trackSignals(tracks, this.trackSig, dt);
    this.signals = {
      lfo: lfoValue(runtime.time, doc.lfo),
      bass: spec.bass,
      treble: spec.treble,
      mid: spec.mid,
      rms: spec.rms,
      level: spec.level,
      motion: this.trackSig.motion,
      trackX: this.trackSig.x,
      trackY: this.trackSig.y,
    };

    const f: FrameInput = {
      doc,
      time: runtime.time,
      loop: runtime.loop,
      bass: spec.bass,
      treble: spec.treble,
      reactGlow: rv.glow,
      reactStretch: rv.stretch,
      reactHud: rv.hud,
      cells: this.cells,
      cellsVersion: this.cellsVersion,
      tracks,
      // Wipe to 100% so feedback, tracking and audio continue behind the original.
      split: st.holdingOriginal ? 1 : st.compare ? runtime.split : -1,
      bypass: st.bypass,
      liveStroke: runtime.liveStroke,
      signals: this.signals,
    };
    this.renderer.render(f);
    this.lastFrame = f;

    runtime.frameMs += (performance.now() - t0 - runtime.frameMs) * 0.1;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      runtime.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    emitFrame();
  };

  /** 현재 스펙트럼 스냅샷 (정지 이미지 내보내기용) */
  currentReact(): { bass: number; treble: number; glow: number; stretch: number; hud: number } {
    return {
      bass: runtime.bass,
      treble: runtime.treble,
      glow: runtime.reactGlow,
      stretch: runtime.reactStretch,
      hud: runtime.reactHud,
    };
  }

  /** 현재 상태를 n 프레임 연속 렌더하고 매 프레임 GPU 동기화까지 기다려 프레임당 실제 비용(ms)을 잰다 */
  benchmark(n = 120): { msPerFrame: number; width: number; height: number } | null {
    const r = this.renderer;
    if (!r || !r.hasSource) return null;
    const st = useStore.getState();
    const tracks = this.tracker.visible(st.doc.hud.maxBlobs);
    const px = new Uint8Array(4);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      r.render({
        doc: st.doc,
        time: runtime.time + i / 60,
        loop: (runtime.loop + i / 360) % 1,
        bass: runtime.bass,
        treble: runtime.treble,
        reactGlow: runtime.reactGlow,
        reactStretch: runtime.reactStretch,
        reactHud: runtime.reactHud,
        cells: this.cells,
        cellsVersion: this.cellsVersion,
        tracks,
        split: -1,
        bypass: st.bypass,
        liveStroke: null,
        signals: this.signals,
      });
      // readPixels 는 GPU 파이프라인을 실제로 동기화한다(gl.finish 는 Chrome 에서 블로킹이 보장되지 않는다)
      r.gl.readPixels(0, 0, 1, 1, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px);
    }
    return { msPerFrame: (performance.now() - t0) / n, width: r.w, height: r.h };
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }
}

const COMMON_FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 90, 100, 119.88, 120];

/**
 * 프레임 간격 목록 → FPS. 정렬 후 ±12% 안에 묶이는 가장 짧은 군집 중 전체의 20% 이상을 차지하는 것을 고른다.
 * 프레임을 일부 놓쳐도(간격 2배) 군집이 갈리고, ms 반올림 타임스탬프(16/17ms)는 평균으로 상쇄된다.
 */
export function estimateFps(deltas: number[]): number {
  const sorted = [...deltas].sort((a, b) => a - b);
  const need = Math.max(3, Math.ceil(sorted.length * 0.2));
  let pick = sorted[Math.floor(sorted.length / 2)];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j < sorted.length && sorted[j] <= sorted[i] * 1.12) j++;
    if (j - i >= need) {
      let sum = 0;
      for (let k = i; k < j; k++) sum += sorted[k];
      pick = sum / (j - i);
      break;
    }
  }
  if (!(pick > 0)) return 0;
  const raw = 1 / pick;
  // 가장 가까운 표준 레이트로 맞춘다(23.976 과 24 처럼 가까운 후보끼리는 거리로 가른다)
  let best = 0;
  let bestErr = 0.015;
  for (const c of COMMON_FPS) {
    const err = Math.abs(raw - c) / c;
    if (err < bestErr) {
      best = c;
      bestErr = err;
    }
  }
  return best || Math.min(240, Math.round(raw * 100) / 100);
}

const SILENCE = new Float32Array(2048);
const EMPTY_TRACKS: ReturnType<Tracker['visible']> = [];

export const engine = new Engine();

// 개발 모드: 엔진(WebGL 컨텍스트·소스)은 싱글턴이라 핫 리로드로 교체하면 스토어와 어긋난다 → 전체 새로고침.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
