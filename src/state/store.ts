import { initialSources, type SourceSettings } from './media';
import { useCallback } from 'react';
import { MASK_PARAMS } from '../fx/params';
import { DEFAULT_STILL_SECONDS } from './runtime';
import { create } from 'zustand';
import * as G from './graph';
import { bindLang, readLang, tr, writeLang, type Lang } from './i18n';

import { buildLook, LOOKS, uid } from './presets';
import { defaultShader, SHADER_DEFS, SHADER_ORDER } from './shaderDefs';
import type {
  AudioMeta,
  Doc,
  HudParams,
  ModSource,
  NodePos,
  PipeNode,
  ReactiveParams,
  ShaderKind,
  SourceMeta,
  StretchParams,
  TypoParams,
} from './types';

export type View = 'studio' | 'flow' | 'console' | 'media';
export type Tool = 'select' | 'pen';
/** 우측 인스펙터 7개 탭 */
export type TabId = 'stretch' | 'typo' | 'hud' | 'shader' | 'reactive' | 'layers' | 'output';

export interface CellMenu {
  x: number;
  y: number;
  path: string;
  dir: number;
}

export type ExportFormat = 'png' | 'jpg' | 'svg' | 'mp4' | 'webm';
export type ExportFps = 'source' | 24 | 30 | 60;

/** Export 팝오버 선택값 — 닫아도 유지된다 */
export interface ExportOpts {
  format: ExportFormat;
  transparent?: boolean;
  scale: number;
  side: number;
  fps: ExportFps;
}

export const DEFAULT_EXPORT: ExportOpts = { format: 'png', scale: 2, side: 1080, fps: 60 };

export const compactWorkspace = typeof window === 'undefined' ? null : window.matchMedia('(width < 1024px)');

interface HistoryEntry {
  stillSeconds?: number;
  doc: Doc;
  lookId: string | null;
  shaderSel: string | null;
}

// Only duration edits should restore the length. Ordinary graph undo preserves a later UI duration change.
const historyEntry = ({ doc, lookId, shaderSel, stillSeconds }: HistoryEntry, includeDuration: boolean): HistoryEntry =>
  ({ doc, lookId, shaderSel, ...(includeDuration ? { stillSeconds } : {}) });

interface State {
  doc: Doc;
  past: HistoryEntry[];
  future: HistoryEntry[];
  lastEdit: number;

  view: View;
  flowPreviewMode: 'graph' | 'split' | 'backdrop';
  tab: TabId | null;
  leftOpen: boolean;
  timelineOpen: boolean;
  compare: boolean;
  /** 전체 효과 바이패스 — 켜면 파이프라인을 건너뛰고 원본만 그린다(설정은 그대로 유지) */
  bypass: boolean;
  /** UI 언어 — 저장된 선택이 없으면 영어 */
  lang: Lang;
  setLang: (l: Lang) => void;
  /** 1 = 화면 맞춤 */
  zoom: number;
  tool: Tool;
  exportOpen: boolean;
  cellMenu: CellMenu | null;
  lookId: string | null;
  shaderSel: string | null;
  /** 마스크 편집 모달이 열린 노드 id (Studio·Flow 공용) */
  maskEdit: string | null;
  /** 단축키 안내 팝업 */
  helpOpen: boolean;
  sources: SourceSettings;
  source: SourceMeta | null;
  audio: AudioMeta | null;
  stillSeconds: number;
  playing: boolean;
  thumbs: Record<string, string>;
  toast: string | null;
  busy: { label: string; progress: number } | null;
  exp: ExportOpts;
  /** 비디오 소스의 실측 FPS(0 = 미측정) — engine 이 갱신, Export 패널이 구독 */
  srcFps: number;
  /** 비디오 파일 자체 오디오 트랙 디코딩 완료 여부 */
  videoAudio: boolean;

  /** 인트로(랜딩) 화면 표시 중 — 같은 세션에서 한 번 ENTER 하면 다시 띄우지 않는다 */
  intro: boolean;
  enterStudio: () => void;
  showIntro: () => void;

  mutate: (fn: (d: Doc) => Doc, opts?: { fresh?: boolean; stillSeconds?: number; resetLook?: boolean }) => void;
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

