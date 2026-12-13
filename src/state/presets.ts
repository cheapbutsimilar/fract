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
  strength: 72,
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
  barColors: ['#d7ff3e', '#ff5c8a', '#5ad1ff', '#ffd166'],
  barMulti: false,
  wordList: DEFAULT_WORDS,
});

export const defaultHud = (): HudParams => ({
  mode: 'subject',
  threshold: 0.55,
  invert: false,
  minArea: 0.4,
  maxBlobs: 8,
  smoothing: 0.6,
  shape: 'lframe',
  showId: true,
  showCoords: true,
  showConf: true,
  link: 'chamfer',
  color: '#d7ff3e',
  lineWidth: 1.5,
  textScale: 1,
  glow: 0.6,
});

// 기본값은 Sine Wave · 8초 루프 · 4스텝, Glow=Level 100% · Stretch=Treble 73% (오디오 패널 기본 화면)
export const defaultReactive = (): ReactiveParams => ({
  lfoShape: 'sine',
  loopSec: 8,
  steps: 4,
  gain: 1,
  bandGains: new Array(24).fill(1),
  glow: { src: 'level', amount: 1 },
  stretch: { src: 'treble', amount: 0.73 },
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

  // Imported sources remain available when auditioning another grade.
  pipeline.unshift(...(prev?.pipeline.filter(n => n.shader?.kind === 'overlay' && (n.shader.mediaId || n.shader.sequence)) ?? []));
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
    layout: {},
  } as Doc);
  const { branches, loose } = graph;
  const alive = new Set([...graph.pipeline, ...branches.flatMap((b) => b.pipeline), ...loose].map((n) => n.id));
  return {
    autoBalance: prev?.autoBalance ?? true,
    markersEnabled: prev?.markersEnabled ?? true,
    markers: prev?.markers ?? [],
    pipeline: graph.pipeline,
    branches,
    loose,
    // 룩을 바꿔도 남아 있는 노드에 꽂힌 와이어는 유지한다
    mods: graph.mods.filter((m) => alive.has(m.node)),
    // 고정 카드와 싱글턴도 새 체인 길이에 맞게 다시 측정·배치한다.
    layout: {},
    stretch: {
      ...defaultStretch(),
      ...(spec.stretch ?? {}),
      seed,
      seedLocked: prevStretch?.seedLocked ?? false,
    },
    typo: { ...defaultTypo(), ...(spec.typo ?? {}), wordList: prev?.typo.wordList ?? DEFAULT_WORDS },
    hud: { ...defaultHud(), ...(spec.hud ?? {}) },
    reactive,
    ...(prev?.lfo ? { lfo: prev.lfo } : {}),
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
    markers: Array.isArray(d.markers) ? d.markers : [],
    pipeline: d.pipeline,
    branches: Array.isArray(d.branches) ? d.branches : [],
    loose: Array.isArray(d.loose) ? d.loose : [],
    mods: Array.isArray(d.mods) ? d.mods : [],
    layout: d.layout && typeof d.layout === 'object' ? d.layout : {},
    stretch: { ...base.stretch, ...(d.stretch ?? {}) },
    typo: {
      ...base.typo,
      ...(d.typo ?? {}),
      // 멀티 컬러 팔레트는 2~4색만 의미가 있다 — 비었거나 망가진 저장본은 기본 팔레트로
      barColors: Array.isArray(d.typo?.barColors) && d.typo.barColors.length ? d.typo.barColors.slice(0, 4) : base.typo.barColors,
    },
    hud: { ...base.hud, ...(d.hud ?? {}) },
    reactive: { ...base.reactive, ...(d.reactive ?? {}) },
    pen: d.pen ?? base.pen,
  });
}

export interface Sample {
  file: string;
  title: string;
  /** 생략하면 이미지 — 샘플 영상은 'video' (오디오 트랙 없이 인코딩된 무음 루프) */
  kind?: 'image' | 'video';
}

/** 샘플 썸네일 경로 — public/samples/thumbs/<이름>.jpg (이미지·영상 공통) */
export const sampleThumb = (file: string): string => `./samples/thumbs/${file.replace(/\.[^.]+$/, '.jpg')}`;

