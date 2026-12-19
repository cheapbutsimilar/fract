// Flow 노드별 실시간 미니 프리뷰 허브.
// key: 파이프 노드 id(그 노드까지의 중간 결과) | 'source' | 'output'(메인 결과) | 'out:<branchId>'(분기 결과)
//
// 전용 오프스크린 Renderer 하나를 저해상도(타일 긴 변 TILE_LONG)로 돌려 모든 체인의 노드별 결과를
// 한 캔버스(아틀라스)의 타일에 복사하고, 등록된 2D 캔버스마다 해당 타일을 drawImage 로 옮긴다.
// - 활성(setActive) + 등록 캔버스 ≥ 1 + 문서가 보일 때만 자체 rAF 루프를 ~14fps 로 돈다
// - 프레임 입력은 엔진의 마지막 프레임(시간·오디오·셀·트랙·신호)을 그대로 쓴다 → 메인 화면과 같은 순간
// - readPixels 없음: GPU→2D 캔버스 복사만 한다(메인 60fps 루프를 멈추지 않는다)
import { branchOutId } from '../state/graph';
import { useStore } from '../state/store';
import type { Doc } from '../state/types';
import { engine } from './engine';
import { Renderer, type FrameInput, type TapChain } from './renderer';

export interface PreviewHub {
  /** key 의 미니 프리뷰를 이 2D 캔버스에 계속 그려 달라고 등록한다. 반환 함수로 해제. */
  attach(key: string, canvas: HTMLCanvasElement): () => void;
  /** Flow 뷰가 보일 때만 true — false 면 패스를 전혀 돌리지 않는다 */
  setActive(on: boolean): void;
}

/** 타일(노드 1개) 긴 변(px) — 기본 허브(Flow 카드) */
const TILE_LONG = 224;
/** 소스 축소본 긴 변(px) — 타일의 2배 정도면 밉맵 없이도 계단 현상이 없다 */
const FEED_LONG = 480;
/** 프리뷰 갱신 간격(ms) ≈ 14fps */
const TICK_MS = 1000 / 14;

interface HubOpts {
  /** 타일 긴 변(px) */
  tileLong: number;
  /** 소스 축소본 긴 변(px) */
  feedLong: number;
  /** 갱신 간격(ms) */
  tickMs: number;
  /** 공용 통계·엔진 플래그를 이 허브가 소유하는가(주 허브만 true) */
  primary: boolean;
}
/** 마지막 캔버스가 떨어지거나 비활성이 된 뒤 GPU 리소스를 내려놓기까지(ms) */
const IDLE_DISPOSE_MS = 10000;
/** 연속 실패가 이 횟수에 이르면 프리뷰를 끈다(같은 오류로 컨텍스트를 계속 다시 만들지 않는다) */
const MAX_FAILS = 3;
/** 반복 실패 시 재시도 간격 상한 */
const MAX_BACKOFF_MS = 8000;

/** 디버그·테스트용 통계 (UI 는 쓰지 않는다) */
export const previewStats = {
  /** 틱당 CPU 측 비용(ms, EMA) */
  ms: 0,
  ticks: 0,
  tiles: 0,
  running: false,
};

interface Slot {
  key: string;
  ctx: CanvasRenderingContext2D | null;
  /** 지금 화면에 소스 없음 상태로 지워져 있는가 */
  blank: boolean;
}

class Hub implements PreviewHub {
  private slots = new Map<HTMLCanvasElement, Slot>();
  private active = false;
  private raf = 0;
  private lastTick = 0;
  private disposeTimer = 0;
  private opts: HubOpts;

  constructor(opts: HubOpts = { tileLong: TILE_LONG, feedLong: FEED_LONG, tickMs: TICK_MS, primary: true }) {
    this.opts = opts;
  }

  private r: Renderer | null = null;
  /** 생성 실패(WebGL2 불가) — 다시 시도하지 않는다 */
  private broken = false;
  /** 렌더러에 올린 소스 id (-1 = 없음) */
  private srcId = -1;
  private feed = document.createElement('canvas');
  private feedCtx = this.feed.getContext('2d')!;
  private lastVideoTime = -1;
  /** 연속 틱 실패 횟수 (성공하면 0) */
  private fails = 0;
  /** 실패 뒤 다음 틱까지 기다릴 최소 시간(ms) — 실패할 때마다 늘어난다 */
  private backoff = 0;

