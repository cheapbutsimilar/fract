// 프로젝트 문서(Doc) 타입. Doc 은 undo/redo 대상이며 렌더 루프가 매 프레임 직접 읽는다.

/** 기존(코어) 시그니처 셰이더 */
export type CoreShaderKind = 'rim' | 'shadow' | 'threshold' | 'dualbit' | 'chrome' | 'thermal' | 'acid' | 'crt';

/** 2.0 확장 이펙트 (src/fx/<kind>.ts 에 GLSL + 파라미터 정의) */
export type ExtShaderKind =
  | 'ascii'
  | 'halftone'
  | 'dither'
  | 'pixelsort'
  | 'mosh'
  | 'glass'
  | 'chroma'
  | 'bloom'
  | 'blend'
  | 'glitch'
  | 'duotone'
  | 'kaleido'
  | 'sketch'
  | 'mosaic'
  | 'lego'
  | 'disco'
  | 'exposure'
  | 'levels'
  | 'hueSat'
  | 'grade'
  | 'overlay'
  | 'transform'
  | 'blurGrain'
  | 'feedback'
  | 'displace'
  | 'magpie'
  | 'afterglow'
  | 'slipstream'
  | 'codeveil'
  | 'opaline'
  | 'tremor'
  | 'risograph'
  | 'linocut'
  | 'slitscan'
  | 'specimen'
  | 'pentone';

export type ShaderKind = CoreShaderKind | ExtShaderKind;

export type NodeType = 'stretch' | 'typo' | 'shader' | 'hud';

export interface ImageSequence {
  fps: number;
  start: number;
  loop: boolean;
  clips: { mediaId: string; frames: number }[];
}

export interface ShaderState {
  sequence?: ImageSequence;
  kind: ShaderKind;
  /** 원본 크기와 무관한 정규화된 좌표. 각 셰이더가 독립적인 스트로크를 가진다. */
  brush?: number[][];
  mediaId?: string;
  /** 원본과의 블렌드 0..1 */
  mix: number;
  /** 숫자 파라미터 (shaderDefs 의 key) */
  p: Record<string, number>;
  /** 컬러 파라미터 (#rrggbb) */
  c: Record<string, string>;
}

export interface PipeNode {
  id: string;
  type: NodeType;
  enabled: boolean;
  shader?: ShaderState;
}

export interface StretchParams {
  /** 세분화 복잡도 0..1 */
  complexity: number;
  /** 그리드 밀도 0..1 */
  density: number;
  /** 재배열/반복 오프셋 % */
  offset: number;
  /** 스트레치 강도 % */
  strength: number;
  /** 0 = 100H/0V … 100 = 0H/100V */
  balance: number;
  /** 키네틱 드리프트 0..1 */
  motion: number;
  seed: number;
  seedLocked: boolean;
  /** 셀 경로별 수동 오버라이드 */
  pinned: string[];
  flipped: string[];
  split: string[];
}

export interface TypoParams {
  wireframe: boolean;
  lineWidth: number;
  lineColor: string;
  lineOpacity: number;
  indices: boolean;
  words: boolean;
  wordDensity: number;
  fontScale: number;
  textColor: string;
  bars: boolean;
  barDensity: number;
  barColor: string;
  /** 멀티 컬러 바 팔레트 (2~4색) — 켜면 바마다 이 색이 번갈아 쓰인다 */
  barColors: string[];
  barMulti: boolean;
  wordList: string;
}

export type HudMode = 'subject' | 'feature' | 'brightness' | 'motion' | 'edge';
export type HudShape = 'rect' | 'lframe' | 'cross' | 'ellipse' | 'reticle';
export type HudLink = 'elbow' | 'chamfer' | 'none' | 'line' | 'curve' | 'bolt';

