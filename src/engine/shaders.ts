// 모든 GLSL 소스. 좌표 규칙: v_uv 는 좌하단 원점(y-up), "img" 좌표는 좌상단 원점(y-down).
import type { ShaderKind } from '../state/types';

export const VS_FULL = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
`;

export const FS_COPY = `${HEAD}
uniform sampler2D u_tex;
void main() { o = texture(u_tex, v_uv); }`;

export const FS_PREP = `${HEAD}
uniform sampler2D u_tex;
uniform vec3 u_bg;
void main() {
  vec4 s = texture(u_tex, v_uv);
  o = vec4(mix(u_bg, s.rgb, s.a), 1.0);
}`;

export const FS_PRESENT = `${HEAD}
uniform sampler2D u_tex;
uniform sampler2D u_orig;
uniform float u_split;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  if (u_split >= 0.0 && v_uv.x < u_split) c = texture(u_orig, v_uv).rgb;
  o = vec4(c, 1.0);
}`;

export const FS_BLUR = `${HEAD}
uniform sampler2D u_tex;
uniform vec2 u_step;
void main() {
  vec4 s = texture(u_tex, v_uv) * 0.227027;
  s += (texture(u_tex, v_uv + u_step * 1.3846) + texture(u_tex, v_uv - u_step * 1.3846)) * 0.316216;
  s += (texture(u_tex, v_uv + u_step * 3.2308) + texture(u_tex, v_uv - u_step * 3.2308)) * 0.070270;
  o = s;
}`;

// 2D 오버레이(타이포/HUD, premultiplied) 합성 + 글로우 가산
export const FS_OVERLAY = `${HEAD}
uniform sampler2D u_tex;
uniform sampler2D u_ov;
uniform sampler2D u_glowTex;
uniform float u_glow;
void main() {
  vec3 b = texture(u_tex, v_uv).rgb;
  vec4 ov = texture(u_ov, v_uv);
  vec3 g = texture(u_glowTex, v_uv).rgb;
  o = vec4(b * (1.0 - ov.a) + ov.rgb + g * u_glow, 1.0);
}`;

// ── Grid Stretch: 셀 인스턴싱 ─────────────────────────────────────────
export const VS_CELLS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 a_rect;   // x0,y0,x1,y1 (img, y-down)
layout(location = 1) in vec4 a_data;   // dir(0 고정,1 H,2 V), anchor, ox, oy
layout(location = 2) in vec2 a_extra;  // phase, cycles
out vec2 v_local;
flat out vec4 v_rect;
flat out vec4 v_data;
flat out vec2 v_extra;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  v_local = c;
  v_rect = a_rect;
  v_data = a_data;
  v_extra = a_extra;
  vec2 p = mix(a_rect.xy, a_rect.zw, c);
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;

export const FS_CELLS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_local;
flat in vec4 v_rect;
flat in vec4 v_data;
flat in vec2 v_extra;
uniform sampler2D u_tex;
uniform float u_strength;
uniform float u_motion;
uniform float u_loop;
out vec4 o;
void main() {
  float dir = v_data.x;
  float s = clamp(u_strength, 0.0, 1.0);
  // 스트립 앵커가 루프 위상에 따라 미끄러진다 → 끊김 없는 키네틱 루프
  float a = v_data.y + u_motion * 0.42 * sin(6.28318530718 * (u_loop * v_extra.y + v_extra.x));
  a = clamp(a, 0.02, 0.98);
  vec2 l = v_local;
  if (dir > 0.5 && dir < 1.5) l.x = mix(l.x, a, s);
  else if (dir > 1.5) l.y = mix(l.y, a, s);
  vec2 size = v_rect.zw - v_rect.xy;
  vec2 img = v_rect.xy + v_data.zw * size + l * size;
  img = abs(mod(img + 1.0, 2.0) - 1.0);
  o = vec4(texture(u_tex, vec2(img.x, 1.0 - img.y)).rgb, 1.0);
}`;

