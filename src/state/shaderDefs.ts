import type { ShaderKind, ShaderState } from './types';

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
}

export interface CDef {
  key: string;
  label: string;
  def: string;
}

export interface ShaderDef {
  kind: ShaderKind;
  label: string;
  blurb: string;
  params: PDef[];
  colors: CDef[];
}

const f = (key: string, label: string, min: number, max: number, def: number, step = 0.01, unit?: string): PDef => ({
  key,
  label,
  min,
  max,
  step,
  def,
  unit,
});
const sel = (key: string, label: string, options: string[], def = 0): PDef => ({
  key,
  label,
  min: 0,
  max: options.length - 1,
  step: 1,
  def,
  options,
});
const col = (key: string, label: string, def: string): CDef => ({ key, label, def });

export const SHADER_DEFS: Record<ShaderKind, ShaderDef> = {
  rim: {
    kind: 'rim',
    label: 'Rim Light',
    blurb: '엣지·알파·펜 패스를 따라 흐르는 네온 역광',
    params: [
      sel('source', 'Trace', ['Sobel Edge', 'Alpha Edge', 'Pen Path Only']),
      f('edge', 'Edge Sensitivity', 0, 1, 0.55),
      f('dir', 'Directional', 0, 1, 0.6),
      f('angle', 'Light Angle', 0, 360, 60, 1, '°'),
      f('intensity', 'Rim Intensity', 0, 3, 1.4),
      f('glow', 'Glow', 0, 3, 1.2),
      f('width', 'Glow Width', 0.5, 12, 4, 0.1),
      f('spread', 'Light Throw', 0, 1, 0.35),
      f('dim', 'Dim Base', 0, 1, 0.55),
    ],
    colors: [col('color', 'Rim', '#ff2fd0'), col('color2', 'Glow', '#27e0ff')],
  },
  shadow: {
    kind: 'shadow',
    label: 'Shadow + Reflection',
    blurb: '방향성 그림자와 바닥 반사',
    params: [
      sel('matte', 'Subject Matte', ['Auto', 'Alpha', 'Luma · Bright', 'Luma · Dark']),
      f('key', 'Key Level', 0, 1, 0.42),
      f('ksoft', 'Key Softness', 0.01, 0.5, 0.12),
      f('angle', 'Shadow Angle', 0, 360, 315, 1, '°'),
      f('dist', 'Distance', 0, 1, 0.22),
      f('soft', 'Softness', 0.5, 14, 6, 0.1),
      f('opacity', 'Shadow Opacity', 0, 1, 0.75),
      f('floor', 'Floor Line', 0.3, 1, 0.82),
      f('reflect', 'Reflection', 0, 1, 0.55),
      f('fade', 'Reflection Fade', 0, 1, 0.45),
      f('ripple', 'Ripple', 0, 1, 0.15),
    ],
    colors: [col('shadowCol', 'Shadow', '#050308')],
  },
  threshold: {
    kind: 'threshold',
    label: 'Color Threshold',
    blurb: '2~3톤 임계값 팝/펑크 컬러 분리',
    params: [
      sel('tones', 'Tones', ['2 Tone', '3 Tone'], 1),
      f('t1', 'Threshold 1', 0, 1, 0.34),
      f('t2', 'Threshold 2', 0, 1, 0.62),
      f('soft', 'Softness', 0, 1, 0.04),
      f('ink', 'Ink Outline', 0, 1, 0.0),
      f('grain', 'Grain', 0, 1, 0.12),
    ],
    colors: [col('colA', 'Shadow', '#0a0a0a'), col('colB', 'Mid', '#ff2d6f'), col('colC', 'Highlight', '#ffe94a')],
  },
  dualbit: {
    kind: 'dualbit',
    label: 'Dual Bitmap',
    blurb: '하이라이트와 섀도우를 서로 다른 비트맵으로',
    params: [
      f('split', 'Tone Split', 0.05, 0.95, 0.5),
      sel('patA', 'Highlight Pattern', ['Bayer', 'Dots', 'Lines', 'Cross', 'Noise'], 1),
      f('scaleA', 'Highlight Scale', 0.5, 6, 1.6, 0.05),
      sel('patB', 'Shadow Pattern', ['Bayer', 'Dots', 'Lines', 'Cross', 'Noise'], 2),
      f('scaleB', 'Shadow Scale', 0.5, 6, 1.2, 0.05),
      f('contrast', 'Contrast', 0.5, 2.5, 1.25),
    ],
    colors: [
      col('hiInk', 'Hi Ink', '#111111'),
      col('hiPaper', 'Hi Paper', '#f3efe4'),
      col('loInk', 'Lo Ink', '#f3efe4'),
      col('loPaper', 'Lo Paper', '#1c35ff'),
    ],
  },
  chrome: {
    kind: 'chrome',
    label: 'Liquid Chrome',
    blurb: '명암을 높이맵으로 읽는 흐르는 크롬',
    params: [
      f('relief', 'Relief', 0, 3, 1.3),
      f('smooth', 'Smoothness', 0, 1, 0.45),
      f('flow', 'Flow', 0, 1, 0.5),
      f('speed', 'Flow Speed', 0, 2, 0.8),
      f('fresnel', 'Fresnel', 0, 2, 0.6),
      f('tintMix', 'Tint', 0, 1, 0.15),
      f('contrast', 'Contrast', 0.5, 2.5, 1.35),
    ],
    colors: [col('tint', 'Tint', '#9fd0ff')],
  },
  thermal: {
    kind: 'thermal',
    label: 'Thermal Heat Trace',
    blurb: '열화상 팔레트와 잔열 트레일',
    params: [
      f('gain', 'Gain', 0.3, 3, 1.25),
      f('bias', 'Bias', -0.5, 0.5, 0),
      f('trail', 'Heat Trail', 0, 0.99, 0.9),
      f('contour', 'Iso Contours', 0, 1, 0.25),
      f('noise', 'Sensor Noise', 0, 1, 0.2),
    ],
    colors: [],
  },
  acid: {
    kind: 'acid',
    label: 'Acid Negative',
    blurb: '반전·솔라라이즈·채널 분리의 사이키델릭',
    params: [
      f('invert', 'Invert', 0, 1, 1),
      f('acid', 'Acid Palette', 0, 1, 0.7),
      f('freq', 'Band Frequency', 0.5, 4, 1.4),
      f('hue', 'Hue Phase', 0, 1, 0.12),
      f('cycle', 'Hue Cycles / Loop', 0, 3, 1, 1),
      f('shift', 'Channel Shift', 0, 3, 0.8),
      f('flow', 'Warp', 0, 1, 0.3),
      f('sat', 'Saturation', 0, 2, 1.25),
    ],
    colors: [],
  },
  crt: {
    kind: 'crt',
    label: 'Night Vision & CRT 98',
    blurb: '스캔라인·색수차·필름 그레인',
    params: [
      sel('mode', 'Mode', ['CRT 98', 'Night Vision']),
      f('scan', 'Scanlines', 0, 1, 0.45),
      f('lines', 'Line Count', 120, 900, 420, 1),
      f('aberr', 'Aberration', 0, 3, 1),
      f('grain', 'Film Grain', 0, 1, 0.35),
      f('curve', 'Curvature', 0, 1, 0.25),
      f('vig', 'Vignette', 0, 1, 0.6),
      f('grille', 'Phosphor Mask', 0, 1, 0.3),
      f('flicker', 'Flicker', 0, 1, 0.25),
      f('glow', 'Bloom', 0, 2, 0.6),
      f('gain', 'NV Gain', 0.5, 4, 1.8),
    ],
    colors: [col('phosphor', 'Phosphor', '#3dff6e')],
  },
};

export const SHADER_ORDER: ShaderKind[] = [
  'rim',
  'shadow',
  'threshold',
  'dualbit',
  'chrome',
  'thermal',
  'acid',
  'crt',
];

export function defaultShader(kind: ShaderKind, over?: Partial<ShaderState>): ShaderState {
  const def = SHADER_DEFS[kind];
  const p: Record<string, number> = {};
  const c: Record<string, string> = {};
  for (const d of def.params) p[d.key] = d.def;
  for (const d of def.colors) c[d.key] = d.def;
  return {
    kind,
    mix: over?.mix ?? 1,
    p: { ...p, ...(over?.p ?? {}) },
    c: { ...c, ...(over?.c ?? {}) },
  };
}