  attach(key: string, canvas: HTMLCanvasElement): () => void {
    this.slots.set(canvas, { key, ctx: null, blank: false });
    this.update();
    return () => {
      const s = this.slots.get(canvas);
      if (s && s.key === key) this.slots.delete(canvas);
      this.update();
    };
  }

  setActive(on: boolean): void {
    this.active = on;
    this.update();
  }

  /** 실행 조건이 바뀌었을 때 루프를 켜거나 끈다 */
  private update(): void {
    const want = this.active && this.slots.size > 0;
    if (want) {
      window.clearTimeout(this.disposeTimer);
      this.disposeTimer = 0;
      if (!this.raf) {
        // 첫 틱은 즉시 — 카드가 뜨자마자 그림이 나오도록
        this.lastTick = 0;
        this.raf = requestAnimationFrame(this.loop);
      }
    } else {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.r && !this.disposeTimer) {
        this.disposeTimer = window.setTimeout(() => {
          this.disposeTimer = 0;
          if (!this.raf) this.release();
        }, IDLE_DISPOSE_MS);
      }
    }
    previewStats.running = !!this.raf;
    if (this.opts.primary) engine.previewActive = !!this.raf;
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.visibilityState !== 'visible') return;
    // 느린 GPU 에서는 틱 비용의 ~6배 간격으로 물러나 메인 루프 몫을 지킨다
    if (now - this.lastTick < Math.max(this.opts.tickMs, previewStats.ms * 6, this.backoff)) return;
    this.lastTick = now;
    try {
      this.tick();
      this.fails = 0;
      this.backoff = 0;
    } catch (e) {
      // 한 번의 실패로 루프 전체를 죽이지 않는다 — 렌더러를 버리고 물러난 뒤 새로 만든다.
      // 같은 오류가 반복되면(예: 이 드라이버에서 컴파일이 안 되는 셰이더) 컨텍스트를 계속 다시 만들지 않고 끈다
      console.error('[FRACT] mini preview failed:', e);
      this.release();
      this.fails++;
      // 지수 백오프(상한 MAX_BACKOFF_MS) — 영구히 끄지 않으므로 문제 노드를 지우거나 그래프가 바뀌면 다시 살아난다
      this.backoff = Math.min(MAX_BACKOFF_MS, this.opts.tickMs * 2 ** this.fails);
      if (this.fails === MAX_FAILS) console.warn('[FRACT] mini preview failing repeatedly — backing off');
    }
  };

  private ensureRenderer(): Renderer | null {
    if (this.r?.failed) this.release();
    if (this.r || this.broken) return this.r;
    try {
      this.r = new Renderer(document.createElement('canvas'), { preserve: true });
      this.srcId = -1;
    } catch (e) {
      console.warn('[FRACT] mini preview disabled:', e);
      this.broken = true;
    }
    return this.r;
  }

  private release(): void {
    this.r?.dispose();
    this.r = null;
    this.srcId = -1;
    this.lastVideoTime = -1;
  }

  private tick(): void {
    // 내보내기 중엔 GPU 를 양보한다
    if (engine.suspended) return;
    const meta = useStore.getState().source;
    const media = engine.sourceElement;
    if (!meta || !media || !engine.srcW || !engine.srcH) {
      this.blankAll();
      if (this.r && this.srcId !== -1) {
        this.r.clearSource();
        this.srcId = -1;
      }
      return;
    }
    const lf = engine.lastFrame;
    if (!lf) return;
    const r = this.ensureRenderer();
    if (!r || r.contextLost()) return;
    const t0 = performance.now();

    // 소스 동기화: 소스가 바뀔 때 축소본을 한 번 올리고, 비디오는 프레임이 진행했을 때만 다시 올린다
    const video = engine.video;
    if (meta.id !== this.srcId) {
      const k = Math.min(1, this.opts.feedLong / Math.max(engine.srcW, engine.srcH));
      const fw = Math.max(2, Math.round(engine.srcW * k));
      const fh = Math.max(2, Math.round(engine.srcH * k));
      if (video && video.readyState < 2) return;
      this.feed.width = fw;
      this.feed.height = fh;
      this.feedCtx.clearRect(0, 0, fw, fh);
      this.feedCtx.drawImage(media, 0, 0, fw, fh);
      const t = this.opts.tileLong / Math.max(fw, fh);
      r.resize(fw * t, fh * t);
      r.setSource(this.feed, fw, fh, {
        video: meta.kind !== 'image',
        hasAlpha: meta.hasAlpha,
        bgLuma: engine.analysis?.bgLuma,
        fgLuma: engine.analysis?.fgLuma,
        balance: engine.analysis?.balance,
        loLuma: engine.analysis?.loLuma,
        hiLuma: engine.analysis?.hiLuma,
      });
      this.srcId = meta.id;
      this.lastVideoTime = video ? video.currentTime : -1;
    } else if (engine.procedural) {
      this.feedCtx.drawImage(media, 0, 0, this.feed.width, this.feed.height);
      r.updateFrame(this.feed);
    } else if (video && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      this.feedCtx.drawImage(video, 0, 0, this.feed.width, this.feed.height);
      r.updateFrame(this.feed);
    }

    // 엔진 마지막 프레임 + 최신 Doc (엔진이 다음 프레임을 그리기 전의 편집도 바로 보이게)
    // Output은 엔진 캔버스에서 마커를 재생하고, 편집 카드들은 기본 그래프의 노드 ID를 쓴다.
    const doc = useStore.getState().doc;
    const f: FrameInput = { ...lf, doc, split: -1, liveStroke: null };
    const rects = r.renderTaps(f, this.plan(doc));
    if (r.contextLost()) return;

    let tiles = 0;
    for (const [c, s] of this.slots) {
      const rect = rects.get(s.key);
      if (!rect) continue;
      if (!s.ctx) {
        s.ctx = c.getContext('2d');
        if (!s.ctx) continue;
      }
      s.ctx.imageSmoothingEnabled = true;
      s.ctx.imageSmoothingQuality = 'medium';
      s.ctx.drawImage(r.canvas, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
      s.blank = false;
      tiles++;
    }
    previewStats.ticks++;
    if (this.opts.primary) {
      previewStats.tiles = tiles;
      previewStats.ms += (performance.now() - t0 - previewStats.ms) * 0.2;
    }
  }

  /** 등록된 키가 필요로 하는 곳까지만 체인을 잘라 패스 계획을 세운다 */
  private plan(doc: Doc): TapChain[] {
    const want = new Set<string>();
    for (const s of this.slots.values()) want.add(s.key);
    const list: TapChain[] = [];
    const add = (pipeline: Doc['pipeline'], outKey: string | null, blend?: TapChain['blend']) => {
      const outWanted = outKey !== null && (want.has(outKey) || !!blend);
      let last = outWanted ? pipeline.length - 1 : -1;
      if (!outWanted) for (let i = pipeline.length - 1; i >= 0; i--) if (want.has(pipeline[i].id) || want.has(`before:${pipeline[i].id}`)) {
        last = i;
        break;
      }
      if (last < 0 && !outWanted) return;
      list.push({ blend, pipeline: pipeline.slice(0, last + 1), out: outWanted ? outKey : null });
    };
    add(doc.pipeline, 'output');
    for (const b of doc.branches) add(b.pipeline, branchOutId(b.id), want.has('output') && b.blend?.opacity ? b.blend : undefined);
    // 떠 있는 노드: 소스에 그 노드 하나만 적용한 결과
    for (const n of doc.loose) add([n], null);
    return list;
  }

  private blankAll(): void {
    for (const [c, s] of this.slots) {
      if (s.blank) continue;
      if (!s.ctx) s.ctx = c.getContext('2d');
      s.ctx?.clearRect(0, 0, c.width, c.height);
      s.blank = true;
    }
  }

  /** HMR 교체 시 루프·컨텍스트 정리 */
  destroy(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.disposeTimer);
    this.release();
    this.slots.clear();
  }
}

const hub = new Hub();

export const previewHub: PreviewHub = hub;

/** 마스크 편집 모달용 고해상도 허브 — 요청한 노드 하나만 큰 타일로 그린다 */
const focusHub = new Hub({ tileLong: 960, feedLong: 1280, tickMs: 1000 / 24, primary: false });

/** 노드 결과를 고해상도(긴 변 960px, ~24fps)로 이 2D 캔버스에 계속 그린다. 반환 함수로 해제. */
export function attachFocusPreview(key: string, canvas: HTMLCanvasElement): () => void {
  const off = focusHub.attach(key, canvas);
  focusHub.setActive(true);
  return () => {
    off();
    focusHub.setActive(false);
  };
}

if (import.meta.hot) import.meta.hot.dispose(() => { hub.destroy(); focusHub.destroy(); });