// ── 시그니처 셰이더 공통 헤더 ─────────────────────────────────────────
const FX = `${HEAD}
uniform sampler2D u_tex;
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform sampler2D u_blur;
uniform sampler2D u_prev;
uniform sampler2D u_pen;
uniform vec2 u_res;
uniform float u_px;
uniform float u_time;
uniform float u_loop;
uniform float u_bass;
uniform float u_treble;
uniform float u_react;
uniform float u_mix;
uniform float u_hasAlpha;
const float TAU = 6.28318530718;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
vec2 loopVec(float k) { return vec2(cos(TAU * u_loop * k), sin(TAU * u_loop * k)); }
`;

// Rim Light ──────────────────────────────────────────────────────────
const RIM_PRE = `${FX}
uniform float u_source;
uniform float u_edge;
uniform float u_angle;
uniform float u_dir;
float val(vec2 uv) {
  return (u_source > 0.5 && u_source < 1.5) ? texture(u_src, uv).a : luma(texture(u_tex, uv).rgb);
}
void main() {
  vec2 t = 1.5 * u_px / u_res;
  float tl = val(v_uv + t * vec2(-1.0, 1.0)), tc = val(v_uv + t * vec2(0.0, 1.0)), tr = val(v_uv + t * vec2(1.0, 1.0));
  float ml = val(v_uv + t * vec2(-1.0, 0.0)), mr = val(v_uv + t * vec2(1.0, 0.0));
  float bl = val(v_uv + t * vec2(-1.0, -1.0)), bc = val(v_uv + t * vec2(0.0, -1.0)), br = val(v_uv + t * vec2(1.0, -1.0));
  vec2 g = vec2((tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl), (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br)) * 0.25;
  float mag = length(g);
  float lo = mix(0.35, 0.015, u_edge);
  float e = smoothstep(lo, lo + mix(0.4, 0.06, u_edge), mag);
  vec2 L = vec2(cos(radians(u_angle)), sin(radians(u_angle)));
  float nd = dot(-g / (mag + 1e-5), L);
  float w = mix(1.0, smoothstep(-0.15, 0.6, nd), u_dir);
  float pen = texture(u_pen, v_uv).r;
  float m = u_source > 1.5 ? 0.0 : e * w;
  o = vec4(max(m, pen), pen, 0.0, 1.0);
}`;

