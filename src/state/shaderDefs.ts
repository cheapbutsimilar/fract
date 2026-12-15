import { EXT_FX, EXT_ORDER } from '../fx';
import { DEFAULT_MIX, col, f, lumaMask, sel, type ShaderDef } from '../fx/params';
import type { CoreShaderKind, ShaderKind, ShaderState } from './types';

export type { CDef, FxCat, PDef, ShaderDef } from '../fx/params';
export { FX_CAT_LABEL } from '../fx/params';

const CORE_DEFS: Record<CoreShaderKind, ShaderDef> = {
  rim: {
    kind: 'rim',
    cat: 'light',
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
    cat: 'light',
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
    cat: 'color',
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
    cat: 'print',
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
    cat: 'distort',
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
    cat: 'time',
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
    cat: 'color',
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
    cat: 'distort',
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

export const SHADER_DEFS: Record<ShaderKind, ShaderDef> = {
  ...CORE_DEFS,
  ...Object.fromEntries(Object.entries(EXT_FX).map(([k, m]) => [k, m.def])),
} as Record<ShaderKind, ShaderDef>;

export const SHADER_ORDER: ShaderKind[] = ['rim', 'shadow', 'threshold', 'dualbit', 'chrome', 'thermal', 'acid', 'crt', ...EXT_ORDER];

/**
 * 이펙트별 기본 Effect Mask.
 * 화면 전체를 질감으로 덮는 표면·텍스처 계열은 휘도 하이라이트 구간에만 얹어 어두운 실루엣을 살린다.
 * 색보정·톤 대체(듀오톤·임계값·열화상 등)와 전체 프레임이 자연스러운 변형·합성(변형·타일, 크롬, 유리,
 * 만화경, CRT, 블렌드·오버레이, 피드백·모시)은 마스크 없이 원본 그대로 두는 게 맞아 넣지 않는다.
 */
export const DEFAULT_EFFECT_MASK: Partial<Record<ShaderKind, Record<string, number>>> = {
  // 디스코는 성진이 직접 잡은 값(0.30 / 1.00 / 0.10)을 기본으로 쓴다
  disco: lumaMask(0.3, 0.1),
  ascii: lumaMask(0.22),
  halftone: lumaMask(0.24),
  dither: lumaMask(0.2),
  mosaic: lumaMask(0.2),
  lego: lumaMask(0.22),
  glitch: lumaMask(0.15),
  pixelsort: lumaMask(0.3),
  chroma: lumaMask(0.25, 0.15),
  bloom: lumaMask(0.3, 0.15),
};

export function defaultShader(kind: ShaderKind, over?: Partial<ShaderState>): ShaderState {
  const def = SHADER_DEFS[kind];
  const p: Record<string, number> = {};
  const c: Record<string, string> = {};
  for (const d of def.params) p[d.key] = d.def;
  for (const d of def.colors) c[d.key] = d.def;
  Object.assign(p, DEFAULT_EFFECT_MASK[kind] ?? {});
  return {
    kind,
    ...(def.text ? { text: over?.text ?? def.text.def } : {}),
    ...(over?.mediaId ? { mediaId: over.mediaId } : {}),
    ...(over?.brush ? { brush: over.brush } : {}),
    mix: over?.mix ?? DEFAULT_MIX[def.cat],
    p: { ...p, ...(over?.p ?? {}) },
    c: { ...c, ...(over?.c ?? {}) },
  };
}
