// Pixel Art / Mosaic — 셀 평균색을 픽셀 블록으로 굳히는 순수 픽셀레이션.
// (Glass / Refraction 의 Block Tiles 는 타일마다 굴절·베벨이 있는 유리라 결과가 다르다)
import { FX } from '../engine/glsl';
import { LIB_A } from './libA';
import { col, f, sel, type FxModule } from './params';

const MAIN = `${FX}
${LIB_A}
uniform float u_mode;
uniform float u_cell;
uniform float u_gap;
uniform float u_bevel;
uniform float u_vary;
uniform float u_levels;
uniform float u_palette;
uniform float u_contrast;
uniform float u_bright;
uniform float u_gloss;
uniform float u_pulse;
uniform vec3 u_ink;
uniform vec3 u_paper;

// PICO-8 16색 (픽셀아트 팔레트)
vec3 pico8(int i) {
  if (i == 0) return vec3(0.0, 0.0, 0.0);
  if (i == 1) return vec3(0.114, 0.169, 0.325);
  if (i == 2) return vec3(0.494, 0.145, 0.325);
  if (i == 3) return vec3(0.0, 0.529, 0.318);
  if (i == 4) return vec3(0.671, 0.322, 0.212);
  if (i == 5) return vec3(0.373, 0.341, 0.310);
  if (i == 6) return vec3(0.761, 0.765, 0.780);
  if (i == 7) return vec3(1.0, 0.945, 0.910);
  if (i == 8) return vec3(1.0, 0.0, 0.302);
  if (i == 9) return vec3(1.0, 0.639, 0.0);
  if (i == 10) return vec3(1.0, 0.925, 0.153);
  if (i == 11) return vec3(0.0, 0.894, 0.212);
  if (i == 12) return vec3(0.161, 0.678, 1.0);
  if (i == 13) return vec3(0.514, 0.463, 0.612);
  if (i == 14) return vec3(1.0, 0.467, 0.659);
  return vec3(1.0, 0.8, 0.667);
}

vec3 picoNearest(vec3 c) {
  vec3 best = pico8(0);
  float bd = 1e9;
  for (int i = 0; i < 16; i++) {
    vec3 p = pico8(i);
    vec3 d = c - p;
    float dd = dot(d, d);
    if (dd < bd) { bd = dd; best = p; }
  }
  return best;
}

vec3 quantize(vec3 c, float n) {
  float m = max(n - 1.0, 1.0);
  return clamp(floor(c * m + 0.5) / m, 0.0, 1.0);
}

vec3 paletteColor(vec3 c) {
  int p = int(u_palette + 0.5);
  vec3 q = quantize(c, u_levels);
  if (p == 1) return picoNearest(clamp(c, 0.0, 1.0));
  if (p == 2) {
    // Game Boy 4단 그린
    float l = luma(q);
    if (l < 0.25) return vec3(0.059, 0.220, 0.059);
    if (l < 0.5) return vec3(0.188, 0.384, 0.188);
    if (l < 0.75) return vec3(0.545, 0.674, 0.058);
    return vec3(0.608, 0.737, 0.058);
  }
  if (p == 3) return mix(u_ink, u_paper, luma(q));
  return q;
}

vec3 tapAvg(vec2 fc, float S) {
  vec2 off = vec2(S * 0.22, S * 0.22);
  vec3 c = texture(u_tex, clamp(fc / u_res, 0.0, 1.0)).rgb;
  c += texture(u_tex, clamp((fc + vec2(off.x, off.y)) / u_res, 0.0, 1.0)).rgb;
  c += texture(u_tex, clamp((fc + vec2(-off.x, off.y)) / u_res, 0.0, 1.0)).rgb;
  c += texture(u_tex, clamp((fc + vec2(off.x, -off.y)) / u_res, 0.0, 1.0)).rgb;
  c += texture(u_tex, clamp((fc + vec2(-off.x, -off.y)) / u_res, 0.0, 1.0)).rgb;
  return c * 0.2;
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  int mode = int(u_mode + 0.5);
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float S = max(u_cell * u_px * (1.0 - pulse * 0.08), 1.0);
  float aa = max(u_px * 0.8, 1.0) / S;
  vec2 fc = v_uv * u_res;
  vec2 g = fc / S;
  vec2 id = floor(g);
  vec2 l = fract(g) - 0.5;

  // 블록 색: 픽셀아트 모드는 중심 1탭(선명), 모자이크는 5탭 평균(부드러운 덩어리)
  vec3 c = mode == 2
    ? texture(u_tex, clamp((id + 0.5) * S / u_res, 0.0, 1.0)).rgb
    : tapAvg((id + 0.5) * S, S);
  c = toneRGB(c, u_contrast, u_bright);
  c = paletteColor(c);

  // 모서리에서의 위치(0 가장자리 .. 0.5 중심) — 갭·베벨 계산용
  float dEdge = 0.5 - max(abs(l.x), abs(l.y));
  float gapW = mode == 2 ? 0.02 + u_gap * 0.12 : u_gap * 0.28;
  float tile = smoothstep(gapW - aa, gapW + aa, dEdge);

  vec3 gapCol = u_ink * (mode == 2 ? 0.55 : 0.32);

  if (mode == 0) {
    // Flat: 순수 모자이크 블록
    vec3 col = mix(gapCol, c, tile);
    o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
    return;
  }

  // Beveled / Pixel Grid: 타일을 살짝 부풀린 돔으로 보고 조명
  float z = sqrt(max(1.0 - 4.0 * dot(l, l), 0.004));
  vec3 n = normalize(vec3(l * 2.0, z));
  vec3 L = normalize(vec3(-0.45, 0.6, 0.75));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float rel = mode == 2 ? 0.35 : 1.0;
  float diff = clamp(dot(n, L), 0.0, 1.0);
  float spec = pow(clamp(dot(n, H), 0.0, 1.0), 28.0) * u_gloss;
  vec3 lit = c * (0.72 + 0.5 * diff * u_bevel * rel) + spec * u_bevel * rel * (0.6 + pulse);
  // 타일별 미세한 밝기 변주(모자이크 타일의 접착 틈 느낌)
  lit *= 1.0 + u_vary * (hash12(id) - 0.5) * 0.28;
  lit = mix(gapCol, lit, tile);
  o = vec4(mix(base, clamp(lit, 0.0, 1.0), u_mix), 1.0);
}`;

