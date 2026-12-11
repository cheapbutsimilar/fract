// Bayer / Floyd Dither — 픽셀화 + 순서 디더(Bayer·IGN) / 오차 확산 GPU 근사, 팔레트 양자화.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

// Floyd–Steinberg 근사: GPU 는 스캔 순서 의존 오차 확산을 그대로 못 하므로,
// 앞선 4이웃(←, ↖, ↑, ↗)이 "각자 받은 오차까지 포함해" 양자화됐을 때의 오차를 2단계 깊이로 추정해
// FS 가중치(7/16, 1/16, 5/16, 3/16)로 받아온다. 패턴 고착을 막으려고 약한 IGN 지터를 섞는다.
const MAIN = `${FX}
${LIB_A}
uniform float u_pattern;
uniform float u_palette;
uniform float u_pixel;
uniform float u_levels;
uniform float u_contrast;
uniform float u_bright;
uniform float u_spread;
uniform float u_anim;
uniform float u_pulse;
uniform vec3 u_ink;
uniform vec3 u_paper;

int gPal;
float gLv;
float gCell;
float gBright;

float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// 팔레트 값 공간: 모노·게임보이 = 휘도, RGB·CGA = 색
vec3 toVal(vec3 c) { return gPal < 2 ? vec3(luma(c)) : c; }

vec3 cgaNearest(vec3 v) {
  vec3 P0 = vec3(0.0), P1 = vec3(0.33, 1.0, 1.0), P2 = vec3(1.0, 0.33, 1.0), P3 = vec3(1.0);
  vec3 best = P0;
  float bd = dot(v - P0, v - P0);
  float d = dot(v - P1, v - P1); if (d < bd) { bd = d; best = P1; }
  d = dot(v - P2, v - P2); if (d < bd) { bd = d; best = P2; }
  d = dot(v - P3, v - P3); if (d < bd) { best = P3; }
  return best;
}

vec3 quantV(vec3 v) {
  if (gPal == 3) return cgaNearest(clamp(v, 0.0, 1.0));
  float n = gLv - 1.0;
  return clamp(floor(v * n + 0.5) / n, 0.0, 1.0);
}

vec3 cellVal(vec2 cell) {
  vec2 uv = clamp((cell + 0.5) * gCell / u_res, 0.0, 1.0);
  return toVal(toneRGB(texture(u_tex, uv).rgb, u_contrast, gBright));
}

// 이웃 셀이 받은 오차(1단계)까지 반영한 양자화 오차
vec3 errOf(vec2 cell, float jit) {
  vec3 v = cellVal(cell);
  vec3 e = vec3(0.0);
  vec3 n;
  n = cellVal(cell + vec2(-1.0, 0.0)); e += (n - quantV(n + jit)) * (7.0 / 16.0);
  n = cellVal(cell + vec2(-1.0, 1.0)); e += (n - quantV(n + jit)) * (1.0 / 16.0);
  n = cellVal(cell + vec2(0.0, 1.0));  e += (n - quantV(n + jit)) * (5.0 / 16.0);
  n = cellVal(cell + vec2(1.0, 1.0));  e += (n - quantV(n + jit)) * (3.0 / 16.0);
  vec3 w = v + e;
  return w - quantV(w);
}

vec3 palColor(vec3 q) {
  if (gPal == 0) return mix(u_ink, u_paper, q.x);
  if (gPal == 1) {
    float t = q.x * 3.0;
    vec3 c0 = vec3(0.059, 0.22, 0.059), c1 = vec3(0.19, 0.384, 0.19), c2 = vec3(0.545, 0.675, 0.059), c3 = vec3(0.608, 0.737, 0.059);
    return t < 0.5 ? c0 : (t < 1.5 ? c1 : (t < 2.5 ? c2 : c3));
  }
  return q;
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  gPal = int(u_palette + 0.5);
  gLv = gPal == 0 ? 2.0 : (gPal == 1 ? 4.0 : max(floor(u_levels + 0.5), 2.0));
  gCell = max(u_pixel * u_px, 1.0);
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  gBright = u_bright + pulse * 0.25;
  int pat = int(u_pattern + 0.5);

  vec2 cell = floor(v_uv * u_res / gCell);
  // 애니메이트: 임계 패턴을 시간에 따라 이동(지글거리는 순서 디더)
  vec2 pc = vec2(cell.x, -cell.y) + floor(u_anim * u_time * 24.0) * vec2(5.0, 3.0) * step(0.001, u_anim);
  float stepSz = gPal == 3 ? 0.5 : 1.0 / (gLv - 1.0);
  vec3 v = cellVal(cell);
  vec3 q;
  if (pat < 4) {
    float t = pat == 0 ? bayer2(pc) : (pat == 1 ? bayer4(pc) : (pat == 2 ? bayer8(pc) : ign(pc)));
    t = (t + (pat == 0 ? 0.125 : (pat == 1 ? 0.03125 : (pat == 2 ? 0.0078125 : 0.0)))) - 0.5;
    q = quantV(v + t * u_spread * stepSz);
  } else {
    float jit = (ign(pc + 7.0) - 0.5) * 0.35 * stepSz * u_spread;
    vec3 e = vec3(0.0);
    e += errOf(cell + vec2(-1.0, 0.0), jit) * (7.0 / 16.0);
    e += errOf(cell + vec2(-1.0, 1.0), jit) * (1.0 / 16.0);
    e += errOf(cell + vec2(0.0, 1.0), jit) * (5.0 / 16.0);
    e += errOf(cell + vec2(1.0, 1.0), jit) * (3.0 / 16.0);
    q = quantV(v + e * u_spread + jit);
  }
  vec3 c = palColor(q);
  o = vec4(mix(base, c, u_mix), 1.0);
}`;

export const dither: FxModule = {
  def: {
    kind: 'dither',
    label: 'Bayer / Floyd Dither',
    blurb: 'Bayer·블루노이즈 순서 디더와 오차 확산(GPU 근사) 팔레트',
    cat: 'print',
    params: [
      sel('pattern', 'Pattern', ['Bayer 2x2', 'Bayer 4x4', 'Bayer 8x8', 'Blue Noise (IGN)', 'Floyd–Steinberg (근사)'], 2),
      sel('palette', 'Palette', ['Mono 2-Color', 'Game Boy 4-Color', 'Source RGB Quantize', 'CGA-like']),
      f('pixel', 'Pixel Size', 1, 12, 3, 0.5, 'px'),
      f('levels', 'RGB Levels', 2, 16, 4, 1),
      f('contrast', 'Contrast', 0.5, 2.5, 1.2),
      f('bright', 'Brightness', -0.5, 0.5, 0),
      f('spread', 'Dither Spread', 0, 1.5, 1),
      f('anim', 'Animate', 0, 1, 0),
      f('pulse', 'Audio Pulse', 0, 1, 0.25),
    ],
    colors: [col('ink', 'Ink', '#14122b'), col('paper', 'Paper', '#f2ecd8')],
  },
  source: { main: MAIN },
};