export interface HudParams {
  mode: HudMode;
  threshold: number;
  invert: boolean;
  /** 최소 블롭 면적 (프레임 대비 %) */
  minArea: number;
  maxBlobs: number;
  /** EMA 스무딩 0..1 (클수록 더 부드럽고 느림) */
  smoothing: number;
  shape: HudShape;
  showId: boolean;
  showCoords: boolean;
  showConf: boolean;
  link: HudLink;
  color: string;
  lineWidth: number;
  textScale: number;
  glow: number;
}

export type ReactSource = 'bass' | 'treble' | 'level';

export interface ReactMap {
  src: ReactSource;
  amount: number;
}

export interface ReactiveParams {
  lfoShape: 'sine' | 'step';
  /** 키네틱 루프 길이(초) 4..8 */
  loopSec: number;
  /** 루프당 스텝 수 */
  steps: number;
  gain: number;
  /** 24밴드 EQ 게인 0..2 */
  bandGains: number[];
  glow: ReactMap;
  stretch: ReactMap;
  hud: ReactMap;
}

export interface PenState {
  /** 스트로크별 [x0,y0,x1,y1,…] (0..1, y-down) */
  strokes: number[][];
  width: number;
}

/** Flow 2.0: 같은 소스에서 갈라지는 비교용 병렬 체인 */
export const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'difference', 'add', 'subtract', 'hue', 'color'] as const;
export interface Branch {
  /** Unset preserves comparison-only branches in existing projects. */
  blend?: { mode: typeof BLEND_MODES[number]; opacity: number };
  id: string;
  name: string;
  pipeline: PipeNode[];
}

/** 오디오와 독립된 타임라인 기반 LFO */
export const WAVEFORMS = ['Sine', 'Triangle', 'Pulse', 'Random', 'Noise', 'Sawtooth'] as const;
export interface Oscillator {
  wave: typeof WAVEFORMS[number];
  speed: number;
  phase: number;
}
export const DEFAULT_LFO: Oscillator = { wave: 'Sine', speed: 1, phase: 0 };

export type ModSource = 'lfo' | 'mid' | 'rms' | 'bass' | 'treble' | 'level' | 'motion' | 'trackX' | 'trackY';

/** 신호 → 파라미터 와이어. value = base + amount × (max − min) × signal (범위로 클램프) */
export interface ModWire {
  id: string;
  src: ModSource;
  /** 대상 노드 id (메인·분기·떠 있는 노드 모두 가능) */
  node: string;
  /** 대상 파라미터 key (src/engine/mods.ts 의 modTargets 참고) */
  key: string;
  /** -1..1 */
  amount: number;
}

export interface NodePos {
  x: number;
  y: number;
}

export interface LookMarker {
  at: number;
  name: string;
  /** 룩 생성 시점의 스냅샷. 내부 마커는 항상 비워 둔다. */
  look: Doc & { markers: [] };
}

export interface Doc {
  markers: LookMarker[];
  markersEnabled: boolean;
  autoBalance: boolean;
  /** 메인 체인 — Studio 화면·Output·내보내기가 쓰는 결과 */
  pipeline: PipeNode[];
  /** Flow 병렬 분기(비교용) */
  branches: Branch[];
  /** 어떤 체인에도 연결되지 않은 노드 */
  loose: PipeNode[];
  /** 신호 → 파라미터 와이어 */
  mods: ModWire[];
  lfo?: Oscillator;
  /** Flow 캔버스 노드 좌표(월드 px). 없으면 자동 배치 */
  layout: Record<string, NodePos>;
  stretch: StretchParams;
  typo: TypoParams;
  hud: HudParams;
  reactive: ReactiveParams;
  pen: PenState;
  bg: string;
}

export interface SourceMeta {
  id: number;
  kind: 'image' | 'video' | 'procedural';
  name: string;
  w: number;
  h: number;
  duration: number;
  hasAlpha: boolean;
}

export interface AudioMeta {
  name: string;
  duration: number;
  fromVideo: boolean;
}