export const mosaic: FxModule = {
  def: {
    kind: 'mosaic',
    label: 'Pixel Art / Mosaic',
    blurb: '픽셀 블록 모자이크 · 픽셀아트 팔레트 · 타일 베벨',
    cat: 'material',
    params: [
      sel('mode', 'Style', ['Mosaic Blocks', 'Beveled Tiles', 'Pixel Art Grid']),
      f('cell', 'Cell Size', 2, 64, 14, 0.5, 'px'),
      f('gap', 'Grid Gap', 0, 1, 0.35),
      f('bevel', 'Tile Bevel', 0, 1, 0.55),
      f('vary', 'Tile Variation', 0, 1, 0.25),
      f('levels', 'Color Steps', 2, 16, 6, 1),
      sel('palette', 'Palette', ['Source Colors', 'PICO-8', 'Game Boy', 'Duo Ink']),
      f('contrast', 'Contrast', 0.5, 2.5, 1.15),
      f('bright', 'Brightness', -0.4, 0.4, 0),
      f('gloss', 'Tile Gloss', 0, 1.5, 0.45),
      f('pulse', 'Audio Pulse', 0, 1, 0.25),
    ],
    colors: [col('ink', 'Ink', '#0a0a0c'), col('paper', 'Paper', '#f2efe4')],
  },
  source: { main: MAIN },
};
