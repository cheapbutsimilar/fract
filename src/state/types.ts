// 프로젝트 문서(Doc) 타입. Doc 은 undo/redo 대상이며 렌더 루프가 매 프레임 직접 읽는다.

export type ShaderKind =
  | 'rim'
  | 'shadow'
  | 'threshold'
  | 'dualbit'
  | 'chrome'
  | 'thermal'
  | 'acid'
  | 'crt';

export type NodeType = 'stretch' | 'typo' | 'shader' | 'hud';

export interface ShaderState {
  kind: ShaderKind;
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
  wordList: string;
}

export type HudMode = 'brightness' | 'motion' | 'edge';
export type HudShape = 'rect' | 'lframe' | 'cross' | 'ellipse' | 'reticle';
export type HudLink = 'none' | 'line' | 'curve' | 'bolt';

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

export interface Doc {
  pipeline: PipeNode[];
  stretch: StretchParams;
  typo: TypoParams;
  hud: HudParams;
  reactive: ReactiveParams;
  pen: PenState;
  bg: string;
}

export interface SourceMeta {
  id: number;
  kind: 'image' | 'video';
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