  // ── Flow 2.0 그래프 (src/state/graph.ts 래퍼) ──
  flowSetPos: (id: string, pos: NodePos, opts?: { fresh?: boolean }) => void;
  flowSetLayout: (layout: Record<string, NodePos>) => void;
  /** 새 노드 id 반환 */
  flowAdd: (spec: G.NewNodeSpec, opts?: { pos?: NodePos; at?: { chain: string; after: string } }) => string;
  flowDuplicate: (id: string) => string | null;
  flowDisconnect: (id: string) => void;
  flowDelete: (id: string) => void;
  /** 노드를 chain 의 after(노드 id 또는 'source') 뒤에 연결 */
  flowConnect: (id: string, chain: string, after: string) => void;
  flowAddBranch: (fromNode?: string) => string;
  flowRemoveBranch: (id: string) => void;
  flowPromote: (id: string) => void;
  flowRenameBranch: (id: string, name: string) => void;
  modAdd: (src: ModSource, node: string, key: string, amount?: number) => string;
  modSet: (id: string, amount: number) => void;
  modRemove: (id: string) => void;

  ui: (p: Partial<UiPatch>) => void;
  setExp: (p: Partial<ExportOpts>) => void;
  notify: (msg: string) => void;
}

type UiPatch = Pick<
  State,
  | 'view'
  | 'flowPreviewMode'
  | 'tab'
  | 'leftOpen'
  | 'timelineOpen'
  | 'compare'
  | 'bypass'
  | 'zoom'
  | 'tool'
  | 'exportOpen'
  | 'cellMenu'
  | 'lookId'
  | 'shaderSel'
  | 'maskEdit'
  | 'helpOpen'
  | 'sources'
  | 'source'
  | 'audio'
  | 'stillSeconds'
  | 'playing'
  | 'thumbs'
  | 'busy'
  | 'srcFps'
  | 'videoAudio'
>;

const GESTURE_MS = 550;
/** 한 체인에 쌓을 수 있는 셰이더 노드 수(Studio "+ 레이어") */
const MAX_SHADERS = 12;
const HISTORY_MAX = 60;
let toastTimer = 0;

