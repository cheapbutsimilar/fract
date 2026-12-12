import { defaultShader } from './shaderDefs';
import { sanitizeGraph, uid } from './graph';
import { DEFAULT_LOOK_ID, LOOKS, type LookSpec } from './looks';
import type { Doc, HudParams, PipeNode, ReactiveParams, StretchParams, TypoParams } from './types';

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

// LOOKS 카탈로그·타입은 looks.ts 로 분리했다(기존 import 경로 호환용 재노출)
export { DEFAULT_LOOK_ID, LOOKS, LOOK_CATS, LOOK_CAT_LABEL } from './looks';
export type { LookCat, LookSpec, NodeSpec, ShaderSpec } from './looks';

// uid 는 graph.ts 로 옮겼다(순환 import 방지, 기존 import 경로 호환용 재노출)
export { uid } from './graph';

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

  // 이전 분기·떠 있는 노드가 원본 싱글턴 id(stretch/typo/hud)나 새 셰이더 id 와 겹칠 수 있다 —
  // 그래프를 정리해(메인이 원본 id 를 갖고, 겹치는 쪽은 새 id) 중복 id 가 생기지 않게 한다.
  const graph = sanitizeGraph({
    pipeline,
    branches: prev?.branches ?? [],
    loose: prev?.loose ?? [],
    mods: prev?.mods ?? [],
    layout: prev?.layout ?? {},
  } as Doc);
  const { branches, loose } = graph;
  const alive = new Set([...graph.pipeline, ...branches.flatMap((b) => b.pipeline), ...loose].map((n) => n.id));
  const layout: Doc['layout'] = {};
  // 좌표는 살아 있는 노드·고정 노드(source/audio/output)·분기 출력(out:<branchId>)만 유지한다
  for (const [id, p] of Object.entries(graph.layout)) {
    if (alive.has(id) || id === 'source' || id === 'audio' || id === 'output' || id.startsWith('out:')) layout[id] = p;
  }

  return {
    pipeline: graph.pipeline,
    branches,
    loose,
    // 룩을 바꿔도 남아 있는 노드에 꽂힌 와이어는 유지한다
    mods: graph.mods.filter((m) => alive.has(m.node)),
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

export const defaultDoc = (): Doc => buildLook(LOOKS.find((l) => l.id === DEFAULT_LOOK_ID) ?? LOOKS[0]);

/** 저장본·구버전 Doc 을 현재 스키마로 맞춘다(없는 필드는 기본값) */
export function normalizeDoc(d: Partial<Doc> | null | undefined): Doc {
  const base = defaultDoc();
  if (!d || !Array.isArray(d.pipeline)) return base;
  // 저장본의 중복 id·메인 밖 원본 싱글턴을 정리한다
  return sanitizeGraph({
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
  });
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