const RIM_MAIN = `${FX}
uniform float u_intensity;
uniform float u_glow;
uniform float u_dim;
uniform float u_angle;
uniform float u_spread;
uniform vec3 u_color;
uniform vec3 u_color2;
// 소프트 니(knee): knee 까지는 그대로, 그 위는 hi 에 점근한다(연속·단조 — 하드 클립 경계가 생기지 않는다)
float softCap(float x, float knee, float hi) {
  if (x <= knee) return x;
  float room = hi - knee;
  return knee + room * (1.0 - exp(-(x - knee) / room));
}
vec3 capPeak(vec3 c, float knee, float hi) {
  float amp = max(max(c.r, c.g), c.b);
  return amp <= knee ? c : c * (softCap(amp, knee, hi) / amp);
}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float rim = texture(u_mask, v_uv).r;
  float gl = texture(u_blur, v_uv).r;
  vec2 L = vec2(cos(radians(u_angle)), sin(radians(u_angle)));
  float streak = 0.0;
  for (int i = 1; i <= 6; i++) {
    float f = float(i) / 6.0;
    streak += texture(u_blur, v_uv + L * f * u_spread * 0.09).r * (1.0 - f * 0.85);
  }
  streak /= 3.0;
  float pulse = 1.0 + u_react * 1.6;
  vec3 col = base * (1.0 - u_dim);
  vec3 add = u_color * rim * u_intensity;
  add += mix(u_color2, u_color, clamp(gl * 1.4, 0.0, 1.0)) * (gl * 1.7 + streak) * u_glow;
  // 고디테일 소스에서는 림·글로우가 전 면적에 쌓여 화면이 흰색으로 타 버린다.
  // 1) 오디오 반응 전 기본 에너지를 최대 채널 기준으로 소프트 압축(색상 비율 유지)하고,
  // 2) 반응(pulse)은 압축 뒤에 곱해 강한 구간에서도 박동이 눌려 사라지지 않게 한 뒤,
  // 3) 더 높은 천장으로 한 번 더 소프트 압축해 피크만 다듬는다.
  add = capPeak(add, 0.9, 1.4) * pulse;
  add = capPeak(add, 1.4, 2.0);
  col += add;
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

// Shadow + Reflection ────────────────────────────────────────────────
const MATTE = `
uniform float u_matte;
uniform float u_key;
uniform float u_ksoft;
uniform float u_autoKey;
uniform float u_autoDark;
float matteAt(vec2 uv) {
  // Auto: 알파가 있으면 알파, 없으면 테두리/중앙 휘도로 추정한 키 레벨과 극성(밝은/어두운 피사체)
  bool isAuto = u_matte < 0.5;
  bool useAlpha = isAuto ? (u_hasAlpha > 0.5) : (u_matte < 1.5);
  if (useAlpha) return texture(u_src, uv).a;
  float l = luma(texture(u_tex, uv).rgb);
  float key = isAuto ? u_autoKey : u_key;
  float m = smoothstep(key - u_ksoft, key + u_ksoft, l);
  bool dark = isAuto ? (u_autoDark > 0.5) : (u_matte > 2.5);
  return dark ? 1.0 - m : m;
}
`;

const SHADOW_PRE = `${FX}${MATTE}
void main() { o = vec4(vec3(matteAt(v_uv)), 1.0); }`;

const SHADOW_MAIN = `${FX}${MATTE}
uniform float u_angle;
uniform float u_dist;
uniform float u_opacity;
uniform float u_floor;
uniform float u_reflect;
uniform float u_fade;
uniform float u_ripple;
uniform vec3 u_shadowCol;
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float m = matteAt(v_uv);
  vec2 img = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 col = base;
  if (img.y > u_floor) {
    float d = (img.y - u_floor) / max(1e-3, 1.0 - u_floor);
    float rip = sin(img.y * 220.0 + TAU * u_loop * 2.0) * u_ripple * 0.012 * (0.3 + d);
    vec2 rimg = vec2(img.x + rip, 2.0 * u_floor - img.y);
    if (rimg.y > 0.0) {
      vec2 ruv = vec2(rimg.x, 1.0 - rimg.y);
      float rm = matteAt(ruv);
      vec3 rc = texture(u_tex, ruv).rgb;
      float a = u_reflect * rm * pow(1.0 - d, 1.0 + u_fade * 4.0) * (1.0 - m);
      col = mix(col, rc, clamp(a, 0.0, 1.0));
    }
  }
  vec2 L = vec2(cos(radians(u_angle)), sin(radians(u_angle)));
  float sm = texture(u_blur, v_uv - L * u_dist * 0.22).r;
  float sh = sm * (1.0 - m) * u_opacity * (1.0 + u_react * 0.4);
  col = mix(col, u_shadowCol, clamp(sh, 0.0, 1.0));
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

