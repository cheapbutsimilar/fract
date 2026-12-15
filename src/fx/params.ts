// 이펙트 파라미터 정의 타입·헬퍼 (코어 shaderDefs 와 확장 src/fx/* 공용 — 런타임 순환 import 방지용으로 분리)
import type { ShaderKind } from '../state/types';
import type { FxSource } from '../engine/glsl';

export interface PDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  def: number;
  unit?: string;
  /** 있으면 슬라이더 대신 셀렉트 (값 = 인덱스) */
  options?: string[];
  /** 있으면 슬라이더 대신 스위치 (0/1) */
  toggle?: boolean;
}

export interface CDef {
  key: string;
  label: string;
  def: string;
}

/** 노드 추가 메뉴·LOOKS 필터에서 쓰는 이펙트 카테고리 */
export type FxCat = 'generator' | 'light' | 'color' | 'print' | 'distort' | 'time' | 'material' | 'composite';

export const FX_CAT_LABEL: Record<FxCat, string> = {
  generator: 'Generator',
  light: 'Light · Glow',
  color: 'Color · Tone',
  print: 'Print · Glyph',
  distort: 'Distort · Lens',
  time: 'Time · Feedback',
  material: 'Material · Surface',
  composite: 'Composite',
};

export interface ShaderDef {
  kind: ShaderKind;
  label: string;
  blurb: string;
  cat: FxCat;
  params: PDef[];
  colors: CDef[];
  text?: { label: string; def: string };
}

/** 확장 이펙트 모듈: 파라미터 정의 + GLSL */
export interface FxModule {
  def: ShaderDef;
  source: FxSource;
}

export const f = (key: string, label: string, min: number, max: number, def: number, step = 0.01, unit?: string): PDef => ({
  key,
  label,
  min,
  max,
  step,
  def,
  unit,
});

export const sel = (key: string, label: string, options: string[], def = 0): PDef => ({
  key,
  label,
  min: 0,
  max: options.length - 1,
  step: 1,
  def,
  options,
});

export const col = (key: string, label: string, def: string): CDef => ({ key, label, def });

/** 0/1 스위치 파라미터 (Inspector·Flow Options 에서 Switch 로 그려진다) */
export const tog = (key: string, label: string, def = 0): PDef => ({ key, label, min: 0, max: 1, step: 1, def, toggle: true });

// 색 전체를 교체하는 효과와 국소 광원·왜곡은 시작 혼합량을 다르게 둔다.
export const DEFAULT_MIX: Record<FxCat, number> = {
  generator: 1, light: 0.78, color: 0.72, print: 0.84, distort: 0.86,
  time: 0.76, material: 0.84, composite: 0.8,
};

// 공유 파라미터는 기존 Blend 등의 maskMode·feather 키와 충돌하지 않게 별도로 둔다.
// 이전 룩의 p에는 이 키들이 없으므로 모드 0(원래 패스)으로 동작한다.
export const MASK = { off: 0, luma: 1, color: 2, track: 3, shape: 4, subject: 5 } as const;
export const MASK_LABELS = ['Off (Full)', 'Luma Range', 'Color / Edge', 'Track / Motion', 'Shape / Brush', 'AI Subject (Image)'];
export const MASK_PARAMS = {
  fxMin: f('fxMin', 'Luma Min', 0, 1, 0.35),
  fxMax: f('fxMax', 'Luma Max', 0, 1, 1),
  fxColor: sel('fxColor', 'Key', ['Hue / Chroma', 'Contour Edge']),
  fxHue: f('fxHue', 'Hue', 0, 360, 0, 1, '°'),
  fxRange: f('fxRange', 'Hue Range', 1, 180, 35, 1, '°'),
  fxChroma: f('fxChroma', 'Min Chroma', 0, 1, 0.15),
  fxEdge: f('fxEdge', 'Edge Threshold', 0, 1, 0.15),
  fxTrack: sel('fxTrack', 'Region', ['Inside Boxes', 'Outside Boxes', 'Motion Energy']),
  fxShape: sel('fxShape', 'Shape', ['Ellipse', 'Rectangle', 'Brush']),
  fxX: f('fxX', 'Center X', 0, 1, 0.5),
  fxY: f('fxY', 'Center Y', 0, 1, 0.5),
  fxW: f('fxW', 'Width', 0.01, 2, 0.6),
  fxH: f('fxH', 'Height', 0.01, 2, 0.6),
  fxBrush: f('fxBrush', 'Brush Size', 0.01, 0.5, 0.1),
  fxFeather: f('fxFeather', 'Feather', 0, 1, 0.1),
  fxInvert: tog('fxInvert', 'Invert Mask'),
};
export type MaskKey = keyof typeof MASK_PARAMS;
export const maskValue = (params: Record<string, number>, key: MaskKey) => params[key] ?? MASK_PARAMS[key].def;

/** 이펙트 기본값으로 쓰는 휘도 마스크 프리셋 — 어두운 실루엣은 원본으로 두고 하이라이트에만 얹는다 */
export const lumaMask = (min: number, feather = 0.12, max = 1): Record<string, number> => ({
  fxMask: MASK.luma,
  fxMin: min,
  fxMax: max,
  fxFeather: feather,
});

// 렌더 루프의 각 패스에서 새 배열을 할당하지 않는다.
const m = MASK_PARAMS;
const controls = (...fields: PDef[]) => [...fields, m.fxFeather, m.fxInvert];
const maskFields = {
  off: [] as PDef[],
  luma: controls(m.fxMin, m.fxMax),
  edge: controls(m.fxColor, m.fxEdge),
  hue: controls(m.fxColor, m.fxHue, m.fxRange, m.fxChroma),
  track: controls(m.fxTrack),
  brush: controls(m.fxShape, m.fxBrush),
  shape: controls(m.fxShape, m.fxX, m.fxY, m.fxW, m.fxH),
  subject: controls(),
};

export function maskControls(p: Record<string, number>): readonly PDef[] {
  switch (p.fxMask) {
    case MASK.luma: return maskFields.luma;
    case MASK.color: return p.fxColor ? maskFields.edge : maskFields.hue;
    case MASK.track: return maskFields.track;
    case MASK.shape: return p.fxShape === 2 ? maskFields.brush : maskFields.shape;
    case MASK.subject: return maskFields.subject;
    default: return maskFields.off;
  }
}
