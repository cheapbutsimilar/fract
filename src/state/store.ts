import { create } from 'zustand';
import { buildLook, defaultDoc, LOOKS, uid } from './presets';
import { defaultShader, SHADER_DEFS, SHADER_ORDER } from './shaderDefs';
import type {
  AudioMeta,
  Doc,
  HudParams,
  PipeNode,
  ReactiveParams,
  ShaderKind,
  SourceMeta,
  StretchParams,
  TypoParams,
} from './types';

export type View = 'studio' | 'flow';
export type Tool = 'select' | 'pen';
/** 우측 인스펙터 7개 탭 */
export type TabId = 'stretch' | 'typo' | 'hud' | 'shader' | 'reactive' | 'layers' | 'output';

export interface CellMenu {
  x: number;
  y: number;
  path: string;
  dir: number;
}

export type ExportFormat = 'png' | 'jpg' | 'svg' | 'mp4';
export type ExportFps = 'source' | 24 | 30 | 60;

/** Export 팝오버 선택값 — 닫아도 유지된다 */
export interface ExportOpts {
  format: ExportFormat;
  scale: number;
  side: number;
  fps: ExportFps;
}

export const DEFAULT_EXPORT: ExportOpts = { format: 'png', scale: 2, side: 1080, fps: 'source' };

interface State {
  doc: Doc;
  past: Doc[];
  future: Doc[];
  lastEdit: number;

  view: View;
  tab: TabId | null;
  leftOpen: boolean;
  timelineOpen: boolean;
  compare: boolean;
  /** 1 = 화면 맞춤 */
  zoom: number;
  tool: Tool;
  exportOpen: boolean;
  cellMenu: CellMenu | null;
  lookId: string | null;
  shaderSel: string | null;
  source: SourceMeta | null;
  audio: AudioMeta | null;
  playing: boolean;
  thumbs: Record<string, string>;
  toast: string | null;
  busy: { label: string; progress: number } | null;
  exp: ExportOpts;
  /** 비디오 소스의 실측 FPS(0 = 미측정) — engine 이 갱신, Export 패널이 구독 */
  srcFps: number;
  /** 비디오 파일 자체 오디오 트랙 디코딩 완료 여부 */
  videoAudio: boolean;

  mutate: (fn: (d: Doc) => Doc, opts?: { fresh?: boolean }) => void;
  undo: () => void;
  redo: () => void;

  setStretch: (p: Partial<StretchParams>) => void;
  setTypo: (p: Partial<TypoParams>) => void;
  setHud: (p: Partial<HudParams>) => void;
  setReactive: (p: Partial<ReactiveParams>) => void;
  setBandGain: (i: number, v: number) => void;
  setNode: (id: string, p: Partial<PipeNode>) => void;
  setShaderParam: (id: string, key: string, v: number) => void;
  setShaderColor: (id: string, key: string, v: string) => void;
  setShaderMix: (id: string, v: number) => void;
  setShaderKind: (id: string, kind: ShaderKind) => void;
  addShader: (kind?: ShaderKind) => void;
  removeNode: (id: string) => void;
  moveNode: (id: string, toIndex: number) => void;
  applyLook: (id: string) => void;
  shuffle: () => void;
  reseed: () => void;
  cellAction: (path: string, action: 'pin' | 'flip' | 'split' | 'reset') => void;
  addStroke: (pts: number[]) => void;
  clearStrokes: () => void;

  ui: (p: Partial<UiPatch>) => void;
  setExp: (p: Partial<ExportOpts>) => void;
  notify: (msg: string) => void;
}

type UiPatch = Pick<
  State,
  | 'view'
  | 'tab'
  | 'leftOpen'
  | 'timelineOpen'
  | 'compare'
  | 'zoom'
  | 'tool'
  | 'exportOpen'
  | 'cellMenu'
  | 'lookId'
  | 'shaderSel'
  | 'source'
  | 'audio'
  | 'playing'
  | 'thumbs'
  | 'busy'
  | 'srcFps'
  | 'videoAudio'
>;

const GESTURE_MS = 550;
const HISTORY_MAX = 60;
let toastTimer = 0;