const toggle = (list: string[], v: string): string[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// 게스트 새로고침은 항상 깨끗하게 시작한다. 로그인 세션이 확인되면 App 이 저장본을 한 번 복원한다.
/** 첫 진입에 바로 보여 주는 대표 룩 — 문자 매트릭스 + 추적 HUD(05-bokeh-bloom) */
export const ENTRY_LOOK_ID = 'tracking-ascii';

/** 저장본이 없는 첫 실행의 기본 문서 — 대표 룩으로 시작해 첫 화면이 살아 있게 한다 */
const ENTRY_SPEC = LOOKS.find((l) => l.id === ENTRY_LOOK_ID) ?? LOOKS[0];
const bootDoc = (): Doc => buildLook(ENTRY_SPEC);

/** 첫 화면 인스펙터 탭 — 진입 룩의 첫 레이어(셰이더 · HUD · 그리드 · 타이포) */
const bootTab = (): TabId | null => {
  if (compactWorkspace?.matches) return null;
  const first = ENTRY_SPEC.nodes[0];
  return (typeof first === 'string' ? first : 'shader') as TabId;
};

const INTRO_KEY = 'fract.entered';
const introSeen = (): boolean => {
  try {
    return sessionStorage.getItem(INTRO_KEY) === '1';
  } catch {
    return false;
  }
};

export const useStore = create<State>()((set, get) => ({
  doc: bootDoc(),
  intro: !introSeen(),
  enterStudio: () => {
    try {
      sessionStorage.setItem(INTRO_KEY, '1');
    } catch {
      /* private mode */
    }
    set({ intro: false });
  },
  showIntro: () => set({ intro: true, exportOpen: false, cellMenu: null }),
  past: [],
  future: [],
  lastEdit: 0,

  view: 'studio',
  flowPreviewMode: 'backdrop',
  tab: bootTab(),
  leftOpen: !compactWorkspace?.matches,
  timelineOpen: false,
  compare: false,
  bypass: false,
  lang: readLang(),
  setLang: (l) => {
    writeLang(l);
    set({ lang: l });
    if (typeof document !== 'undefined') document.documentElement.lang = l;
  },
  zoom: 1,
  tool: 'select',
  exportOpen: false,
  cellMenu: null,
  lookId: ENTRY_LOOK_ID,
  shaderSel: null,
  maskEdit: null,
  helpOpen: false,
  sources: initialSources,
  source: null,
  audio: null,
  stillSeconds: DEFAULT_STILL_SECONDS,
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
    if (next === s.doc && (opts?.stillSeconds ?? s.stillSeconds) === s.stillSeconds) return;
    const now = performance.now();
    const fresh = opts?.fresh || !s.lastEdit || now - s.lastEdit > GESTURE_MS;
    set({
      doc: next,
      stillSeconds: opts?.stillSeconds ?? s.stillSeconds,
      lookId: opts?.resetLook ? null : s.lookId,
      shaderSel: s.shaderSel && next.pipeline.some((n) => n.id === s.shaderSel) ? s.shaderSel : null,
      maskEdit: s.maskEdit && G.locate(next, s.maskEdit)?.node.shader ? s.maskEdit : null,
      past: fresh ? [...s.past.slice(-(HISTORY_MAX - 1)), historyEntry(s, opts?.stillSeconds !== undefined)] : s.past,
      future: [],
      lastEdit: now,
    });
  },
  undo: () => {
    const s = get();
    if (!s.past.length) return;
    const prev = s.past[s.past.length - 1];
    set({ ...prev, maskEdit: null, past: s.past.slice(0, -1), future: [historyEntry(s, prev.stillSeconds !== undefined), ...s.future], lastEdit: 0, cellMenu: null });
  },
  redo: () => {
    const s = get();
    if (!s.future.length) return;
    const next = s.future[0];
    set({ ...next, maskEdit: null, past: [...s.past, historyEntry(s, next.stillSeconds !== undefined)], future: s.future.slice(1), lastEdit: 0, cellMenu: null });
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
  // 노드 단위 setter 는 메인·분기·떠 있는 노드 어디에 있든 동작한다(Flow 카드의 Options 패널 공용)
  setNode: (id, p) => get().mutate((d) => G.updateNode(d, id, (n) => ({ ...n, ...p }))),
  setShaderParam: (id, key, v) =>
    get().mutate((d) => G.updateNode(d, id, (n) => (n.shader ? { ...n, shader: { ...n.shader, p: { ...n.shader.p, [key]: v } } } : n))),
  setShaderColor: (id, key, v) =>
    get().mutate((d) => G.updateNode(d, id, (n) => (n.shader ? { ...n, shader: { ...n.shader, c: { ...n.shader.c, [key]: v } } } : n))),
  setShaderMix: (id, v) => get().mutate((d) => G.updateNode(d, id, (n) => (n.shader ? { ...n, shader: { ...n.shader, mix: v } } : n))),
  setShaderKind: (id, kind) =>
    get().mutate(
      (d) => {
        // 효과를 비교할 때도 마스크·브러시와 공용 파라미터에 연결한 신호는 유지한다.
        const next = G.updateNode(d, id, (n) => {
          if (!n.shader) return n;
          const p = Object.fromEntries(Object.entries(n.shader.p).filter(([k]) => k === 'fxMask' || Object.hasOwn(MASK_PARAMS, k)));
          const shader = defaultShader(kind, { p, brush: n.shader.brush, mediaId: kind === 'overlay' ? n.shader.mediaId : undefined });
          return { ...n, enabled: true, shader };
        });
        return { ...next, mods: next.mods.filter((m) => m.node !== id || m.key === 'mix' || Object.hasOwn(MASK_PARAMS, m.key)) };
      },
      { fresh: true },
    ),
  addShader: (kind) => {
    const s = get();
    const count = s.doc.pipeline.filter((n) => n.type === 'shader').length;
    if (count >= MAX_SHADERS) {
      s.notify(tr('셰이더 레이어는 최대 {n}개까지 쌓을 수 있습니다', s.lang).replace('{n}', String(MAX_SHADERS)));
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
    s.mutate((d) => G.deleteNode(d, id), { fresh: true });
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
        // 일부 파라미터에 가벼운 변주를 준다(룩의 성격은 유지). 시그니처 룩은 그대로 보여 준다.
        if (!spec.signature) {
          const jitter = (v: number, amt: number, lo: number, hi: number) =>
            Math.max(lo, Math.min(hi, v + (Math.random() - 0.5) * amt));
          next.stretch.balance = Math.round(jitter(next.stretch.balance, 40, 0, 100));
          next.stretch.complexity = jitter(next.stretch.complexity, 0.25, 0.2, 0.95);
          for (const n of next.pipeline) {
            if (!n.shader) continue;
            const def = SHADER_DEFS[n.shader.kind];
            const angle = def.params.find((p) => p.key === 'angle');
            // 이펙트마다 angle 범위가 다르다(0..360 / 0..180) — 자기 범위 안에서만 섞는다
            if (angle) n.shader.p.angle = Math.round(angle.min + Math.random() * (angle.max - angle.min));
            if (n.shader.kind === 'acid') n.shader.p.hue = Math.random();
          }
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

  flowSetPos: (id, pos, opts) => get().mutate((d) => G.setPos(d, id, pos), opts),
  flowSetLayout: (layout) => get().mutate((d) => ({ ...d, layout: { ...d.layout, ...layout } }), { fresh: true }),
  flowAdd: (spec, opts) => {
    let id = '';
    get().mutate(
      (d) => {
        const r = G.addNode(d, spec, opts);
        id = r.id;
        return r.doc;
      },
      { fresh: true },
    );
    return id;
  },
  flowDuplicate: (id) => {
    let out: string | null = null;
    get().mutate(
      (d) => {
        const r = G.duplicateNode(d, id);
        out = r.id;
        return r.doc;
      },
      { fresh: true },
    );
    return out;
  },
  flowDisconnect: (id) => get().mutate((d) => G.disconnectNode(d, id), { fresh: true }),
  flowDelete: (id) => {
    const loc = G.locate(get().doc, id);
    if (loc && G.isCoreSingleton(loc.node)) get().notify(tr('기본 레이어는 삭제 대신 끕니다(바이패스)', get().lang));
    get().mutate((d) => G.deleteNode(d, id), { fresh: true });
    if (get().shaderSel === id) set({ shaderSel: null });
  },
  flowConnect: (id, chain, after) =>
    get().mutate(
      (d) => {
        const loc = G.locate(d, id);
        return loc ? G.insertNode(d, loc.node, chain, after) : d;
      },
      { fresh: true },
    ),
  flowAddBranch: (fromNode) => {
    let id = '';
    get().mutate(
      (d) => {
        const r = G.addBranch(d, fromNode);
        id = r.id;
        return r.doc;
      },
      { fresh: true },
    );
    return id;
  },
  flowRemoveBranch: (id) => get().mutate((d) => G.removeBranch(d, id), { fresh: true }),
  flowPromote: (id) => get().mutate((d) => G.promoteBranch(d, id), { fresh: true }),
  flowRenameBranch: (id, name) =>
    get().mutate((d) => ({ ...d, branches: d.branches.map((b) => (b.id === id ? { ...b, name } : b)) }), { fresh: true }),
  modAdd: (src, node, key, amount) => {
    let id = '';
    get().mutate(
      (d) => {
        const r = G.addMod(d, src, node, key, amount);
        id = r.id;
        return r.doc;
      },
      { fresh: true },
    );
    return id;
  },
  modSet: (id, amount) => get().mutate((d) => G.setModAmount(d, id, amount)),
  modRemove: (id) => get().mutate((d) => G.removeMod(d, id), { fresh: true }),

  ui: (p) => {
    if (!p.view) {
      if (compactWorkspace?.matches && p.leftOpen) return set({ tab: null, ...p });
      if (compactWorkspace?.matches && p.tab) return set({ leftOpen: false, ...p });
      return set(p);
    }
    const switching = p.view !== get().view;
    set({
      cellMenu: null,
      exportOpen: false,
      ...((p.view === 'console' || p.view === 'media') && { tool: 'select' }),
      ...(switching && p.view === 'flow' && { leftOpen: true }),
      ...(switching && compactWorkspace?.matches && { leftOpen: false, tab: null }),
      ...p,
    });
  },
  setExp: (p) => set((s) => ({ exp: { ...s.exp, ...p } })),
  notify: (msg) => {
    set({ toast: msg });
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
  },
}));

export const getDoc = (): Doc => useStore.getState().doc;

// i18n 이 현재 언어를 읽을 수 있게 연결 (React 밖: 스토어 액션·엔진·내보내기)
bindLang(() => useStore.getState().lang);
if (typeof document !== 'undefined') document.documentElement.lang = useStore.getState().lang;

/** 컴포넌트용 번역 훅 — 언어가 바뀌면 다시 렌더된다 */
export function useT(): (ko: string) => string {
  const lang = useStore((s) => s.lang);
  return useCallback((ko: string) => tr(ko, lang), [lang]);
}