export const SAMPLES: Sample[] = [
  { file: '01-pink-field.jpg', title: 'Pink Field' },
  { file: '02-white-road.jpg', title: 'White Road' },
  { file: '03-electric-state.jpg', title: 'Electric State' },
  { file: '04-neon-errand.jpg', title: 'Neon Errand' },
  { file: '05-bokeh-bloom.jpg', title: 'Bokeh Bloom' },
  { file: '06-monitor-garden.jpg', title: 'Monitor Garden' },
  { file: '07-field-rest.jpg', title: 'Field Rest' },
  { file: '08-latex-ribbon.jpg', title: 'Latex Ribbon' },
  { file: '09-flower-glitch.jpg', title: 'Flower Glitch' },
  { file: '10-fractured-face.jpg', title: 'Fractured Face' },
  { file: '11-pale-study.jpg', title: 'Pale Study' },
  { file: '12-inception-cave.jpg', title: 'Inception Cave' },
  { file: '13-matrix-rain.jpg', title: 'Matrix Rain' },
  { file: '14-overthink.jpg', title: 'Overthink' },
  { file: '15-voxel-head.jpg', title: 'Voxel Head' },
  { file: '16-pink-voxel.jpg', title: 'Pink Voxel' },
  { file: '17-surface-bloom.jpg', title: 'Surface Bloom' },
  { file: '18-gold-spores.jpg', title: 'Gold Spores' },
  { file: '19-memory-ice.jpg', title: 'Memory Ice' },
  { file: '20-weightless.jpg', title: 'Weightless' },
  { file: '21-seoul-ascent.jpg', title: 'Seoul Ascent' },
  { file: '22-color-burst.jpg', title: 'Color Burst' },
  { file: '23-rainbow-tower.jpg', title: 'Rainbow Tower' },
  { file: '24-screen-play.jpg', title: 'Screen Play' },
  { file: '25-humanity.jpg', title: 'Humanity' },
  { file: '26-dusk-ridge.jpg', title: 'Dusk Ridge' },
  { file: '27-pink-halo.jpg', title: 'Pink Halo' },
  { file: '28-confetti-rain.jpg', title: 'Confetti Rain' },
  { file: '29-pink-dust.jpg', title: 'Pink Dust' },
  { file: '30-floating-sheets.jpg', title: 'Floating Sheets' },
  { file: '31-wraith.jpg', title: 'Wraith' },
  { file: '32-fire-ridge.jpg', title: 'Fire Ridge' },
  { file: '33-streetwear-ink.jpg', title: 'Streetwear Ink' },
  { file: '34-valorant-sky.jpg', title: 'Valorant Sky' },
  // ── 샘플 영상 (무음 · 루프 · H.264) — 이미지 34장 뒤에 붙인다 ──
  { file: 'v1-drift-tokyo.mp4', title: 'Drift · Tokyo', kind: 'video' },
  { file: 'v2-shrine-corridor.mp4', title: 'Shrine Corridor', kind: 'video' },
  { file: 'v3-cyber-visor.mp4', title: 'Cyber Visor', kind: 'video' },
  { file: 'v4-prism-burst.mp4', title: 'Prism Burst', kind: 'video' },
];

export const SAMPLE_IMAGES: Sample[] = SAMPLES.filter((s) => s.kind !== 'video');
export const SAMPLE_VIDEOS: Sample[] = SAMPLES.filter((s) => s.kind === 'video');

export interface InspirePair {
  /** public/samples 의 샘플 파일 */
  file: string;
  /** 그 미디어의 색감·피사체에 실제로 어울리는 룩 id */
  look: string;
}

/**
 * Inspire 큐레이션 — 38개 샘플 미디어(영상 4 + 이미지 34)와 룩의 1:1 짝.
 * 순서가 곧 순환 순서다(영상 → 이미지 → 영상 → 이미지 … 로 번갈아 돌아간다).
 * 무작위가 아니라 손으로 고른 고정 표라서 같은 순서로 돌면 같은 결과가 나온다.
 */
export const INSPIRE_PAIRS: InspirePair[] = [
  // 진입 영상(프리즘 버스트) — 시그니처 대표 룩
  { file: 'v4-prism-burst.mp4', look: 'luminous-ascii' },
  // 영상 3편 사이사이에 이미지를 끼워 영상 → 이미지 → 영상 … 흐름을 만든다
  { file: '01-pink-field.jpg', look: 'dream-bloom' },
  { file: 'v1-drift-tokyo.mp4', look: 'motion-trails' },
  { file: '02-white-road.jpg', look: 'swiss-stretch' },
  { file: 'v2-shrine-corridor.mp4', look: 'cold-steel' },
  { file: '03-electric-state.jpg', look: 'duo-pop' },
  { file: 'v3-cyber-visor.mp4', look: 'mirror-mix' },
  // 나머지 이미지 — 인물·자연·추상·네온 각각의 결에 맞춘 짝
  { file: '04-neon-errand.jpg', look: 'dither-crt' },
  { file: '05-bokeh-bloom.jpg', look: 'disco-sparkle' },
  { file: '06-monitor-garden.jpg', look: 'newsprint' },
  { file: '07-field-rest.jpg', look: 'sunset-poster' },
  { file: '08-latex-ribbon.jpg', look: 'chrome-flow' },
  { file: '09-flower-glitch.jpg', look: 'mandala' },
  { file: '10-fractured-face.jpg', look: 'cmyk-press' },
  { file: '11-pale-study.jpg', look: 'bayer-1bit' },
  { file: '12-inception-cave.jpg', look: 'night-ops' },
  { file: '13-matrix-rain.jpg', look: 'matrix-rain' },
  { file: '14-overthink.jpg', look: 'acid-mandala' },
  { file: '15-voxel-head.jpg', look: 'lego-brick' },
  { file: '16-pink-voxel.jpg', look: 'pixel-mosaic' },
  { file: '17-surface-bloom.jpg', look: 'disco-sparkle' },
  { file: '18-gold-spores.jpg', look: 'stage-bloom' },
  { file: '19-memory-ice.jpg', look: 'glass-blocks' },
  { file: '20-weightless.jpg', look: 'liquid-lens' },
  { file: '21-seoul-ascent.jpg', look: 'signal-poster' },
  { file: '22-color-burst.jpg', look: 'acid-bath' },
  { file: '23-rainbow-tower.jpg', look: 'anamorphic' },
  { file: '24-screen-play.jpg', look: 'led-wall' },
  { file: '25-humanity.jpg', look: 'heat-seeker' },
  { file: '26-dusk-ridge.jpg', look: 'anamorphic' },
  { file: '27-pink-halo.jpg', look: 'reeded-glass' },
  { file: '28-confetti-rain.jpg', look: 'pixel-melt' },
  { file: '29-pink-dust.jpg', look: 'punk-tritone' },
  { file: '30-floating-sheets.jpg', look: 'crt-98' },
  { file: '31-wraith.jpg', look: 'chrome-bloom' },
  { file: '32-fire-ridge.jpg', look: 'heat-smear' },
  { file: '33-streetwear-ink.jpg', look: 'crosshatch-print' },
  { file: '34-valorant-sky.jpg', look: 'ghost-protocol' },
];