// Color Threshold ────────────────────────────────────────────────────
const THRESHOLD = `${FX}
uniform float u_tones;
uniform float u_t1;
uniform float u_t2;
uniform float u_soft;
uniform float u_ink;
uniform float u_grain;
uniform vec3 u_colA;
uniform vec3 u_colB;
uniform vec3 u_colC;
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float l = luma(base);
  l += (hash12(v_uv * u_res + floor(u_time * 24.0) * 7.31) - 0.5) * u_grain * 0.22;
  l += u_react * 0.14;
  float s = max(u_soft * 0.25, 0.003);
  vec3 col;
  if (u_tones < 0.5) {
    col = mix(u_colA, u_colC, smoothstep(u_t1 - s, u_t1 + s, l));
  } else {
    float a = smoothstep(u_t1 - s, u_t1 + s, l);
    float b = smoothstep(u_t2 - s, u_t2 + s, l);
    col = mix(mix(u_colA, u_colB, a), u_colC, b);
  }
  if (u_ink > 0.001) {
    vec2 t = 1.2 * u_px / u_res;
    float gx = luma(texture(u_tex, v_uv + vec2(t.x, 0.0)).rgb) - luma(texture(u_tex, v_uv - vec2(t.x, 0.0)).rgb);
    float gy = luma(texture(u_tex, v_uv + vec2(0.0, t.y)).rgb) - luma(texture(u_tex, v_uv - vec2(0.0, t.y)).rgb);
    float e = smoothstep(0.06, 0.25, length(vec2(gx, gy)));
    col = mix(col, u_colA * 0.25, e * u_ink);
  }
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

// Dual Bitmap ────────────────────────────────────────────────────────
const DUALBIT = `${FX}
uniform float u_split;
uniform float u_patA;
uniform float u_patB;
uniform float u_scaleA;
uniform float u_scaleB;
uniform float u_contrast;
uniform vec3 u_hiInk;
uniform vec3 u_hiPaper;
uniform vec3 u_loInk;
uniform vec3 u_loPaper;
float bayer4(vec2 p) {
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  int x = int(mod(p.x, 4.0));
  int y = int(mod(p.y, 4.0));
  return (m[y * 4 + x] + 0.5) / 16.0;
}
float patTh(float kind, vec2 px, float scale) {
  float s = max(1.0, scale * u_px * 2.0);
  vec2 p = px / s;
  if (kind < 0.5) return bayer4(floor(p));
  if (kind < 1.5) { vec2 c = fract(p / 3.0) - 0.5; float d = length(c) / 0.7071; return clamp(d * d, 0.0, 1.0); }
  if (kind < 2.5) return abs(fract((p.x + p.y) / 3.0) - 0.5) * 2.0;
  if (kind < 3.5) { vec2 c = abs(fract(p / 4.0) - 0.5) * 2.0; return min(c.x, c.y); }
  return hash12(floor(p));
}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float l = clamp((luma(base) - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  float sp = clamp(u_split - u_react * 0.12, 0.03, 0.97);
  vec2 px = v_uv * u_res;
  vec3 col;
  if (l > sp) {
    float v = 1.0 - (l - sp) / (1.0 - sp);
    col = mix(u_hiPaper, u_hiInk, step(patTh(u_patA, px, u_scaleA), v * 0.92));
  } else {
    float v = 1.0 - l / sp;
    col = mix(u_loPaper, u_loInk, 1.0 - step(patTh(u_patB, px, u_scaleB), v * 0.92));
  }
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

// Liquid Chrome ──────────────────────────────────────────────────────
const CHROME = `${FX}
uniform float u_relief;
uniform float u_smooth;
uniform float u_flow;
uniform float u_speed;
uniform float u_fresnel;
uniform float u_tintMix;
uniform float u_contrast;
uniform vec3 u_tint;
float H(vec2 uv) { return luma(texture(u_tex, uv).rgb); }
float Hs(vec2 uv, vec2 t) {
  return (H(uv) * 2.0 + H(uv + vec2(t.x, 0.0)) + H(uv - vec2(t.x, 0.0)) + H(uv + vec2(0.0, t.y)) + H(uv - vec2(0.0, t.y))) / 6.0;
}
vec3 env(vec3 r) {
  float y = clamp(r.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 ground = mix(vec3(0.015, 0.015, 0.02), vec3(0.42, 0.36, 0.33), smoothstep(0.05, 0.47, y));
  vec3 sky = mix(vec3(0.95, 0.97, 1.0), vec3(0.07, 0.11, 0.24), smoothstep(0.5, 0.95, y));
  vec3 c = mix(ground, sky, smoothstep(0.47, 0.51, y));
  c += pow(max(0.0, 1.0 - abs(y - 0.5) * 18.0), 2.0) * 0.35;
  float st = sin(r.x * 7.0 + y * 11.0) * 0.5 + 0.5;
  c += pow(st, 12.0) * 0.22;
  return c;
}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 lv = loopVec(1.0) * u_speed * 0.8;
  vec2 q = v_uv * vec2(u_res.x / u_res.y, 1.0) * 3.0;
  vec2 warp = vec2(fbm(q + lv), fbm(q + 7.3 - lv.yx)) - 0.5;
  vec2 uv = v_uv + warp * u_flow * 0.06 * (1.0 + u_react);
  vec2 t = (1.0 + u_smooth * 10.0) * u_px / u_res;
  float hx = Hs(uv + vec2(t.x, 0.0), t) - Hs(uv - vec2(t.x, 0.0), t);
  float hy = Hs(uv + vec2(0.0, t.y), t) - Hs(uv - vec2(0.0, t.y), t);
  vec3 n = normalize(vec3(-hx * u_relief * 12.0, -hy * u_relief * 12.0, 1.0));
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float a = TAU * u_loop;
  float tone = Hs(uv, t * 2.0);
  vec3 e = env(vec3(r.x + 0.15 * sin(a), r.y + 0.1 * cos(a) + (tone - 0.5) * 0.85 - 0.12, r.z));
  float fr = pow(1.0 - max(n.z, 0.0), 2.0) * u_fresnel;
  vec3 col = e + fr;
  col = mix(col, col * u_tint * 1.6, u_tintMix);
  col = clamp((col - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

// Thermal Heat Trace (히스토리 버퍼 alpha 에 잔열 저장) ───────────────
const THERMAL = `${FX}
uniform float u_gain;
uniform float u_bias;
uniform float u_trail;
uniform float u_contour;
uniform float u_noise;
vec3 iron(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.0, 0.0, 0.03), c1 = vec3(0.18, 0.0, 0.45), c2 = vec3(0.72, 0.05, 0.42);
  vec3 c3 = vec3(0.98, 0.42, 0.05), c4 = vec3(1.0, 0.86, 0.2), c5 = vec3(1.0);
  if (t < 0.2) return mix(c0, c1, t / 0.2);
  if (t < 0.4) return mix(c1, c2, (t - 0.2) / 0.2);
  if (t < 0.6) return mix(c2, c3, (t - 0.4) / 0.2);
  if (t < 0.82) return mix(c3, c4, (t - 0.6) / 0.22);
  return mix(c4, c5, (t - 0.82) / 0.18);
}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float h = luma(base) * u_gain + u_bias;
  h += (vnoise(v_uv * u_res / (3.0 * u_px) + loopVec(3.0) * 20.0) - 0.5) * u_noise * 0.25;
  h *= 1.0 + u_react * 0.35;
  float prev = texture(u_prev, v_uv - vec2(0.0, 0.0012)).a;
  float heat = clamp(max(h, prev * u_trail), 0.0, 1.0);
  vec3 col = iron(heat);
  if (u_contour > 0.001) {
    float c = abs(fract(heat * 10.0) - 0.5);
    col = mix(col, vec3(0.0), smoothstep(0.07, 0.0, c) * u_contour * 0.8);
  }
  o = vec4(mix(base, col, u_mix), heat);
}`;

// Acid Negative ──────────────────────────────────────────────────────
const ACID = `${FX}
uniform float u_invert;
uniform float u_acid;
uniform float u_freq;
uniform float u_hue;
uniform float u_cycle;
uniform float u_shift;
uniform float u_flow;
uniform float u_sat;
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 q = v_uv * vec2(u_res.x / u_res.y, 1.0) * 2.5;
  vec2 lv = loopVec(1.0) * 0.6;
  vec2 w = (vec2(fbm(q + lv), fbm(q + 3.1 - lv.yx)) - 0.5) * u_flow * 0.05;
  float sh = u_shift * 0.01 * (1.0 + u_react * 2.0);
  vec3 c = vec3(texture(u_tex, v_uv + w + vec2(sh, 0.0)).r,
                texture(u_tex, v_uv + w).g,
                texture(u_tex, v_uv + w - vec2(sh, 0.0)).b);
  c = mix(c, 1.0 - c, u_invert);
  vec3 pal = 0.5 + 0.5 * cos(TAU * (c * u_freq + vec3(0.0, 0.33, 0.67) + u_hue + u_loop * floor(u_cycle + 0.5)));
  c = mix(c, pal, u_acid);
  float l = luma(c);
  c = clamp(mix(vec3(l), c, u_sat), 0.0, 1.0);
  o = vec4(mix(base, c, u_mix), 1.0);
}`;

// Night Vision & CRT 98 ──────────────────────────────────────────────
const CRT = `${FX}
uniform float u_mode;
uniform float u_scan;
uniform float u_lines;
uniform float u_aberr;
uniform float u_grain;
uniform float u_curve;
uniform float u_vig;
uniform float u_grille;
uniform float u_flicker;
uniform float u_glow;
uniform float u_gain;
uniform vec3 u_phosphor;
vec2 barrel(vec2 uv, float k) {
  vec2 c = uv * 2.0 - 1.0;
  float r2 = dot(c, c);
  c *= (1.0 + k * 0.18 * r2) / (1.0 + k * 0.18);
  return c * 0.5 + 0.5;
}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 uv = barrel(v_uv, u_curve);
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec2 dir = uv - 0.5;
  float ab = u_aberr * 0.006 * (1.0 + u_react * 2.0);
  vec3 c = vec3(texture(u_tex, uv + dir * ab).r, texture(u_tex, uv).g, texture(u_tex, uv - dir * ab).b);
  if (u_glow > 0.001) {
    vec3 g = vec3(0.0);
    vec2 t = 5.0 * u_px / u_res;
    for (int i = 0; i < 8; i++) {
      float an = float(i) * 0.7853981634;
      g += max(texture(u_tex, uv + vec2(cos(an), sin(an)) * t).rgb - 0.55, 0.0);
    }
    c += g / 8.0 * u_glow * 2.2;
  }
  if (u_mode > 0.5) {
    float l = luma(c) * u_gain;
    l = l / (1.0 + l) * 1.7;
    c = u_phosphor * l + vec3(l * l * 0.22);
  }
  float sl = sin(uv.y * u_lines * 3.14159265) * 0.5 + 0.5;
  c *= 1.0 - u_scan * (1.0 - sl * sl) * 0.75;
  float cell = max(1.0, floor(u_px + 0.5));
  float mx = mod(floor(v_uv.x * u_res.x / cell), 3.0);
  vec3 mk = vec3(mx < 0.5 ? 1.0 : 0.62, (mx > 0.5 && mx < 1.5) ? 1.0 : 0.62, mx > 1.5 ? 1.0 : 0.62);
  c *= mix(vec3(1.0), mk * 1.28, u_grille);
  float n = hash12(v_uv * u_res + fract(u_time * 7.13) * vec2(91.7, 47.3));
  c += (n - 0.5) * u_grain * 0.35;
  float bar = smoothstep(0.0, 0.14, abs(fract(uv.y + u_loop * 2.0) - 0.5));
  c *= mix(1.0, 0.82 + 0.18 * bar, u_flicker);
  c *= 1.0 - u_flicker * 0.05 * (0.5 + 0.5 * sin(u_time * 53.0));
  float v = smoothstep(1.3, 0.35, length(dir) * 1.7);
  c *= mix(1.0, v, u_vig);
  c *= inside;
  o = vec4(mix(base, clamp(c, 0.0, 1.0), u_mix), 1.0);
}`;

export interface FxSource {
  main: string;
  pre?: string;
  /** 프리패스 블러 반경을 결정하는 파라미터 key */
  blurKey?: string;
  /** 이전 프레임 피드백 사용 */
  history?: boolean;
}

export const FX_SOURCES: Record<ShaderKind, FxSource> = {
  rim: { main: RIM_MAIN, pre: RIM_PRE, blurKey: 'width' },
  shadow: { main: SHADOW_MAIN, pre: SHADOW_PRE, blurKey: 'soft' },
  threshold: { main: THRESHOLD },
  dualbit: { main: DUALBIT },
  chrome: { main: CHROME },
  thermal: { main: THERMAL, history: true },
  acid: { main: ACID },
  crt: { main: CRT },
};