const toggle = (list: string[], v: string): string[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export const useStore = create<State>()((set, get) => ({
  doc: defaultDoc(),
  past: [],
  future: [],
  lastEdit: 0,

  view: 'studio',
  tab: 'stretch',
  leftOpen: true,
  timelineOpen: false,
  compare: false,
  zoom: 1,
  tool: 'select',
  exportOpen: false,
  cellMenu: null,
  lookId: LOOKS[0].id,
  shaderSel: null,
  source: null,
  audio: null,
  playing: true,
  thumbs: {},
  toast: null,
  busy: null,
  exp: { ...DEFAULT_EXPORT },
  srcFps: 0,
  videoAudio: false,

  // 연속 드래그(550ms 이내)는 하나의 undo 스텝으로 합친다.
  mutate: (fn, opts) => {
    const s = get();
    const next = fn(s.doc);
    if (next === s.doc) return;
    const now = performance.now();
    const fresh = opts?.fresh || now - s.lastEdit > GESTURE_MS;
    set({
      doc: next,
      past: fresh ? [...s.past.slice(-(HISTORY_MAX - 1)), s.doc] : s.past,
      future: [],
      lastEdit: now,
    });
  },
  undo: () => {
    const s = get();
    if (!s.past.length) return;
    const prev = s.past[s.past.length - 1];
    set({ doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future], lastEdit: 0, cellMenu: null });
  },
  redo: () => {
    const s = get();
    if (!s.future.length) return;
    const next = s.future[0];
    set({ doc: next, past: [...s.past, s.doc], future: s.future.slice(1), lastEdit: 0, cellMenu: null });
  },

  setStretch: (p) => get().mutate((d) => ({ ...d, stretch: { ...d.stretch, ...p } })),
  setTypo: (p) => get().mutate((d) => ({ ...d, typo: { ...d.typo, ...p } })),
  setHud: (p) => get().mutate((d) => ({ ...d, hud: { ...d.hud, ...p } })),
  setReactive: (p) => get().mutate((d) => ({ ...d, reactive: { ...d.reactive, ...p } })),
  setBandGain: (i, v) =>
    get().mutate((d) => {
      const bandGains = d.reactive.bandGains.slice();
      bandGains[i] = v;
      return { ...d, reactive: { ...d.reactive, bandGains } };
    }),
  setNode: (id, p) =>
    get().mutate((d) => ({ ...d, pipeline: d.pipeline.map((n) => (n.id === id ? { ...n, ...p } : n)) })),
  setShaderParam: (id, key, v) =>
    get().mutate((d) => ({
      ...d,
      pipeline: d.pipeline.map((n) =>
        n.id === id && n.shader ? { ...n, shader: { ...n.shader, p: { ...n.shader.p, [key]: v } } } : n,
      ),
    })),
  setShaderColor: (id, key, v) =>
    get().mutate((d) => ({
      ...d,
      pipeline: d.pipeline.map((n) =>
        n.id === id && n.shader ? { ...n, shader: { ...n.shader, c: { ...n.shader.c, [key]: v } } } : n,
      ),
    })),
  setShaderMix: (id, v) =>
    get().mutate((d) => ({
      ...d,
      pipeline: d.pipeline.map((n) => (n.id === id && n.shader ? { ...n, shader: { ...n.shader, mix: v } } : n)),
    })),
  setShaderKind: (id, kind) =>
    get().mutate(
      (d) => ({
        ...d,
        pipeline: d.pipeline.map((n) =>
          n.id === id && n.type === 'shader' ? { ...n, enabled: true, shader: defaultShader(kind) } : n,
        ),
      }),
      { fresh: true },
    ),
  addShader: (kind) => {
    const s = get();
    const count = s.doc.pipeline.filter((n) => n.type === 'shader').length;
    if (count >= 4) {
      s.notify('셰이더 레이어는 최대 4개까지 쌓을 수 있습니다');
      return;
    }
    const used = new Set(s.doc.pipeline.filter((n) => n.shader).map((n) => n.shader!.kind));
    const pick = kind ?? SHADER_ORDER.find((k) => !used.has(k)) ?? 'crt';
    const node: PipeNode = { id: uid('sh'), type: 'shader', enabled: true, shader: defaultShader(pick) };
    s.mutate((d) => ({ ...d, pipeline: [...d.pipeline, node] }), { fresh: true });
    set({ shaderSel: node.id });
  },
  removeNode: (id) => {
    const s = get();
    const node = s.doc.pipeline.find((n) => n.id === id);
    if (!node || node.type !== 'shader') return;
    if (s.doc.pipeline.filter((n) => n.type === 'shader').length <= 1) {
      s.setNode(id, { enabled: false });
      return;
    }
    s.mutate((d) => ({ ...d, pipeline: d.pipeline.filter((n) => n.id !== id) }), { fresh: true });
    if (s.shaderSel === id) set({ shaderSel: null });
  },
  moveNode: (id, toIndex) =>
    get().mutate(
      (d) => {
        const from = d.pipeline.findIndex((n) => n.id === id);
        if (from < 0) return d;
        const to = Math.max(0, Math.min(d.pipeline.length - 1, toIndex));
        if (to === from) return d;
        const pipeline = d.pipeline.slice();
        const [n] = pipeline.splice(from, 1);
        pipeline.splice(to, 0, n);
        return { ...d, pipeline };
      },
      { fresh: true },
    ),
  applyLook: (id) => {
    const spec = LOOKS.find((l) => l.id === id);
    if (!spec) return;
    const s = get();
    s.mutate((d) => buildLook(spec, d), { fresh: true });
    const first = get().doc.pipeline.find((n) => n.enabled);
    set({
      lookId: id,
      shaderSel: null,
      cellMenu: null,
      tab: s.tab === null ? null : first ? (first.type as TabId) : s.tab,
    });
  },
  // 룩 + 시드 + 팔레트를 한 번에 섞는다.
  shuffle: () => {
    const s = get();
    const pool = LOOKS.filter((l) => l.id !== s.lookId);
    const spec = pool[Math.floor(Math.random() * pool.length)];
    const seed = Math.floor(Math.random() * 99999);
    s.mutate(
      (d) => {
        const next = buildLook(spec, d, { seed });
        // 일부 파라미터에 가벼운 변주를 준다(룩의 성격은 유지).
        const jitter = (v: number, amt: number, lo: number, hi: number) =>
          Math.max(lo, Math.min(hi, v + (Math.random() - 0.5) * amt));
        next.stretch.balance = Math.round(jitter(next.stretch.balance, 40, 0, 100));
        next.stretch.complexity = jitter(next.stretch.complexity, 0.25, 0.2, 0.95);
        for (const n of next.pipeline) {
          if (!n.shader) continue;
          const def = SHADER_DEFS[n.shader.kind];
          const angle = def.params.find((p) => p.key === 'angle');
          if (angle) n.shader.p.angle = Math.round(Math.random() * 360);
          if (n.shader.kind === 'acid') n.shader.p.hue = Math.random();
        }
        return next;
      },
      { fresh: true },
    );
    const first = get().doc.pipeline.find((n) => n.enabled);
    set({ lookId: spec.id, shaderSel: null, cellMenu: null, tab: s.tab === null ? null : first ? (first.type as TabId) : s.tab });
  },
  reseed: () => {
    const s = get();
    if (s.doc.stretch.seedLocked) return;
    s.mutate((d) => ({ ...d, stretch: { ...d.stretch, seed: Math.floor(Math.random() * 99999) } }), { fresh: true });
  },
  cellAction: (path, action) =>
    get().mutate(
      (d) => {
        const st = d.stretch;
        if (action === 'pin') return { ...d, stretch: { ...st, pinned: toggle(st.pinned, path) } };
        if (action === 'flip') return { ...d, stretch: { ...st, flipped: toggle(st.flipped, path) } };
        if (action === 'split') return { ...d, stretch: { ...st, split: st.split.includes(path) ? st.split : [...st.split, path] } };
        return { ...d, stretch: { ...st, pinned: [], flipped: [], split: [] } };
      },
      { fresh: true },
    ),
  addStroke: (pts) =>
    get().mutate((d) => ({ ...d, pen: { ...d.pen, strokes: [...d.pen.strokes, pts] } }), { fresh: true }),
  clearStrokes: () => get().mutate((d) => ({ ...d, pen: { ...d.pen, strokes: [] } }), { fresh: true }),

  ui: (p) => set(p),
  setExp: (p) => set((s) => ({ exp: { ...s.exp, ...p } })),
  notify: (msg) => {
    set({ toast: msg });
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
  },
}));

export const getDoc = (): Doc => useStore.getState().doc;
