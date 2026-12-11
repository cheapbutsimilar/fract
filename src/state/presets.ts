import { defaultShader } from './shaderDefs';
import type {
  Doc,
  HudParams,
  PipeNode,
  ReactiveParams,
  ShaderKind,
  StretchParams,
  TypoParams,
} from './types';

export const DEFAULT_WORDS = [
  'THROUGH',
  'DIGITAL',
  'PERCEPTION',
  'STATIC',
  'ALGORITHMIC',
  'SIGNAL',
  'FRAME',
  'KINETIC',
  'RASTER',
  '지각',
  '신호',
  '격자',
  '知覚',
  'デジタル',
  '静止',
].join('\n');

export const defaultStretch = (): StretchParams => ({
  complexity: 0.6,
  density: 0.4,
  offset: 0,
  strength: 85,
  balance: 25,
  motion: 0.35,
  seed: 1337,
  seedLocked: false,
  pinned: [],
  flipped: [],
  split: [],
});

export const defaultTypo = (): TypoParams => ({
  wireframe: true,
  lineWidth: 1,
  lineColor: '#ffffff',
  lineOpacity: 0.55,
  indices: true,
  words: true,
  wordDensity: 0.35,
  fontScale: 1,
  textColor: '#ffffff',
  bars: true,
  barDensity: 0.3,
  barColor: '#d7ff3e',
  wordList: DEFAULT_WORDS,
});

export const defaultHud = (): HudParams => ({
  mode: 'brightness',
  threshold: 0.55,
  invert: false,
  minArea: 0.4,
  maxBlobs: 8,
  smoothing: 0.6,
  shape: 'lframe',
  showId: true,
  showCoords: true,
  showConf: true,
  link: 'line',
  color: '#d7ff3e',
  lineWidth: 1.5,
  textScale: 1,
  glow: 0.6,
});

export const defaultReactive = (): ReactiveParams => ({
  lfoShape: 'step',
  loopSec: 6,
  steps: 8,
  gain: 1,
  bandGains: new Array(24).fill(1),
  glow: { src: 'bass', amount: 0.6 },
  stretch: { src: 'bass', amount: 0.25 },
  hud: { src: 'treble', amount: 0.5 },
});

type ShaderSpec = { shader: ShaderKind; p?: Record<string, number>; c?: Record<string, string>; mix?: number };
type NodeSpec = 'stretch' | 'typo' | 'hud' | ShaderSpec;

export type LookCat = 'stretch' | 'track' | 'shader' | 'combo';

export interface LookSpec {
  id: string;
  name: string;
  cat: LookCat;
  tags: string[];
  nodes: NodeSpec[];
  stretch?: Partial<StretchParams>;
  typo?: Partial<TypoParams>;
  hud?: Partial<HudParams>;
  reactive?: Partial<Pick<ReactiveParams, 'glow' | 'stretch' | 'hud'>>;
}

