// 엔진 싱글턴: 소스(이미지/비디오)·클럭·오디오·트래커·쿼드트리를 묶어 requestAnimationFrame 루프로 돌린다.
// React 는 이 루프에 관여하지 않는다. 엔진은 스토어의 Doc 을 getState() 로 읽고, 60Hz 값은 runtime 에만 쓴다.
import { emitFrame, runtime } from '../state/runtime';
import { useStore } from '../state/store';
import type { Doc, ReactiveParams, SourceMeta } from '../state/types';
import { AudioEngine, mapReact, Spectrum } from './audio';
import { analyze, buildCells, cellAt, type Analysis, type Cell } from './quadtree';
import { Renderer, type FrameInput } from './renderer';
import { toGray, Tracker } from './tracker';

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

  image: ImageBitmap | null = null;
  video: HTMLVideoElement | null = null;
  private videoUrl: string | null = null;
  srcW = 0;
  srcH = 0;
  /** 비디오 소스의 실측 프레임레이트(없으면 0) */
  srcFps = 0;
  private fpsDeltas: number[] = [];
  private lastMediaTime = -1;
  /** 직전 프레임의 재생 위치 — 룩 전환 시 플레이헤드가 0으로 튀는 것을 감지한다 */
  private prevVideoTime = 0;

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
  private lastHudRef: unknown = null;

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

  constructor() {
    this.canvas.style.display = 'block';
    this.canvas.style.imageRendering = 'auto';
    try {
      this.renderer = new Renderer(this.canvas);
      this.renderer.resize(16, 16);
      this.renderer.onEvent = (kind) => {
        useStore.getState().notify(kind === 'lost' ? 'GPU 컨텍스트 손실 — 복구 중…' : 'GPU 컨텍스트가 복구되었습니다');
      };
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    useStore.subscribe((s, prev) => {
      if (s.zoom !== prev.zoom) this.layout(true);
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
    const zoom = useStore.getState().zoom;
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
  async loadFile(file: File): Promise<void> {
    const ui = useStore.getState();
    try {
      if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name)) await this.loadVideo(file);
      else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif)$/i.test(file.name)) await this.loadImage(file, file.name);
      else if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(file.name)) await this.loadAudio(file);
      else ui.notify('지원하지 않는 파일 형식입니다 (PNG · JPG · MP4 · WebM · MP3 · WAV)');
    } catch (e) {
      console.error(e);
      ui.notify(`파일을 열 수 없습니다: ${file.name}`);
    }
  }

  async loadUrl(url: string, name: string): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch ${url} ${res.status}`);
    const blob = await res.blob();
    await this.loadImage(blob, name);
  }

  private releaseSource(): void {
    this.image?.close();
    this.image = null;
    this.srcFps = 0;
    this.fpsDeltas = [];
    this.lastMediaTime = -1;
    if (this.video) {
      this.audio.detachVideo();
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      this.video = null;
    }
    if (this.videoUrl) URL.revokeObjectURL(this.videoUrl);
    this.videoUrl = null;
  }

  private async loadImage(blob: Blob, name: string): Promise<void> {
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    this.releaseSource();
    this.image = bmp;
    this.srcW = bmp.width;
    this.srcH = bmp.height;
    this.refreshAnalysis();
    const hasAlpha = this.analysis?.hasAlpha ?? false;
    this.renderer?.setSource(bmp, bmp.width, bmp.height, { video: false, hasAlpha, bgLuma: this.analysis?.bgLuma, fgLuma: this.analysis?.fgLuma });
    this.afterSource({ id: ++sourceSeq, kind: 'image', name, w: bmp.width, h: bmp.height, duration: 0, hasAlpha });
  }

  private async loadVideo(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.src = url;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      v.addEventListener('loadeddata', () => resolve(), { once: true });
      v.addEventListener('error', () => reject(new Error('video decode error')), { once: true });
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
    this.releaseSource();
    this.video = v;
    this.videoUrl = url;
    this.srcW = v.videoWidth;
    this.srcH = v.videoHeight;
    const hook = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (this.video !== v) return;
      this.newVideoFrame = true;
      // 소스 FPS 추정: 연속 프레임의 mediaTime 차이를 모아 중앙값을 쓴다
      if (this.lastMediaTime >= 0) {
        const d = meta.mediaTime - this.lastMediaTime;
        if (d > 0.0005 && d < 0.2) {
          this.fpsDeltas.push(d);
          if (this.fpsDeltas.length > 45) this.fpsDeltas.shift();
          if (this.fpsDeltas.length >= 8) {
            const sorted = [...this.fpsDeltas].sort((a, b) => a - b);
            const med = sorted[Math.floor(sorted.length / 2)];
            this.srcFps = med > 0 ? Math.min(120, Math.round((1 / med) * 100) / 100) : 0;
          }
        }
      }
      this.lastMediaTime = meta.mediaTime;
      v.requestVideoFrameCallback(hook);
    };
    v.requestVideoFrameCallback(hook);
    this.refreshAnalysis();
    this.renderer?.setSource(v, v.videoWidth, v.videoHeight, { video: true, hasAlpha: false, bgLuma: this.analysis?.bgLuma, fgLuma: this.analysis?.fgLuma });
    this.audio.attachVideo(v);
    void this.audio.decodeVideoTrack(file, v);
    this.afterSource({
      id: ++sourceSeq,
      kind: 'video',
      name: file.name,
      w: v.videoWidth,
      h: v.videoHeight,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
      hasAlpha: false,
    });
  }

  private afterSource(meta: SourceMeta): void {
    this.tracker.reset();
    this.gray = null;
    this.detectAcc = 1;
    this.prevVideoTime = 0;
    runtime.time = 0;
    this.lastStretchRef = null;
    useStore.getState().ui({ source: meta, cellMenu: null, zoom: 1 });
    this.layout(true);
    this.applyPlaying(useStore.getState().playing);
  }

  clearSource(): void {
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
    const src = this.video ?? this.image;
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
    const src = this.video ?? this.image;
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

  /** "다시 분할(Analyze)": 현재 프레임으로 재분석 + (잠금이 아니면) 새 시드 */
  analyzeNow(): void {
    this.refreshAnalysis();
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

  seek(t: number): void {
    const d = runtime.duration || 1;
    const time = Math.max(0, Math.min(d - 0.001, t));
    runtime.time = time;
    this.prevVideoTime = time;
    if (this.video) {
      this.video.currentTime = time;
      this.newVideoFrame = true;
    }
    this.audio.seek(time);
  }

  // ── 프레임 루프 ──────────────────────────────────────────────────────
  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (this.suspended || !this.renderer || this.renderer.lost) {
      this.last = now;
      return;
    }
    const t0 = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    const st = useStore.getState();
    const doc = st.doc;
    const r = doc.reactive;

    // 클럭
    if (this.video) {
      const dur = Number.isFinite(this.video.duration) && this.video.duration > 0 ? this.video.duration : 0;
      const ct = this.video.currentTime;
      // 자연스러운 루프(끝→처음)는 허용하고, 중간에서 0으로 되감기는 경우만 되돌린다.
      if (dur > 0 && this.prevVideoTime > 0.75 && ct < 0.5 && this.prevVideoTime < dur - 1) {
        this.video.currentTime = this.prevVideoTime;
        this.newVideoFrame = true;
      } else {
        this.prevVideoTime = ct;
      }
      runtime.time = this.video.currentTime;
      runtime.duration = dur > 0 ? dur : 1;
    } else {
      runtime.duration = this.audio.buffer ? this.audio.buffer.duration : r.loopSec;
      if (st.playing) {
        runtime.time += dt;
        if (runtime.time >= runtime.duration) runtime.time %= runtime.duration;
      }
      if (this.audio.el && st.playing) {
        this.audioSyncAcc += dt;
        if (this.audioSyncAcc > 1) {
          this.audioSyncAcc = 0;
          if (Math.abs(this.audio.el.currentTime - runtime.time) > 0.2) this.audio.seek(runtime.time);
        }
      }
    }
    runtime.loop = (runtime.time % r.loopSec) / r.loopSec;

    // 오디오 → 밴드
    let live = false;
    if (this.audio.hasFile || this.audio.hasVideoAudio) {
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
    if (this.video && this.newVideoFrame) {
      this.newVideoFrame = false;
      this.renderer.updateVideo(this.video);
    }

    this.syncCells(doc);

    // 블롭 트래킹: 검출은 30Hz(비디오)/8Hz(정지 이미지), 박스 스무딩은 매 프레임
    const hudOn = this.srcW > 0 && doc.pipeline.some((n) => n.type === 'hud' && n.enabled);
    let tracks = EMPTY_TRACKS;
    if (hudOn) {
      this.detectAcc += dt;
      const interval = this.video ? 1 / 30 : 1 / 8;
      if (this.detectAcc >= interval || doc.hud !== this.lastHudRef) {
        this.detectAcc = 0;
        this.lastHudRef = doc.hud;
        if (this.video || !this.gray || !this.grayStatic) {
          const img = this.sample(160);
          if (img) {
            this.gray = toGray(img, this.gray ?? undefined);
            this.grayW = img.width;
            this.grayH = img.height;
            this.grayStatic = !this.video;
          }
        }
        if (this.gray) this.tracker.update(this.tracker.detect(this.gray, this.grayW, this.grayH, doc.hud));
      }
      this.tracker.step(dt, doc.hud.smoothing);
      tracks = this.tracker.visible(doc.hud.maxBlobs);
    }
    runtime.trackCount = tracks.length;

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
      split: st.compare ? runtime.split : -1,
      liveStroke: runtime.liveStroke,
    };
    this.renderer.render(f);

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
        liveStroke: null,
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

const SILENCE = new Float32Array(2048);
const EMPTY_TRACKS: ReturnType<Tracker['visible']> = [];

export const engine = new Engine();

// 개발 모드: 엔진(WebGL 컨텍스트·소스)은 싱글턴이라 핫 리로드로 교체하면 스토어와 어긋난다 → 전체 새로고침.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