export const LOOKS: LookSpec[] = [
  {
    id: 'swiss-stretch',
    name: 'Swiss Stretch',
    cat: 'stretch',
    tags: ['grid', 'typo', 'poster'],
    nodes: ['stretch', 'typo'],
    stretch: { complexity: 0.62, density: 0.4, strength: 88, balance: 22, offset: 0, motion: 0.3 },
  },
  {
    id: 'rain-columns',
    name: 'Rain Columns',
    cat: 'stretch',
    tags: ['vertical', 'kinetic'],
    nodes: ['stretch'],
    stretch: { complexity: 0.8, density: 0.6, strength: 100, balance: 100, offset: 0, motion: 0.7 },
  },
  {
    id: 'barcode-drift',
    name: 'Barcode Drift',
    cat: 'stretch',
    tags: ['horizontal', 'mono'],
    nodes: ['stretch', { shader: 'threshold', p: { tones: 0, t1: 0.42, soft: 0.02, grain: 0.2 }, c: { colA: '#060606', colC: '#f2f2ee' } }],
    stretch: { complexity: 0.7, density: 0.75, strength: 100, balance: 0, offset: 35, motion: 0.85 },
  },
  {
    id: 'shift-mosaic',
    name: 'Shift Mosaic',
    cat: 'stretch',
    tags: ['rearrange', 'grid'],
    nodes: ['stretch', 'typo'],
    stretch: { complexity: 0.5, density: 0.55, strength: 0, balance: 50, offset: 100, motion: 0 },
    typo: { words: false, bars: false, indices: true, lineOpacity: 0.8 },
  },
  {
    id: 'tracker-mono',
    name: 'Tracker Mono',
    cat: 'track',
    tags: ['hud', 'cv', 'mono'],
    nodes: [
      { shader: 'threshold', p: { tones: 1, t1: 0.3, t2: 0.62, soft: 0.25, grain: 0.25 }, c: { colA: '#050505', colB: '#5d5d5d', colC: '#eeeeee' } },
      'hud',
    ],
    hud: { shape: 'lframe', link: 'line', color: '#d7ff3e', glow: 0.7 },
  },
  {
    id: 'recon-night',
    name: 'Recon Night',
    cat: 'track',
    tags: ['hud', 'night vision'],
    nodes: [{ shader: 'crt', p: { mode: 1, scan: 0.35, grain: 0.55, aberr: 0.6, gain: 2.1 } }, 'hud'],
    hud: { shape: 'reticle', link: 'curve', color: '#b6ffc9', glow: 0.9 },
  },
  {
    id: 'heat-seeker',
    name: 'Heat Seeker',
    cat: 'track',
    tags: ['hud', 'thermal'],
    nodes: [{ shader: 'thermal', p: { contour: 0.3, trail: 0.92 } }, 'hud'],
    hud: { shape: 'cross', link: 'bolt', color: '#ffffff', glow: 1, threshold: 0.6 },
  },
  {
    id: 'ghost-protocol',
    name: 'Ghost Protocol',
    cat: 'track',
    tags: ['hud', 'rim', 'neon'],
    nodes: [{ shader: 'rim', p: { dim: 0.8, glow: 1.6, intensity: 1.6 }, c: { color: '#27e0ff', color2: '#7b5cff' } }, 'hud'],
    hud: { shape: 'ellipse', link: 'bolt', color: '#27e0ff', glow: 1.1, mode: 'edge', threshold: 0.4 },
  },
  {
    id: 'neon-rim',
    name: 'Neon Rim',
    cat: 'shader',
    tags: ['rim', 'glow'],
    nodes: [{ shader: 'rim' }],
  },
  {
    id: 'stage-reflect',
    name: 'Stage Reflect',
    cat: 'shader',
    tags: ['shadow', 'reflection'],
    nodes: [{ shader: 'shadow' }],
  },
  {
    id: 'punk-tritone',
    name: 'Punk Tri-Tone',
    cat: 'shader',
    tags: ['threshold', 'pop'],
    nodes: [{ shader: 'threshold' }],
  },
  {
    id: 'dual-press',
    name: 'Dual Press',
    cat: 'shader',
    tags: ['bitmap', 'dither', 'print'],
    nodes: [{ shader: 'dualbit' }],
  },
  {
    id: 'chrome-flow',
    name: 'Liquid Chrome',
    cat: 'shader',
    tags: ['chrome', 'metal'],
    nodes: [{ shader: 'chrome' }],
  },
  {
    id: 'thermal-trace',
    name: 'Thermal Trace',
    cat: 'shader',
    tags: ['thermal', 'heat'],
    nodes: [{ shader: 'thermal' }],
  },
  {
    id: 'acid-bath',
    name: 'Acid Bath',
    cat: 'shader',
    tags: ['negative', 'psychedelic'],
    nodes: [{ shader: 'acid' }],
  },
  {
    id: 'crt-98',
    name: 'CRT 98',
    cat: 'shader',
    tags: ['crt', 'scanline', 'retro'],
    nodes: [{ shader: 'crt' }],
  },
  {
    id: 'signal-poster',
    name: 'Signal Poster',
    cat: 'combo',
    tags: ['stretch', 'threshold', 'typo'],
    nodes: [
      'stretch',
      { shader: 'threshold', p: { tones: 0, t1: 0.4, soft: 0.03, grain: 0.15 }, c: { colA: '#0a0b06', colC: '#d7ff3e' } },
      'typo',
    ],
    stretch: { complexity: 0.55, density: 0.35, strength: 92, balance: 35, motion: 0.4 },
    typo: { lineColor: '#0a0b06', textColor: '#0a0b06', barColor: '#0a0b06', lineOpacity: 0.9 },
  },
  {
    id: 'chrome-grid',
    name: 'Chrome Grid',
    cat: 'combo',
    tags: ['chrome', 'stretch'],
    nodes: [{ shader: 'chrome', p: { relief: 1.6, flow: 0.35 } }, 'stretch', 'typo'],
    stretch: { complexity: 0.5, density: 0.45, strength: 80, balance: 80, motion: 0.5 },
    typo: { words: false, bars: false, lineOpacity: 0.35 },
  },
  {
    id: 'night-ops',
    name: 'Night Ops Grid',
    cat: 'combo',
    tags: ['stretch', 'night vision', 'hud'],
    nodes: ['stretch', { shader: 'crt', p: { mode: 1, scan: 0.4, grain: 0.45, gain: 2 } }, 'hud'],
    stretch: { complexity: 0.45, density: 0.3, strength: 70, balance: 10, motion: 0.25 },
    hud: { shape: 'rect', link: 'curve', color: '#eaffef', glow: 0.8 },
  },
];

let uidCounter = 0;
export const uid = (prefix: string): string => `${prefix}${(++uidCounter).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function buildLook(spec: LookSpec, prev?: Doc, opts?: { seed?: number }): Doc {
  const pipeline: PipeNode[] = [];
  const seen = new Set<string>();
  for (const n of spec.nodes) {
    if (typeof n === 'string') {
      if (seen.has(n)) continue;
      seen.add(n);
      pipeline.push({ id: n, type: n, enabled: true });
    } else {
      pipeline.push({
        id: uid('sh'),
        type: 'shader',
        enabled: true,
        shader: defaultShader(n.shader, { p: n.p, c: n.c, mix: n.mix }),
      });
    }
  }
  // 룩에 없는 싱글턴 레이어도 꺼진 채로 유지해 Layers / Flow 에서 바로 켤 수 있게 한다.
  for (const t of ['stretch', 'typo', 'hud'] as const) {
    if (!seen.has(t)) pipeline.push({ id: t, type: t, enabled: false });
  }
  if (!pipeline.some((n) => n.type === 'shader')) {
    pipeline.push({ id: uid('sh'), type: 'shader', enabled: false, shader: defaultShader('rim') });
  }

  const prevStretch = prev?.stretch;
  const seed = prevStretch?.seedLocked ? prevStretch.seed : (opts?.seed ?? prevStretch?.seed ?? 1337);
  const reactive: ReactiveParams = { ...(prev?.reactive ?? defaultReactive()), ...(spec.reactive ?? {}) };

  const branches = prev?.branches ?? [];
  const loose = prev?.loose ?? [];
  const alive = new Set([...pipeline, ...branches.flatMap((b) => b.pipeline), ...loose].map((n) => n.id));
  const layout: Doc['layout'] = {};
  // 좌표는 살아 있는 노드·고정 노드(source/audio/output)·분기 출력(out:<branchId>)만 유지한다
  for (const [id, p] of Object.entries(prev?.layout ?? {})) {
    if (alive.has(id) || id === 'source' || id === 'audio' || id === 'output' || id.startsWith('out:')) layout[id] = p;
  }

  return {
    pipeline,
    branches,
    loose,
    // 룩을 바꿔도 남아 있는 노드에 꽂힌 와이어는 유지한다
    mods: (prev?.mods ?? []).filter((m) => alive.has(m.node)),
    layout,
    stretch: {
      ...defaultStretch(),
      ...(spec.stretch ?? {}),
      seed,
      seedLocked: prevStretch?.seedLocked ?? false,
    },
    typo: { ...defaultTypo(), ...(spec.typo ?? {}), wordList: prev?.typo.wordList ?? DEFAULT_WORDS },
    hud: { ...defaultHud(), ...(spec.hud ?? {}) },
    reactive,
    pen: prev?.pen ?? { strokes: [], width: 6 },
    bg: prev?.bg ?? '#09090b',
  };
}

export const defaultDoc = (): Doc => buildLook(LOOKS[0]);

/** 저장본·구버전 Doc 을 현재 스키마로 맞춘다(없는 필드는 기본값) */
export function normalizeDoc(d: Partial<Doc> | null | undefined): Doc {
  const base = defaultDoc();
  if (!d || !Array.isArray(d.pipeline)) return base;
  return {
    ...base,
    ...d,
    pipeline: d.pipeline,
    branches: Array.isArray(d.branches) ? d.branches : [],
    loose: Array.isArray(d.loose) ? d.loose : [],
    mods: Array.isArray(d.mods) ? d.mods : [],
    layout: d.layout && typeof d.layout === 'object' ? d.layout : {},
    stretch: { ...base.stretch, ...(d.stretch ?? {}) },
    typo: { ...base.typo, ...(d.typo ?? {}) },
    hud: { ...base.hud, ...(d.hud ?? {}) },
    reactive: { ...base.reactive, ...(d.reactive ?? {}) },
    pen: d.pen ?? base.pen,
  };
}

export const SAMPLES: { file: string; title: string }[] = [
  { file: 'eva.jpg', title: 'Untethered EVA' },
  { file: 'hippo.jpg', title: 'Faience Hippo' },
  { file: 'armor.jpg', title: 'Parade Armor' },
  { file: 'wave.jpg', title: 'The Great Wave' },
  { file: 'flowers.jpg', title: 'A Vase of Flowers' },
  { file: 'earth.jpg', title: 'Blue Marble' },
  { file: 'vangogh.jpg', title: 'Straw Hat' },
  { file: 'aldrin.jpg', title: 'Lunar Surface' },
];
