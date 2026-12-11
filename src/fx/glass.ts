// Glass / Refraction — 플루트(골) 유리·블록 타일·액체 높이장·렌즈 버블 굴절 + 분산·프로스트·스페큘러.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

const MAIN = `${FX}
${LIB_A}
uniform float u_mode;
uniform float u_strength;
uniform float u_scale;
uniform float u_angle;
uniform float u_radius;
uniform float u_frost;
uniform float u_disp;
uniform float u_spec;
uniform float u_flow;
uniform float u_follow;
uniform float u_pulse;
uniform vec3 u_tint;

float liquidH(vec2 q) { return fbm(q); }

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  int mode = int(u_mode + 0.5);
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float str = u_strength * (1.0 + pulse * 1.2);
  float S = max(u_scale * u_px, 2.0);
  vec2 fc = v_uv * u_res;
  mat2 R = rot2(radians(u_angle));
  mat2 Ri = rot2(-radians(u_angle));
  vec2 off = vec2(0.0);    // 굴절 변위(px)
  vec2 slope = vec2(0.0);  // 표면 기울기(스페큘러용)
  float m = 1.0;           // 유리 영역 마스크

  if (mode == 0) {
    // Ribbed: 원통형 골마다 반전·압축되는 렌즈
    vec2 q = R * fc;
    q.x += u_time * u_flow * S * 0.6;
    float lc = fract(q.x / S) - 0.5;
    off = Ri * vec2(-lc * S * str * 0.85, 0.0);
    float z = sqrt(max(1.0 - 4.0 * lc * lc, 0.0));
    slope = Ri * vec2(lc * 2.0 / max(z, 0.2), 0.0);
  } else if (mode == 1) {
    // Block Tiles: 타일마다 볼록 렌즈 + 베벨 가장자리
    vec2 q = R * fc / S + vec2(u_time * u_flow * 0.3, 0.0);
    vec2 lc = fract(q) - 0.5;
    off = Ri * (-lc * S * str * 0.8);
    vec2 bev = sign(lc) * smoothstep(0.36, 0.5, abs(lc)) * 2.5;
    slope = Ri * (lc * 1.4 + bev);
  } else if (mode == 2) {
    // Liquid: 흐르는 fbm 높이장의 기울기만큼 굴절
    vec2 q = (R * fc) / vec2(S * 2.2, S * 3.0) + vec2(u_time * u_flow * 0.25, -u_time * u_flow * 0.18);
    float e = 0.08;
    vec2 g = vec2(liquidH(q + vec2(e, 0.0)) - liquidH(q - vec2(e, 0.0)),
                  liquidH(q + vec2(0.0, e)) - liquidH(q - vec2(0.0, e))) / (2.0 * e);
    g = Ri * g;
    off = -g * S * str * 0.9;
    slope = g * 1.6;
  } else {
    // Lens Bubble: 트래킹 중심(follow) 위 확대 렌즈
    vec2 c = mix(vec2(0.5), vec2(u_trackXY.x, 1.0 - u_trackXY.y), u_follow) * u_res;
    float Rpx = max(u_radius * u_res.y * 0.5 * (1.0 + pulse * 0.25 + sin(u_time * 2.0) * 0.02 * u_flow), 4.0);
    vec2 dp = fc - c;
    float r = length(dp) / Rpx;
    float z = sqrt(max(1.0 - r * r, 0.0));
    m = smoothstep(1.0, 1.0 - 2.0 / Rpx, r);
    off = -dp * str * 0.45 * z;
    slope = dp / Rpx / max(z, 0.18) * 0.6;
  }

  // 분산 + 프로스트(나선 다중 탭)
  vec2 oR = off * (1.0 + u_disp * 0.3), oG = off, oB = off * (1.0 - u_disp * 0.3);
  vec3 c;
  if (u_frost < 0.001) {
    c = vec3(texture(u_tex, (fc + oR) / u_res).r, texture(u_tex, (fc + oG) / u_res).g, texture(u_tex, (fc + oB) / u_res).b);
  } else {
    float fr = u_frost * (S * 0.3 + 10.0 * u_px);
    float a0 = hash12(fc) * TAU;
    c = vec3(0.0);
    for (int k = 0; k < 8; k++) {
      float fk = float(k);
      float rr = sqrt((fk + 0.5) / 8.0) * fr;
      vec2 j = vec2(cos(a0 + fk * 2.39996), sin(a0 + fk * 2.39996)) * rr;
      c += vec3(texture(u_tex, (fc + oR + j) / u_res).r, texture(u_tex, (fc + oG + j) / u_res).g, texture(u_tex, (fc + oB + j) / u_res).b);
    }
    c *= 0.125;
    c = mix(c, vec3(luma(c)), u_frost * 0.15) + u_frost * 0.04;
  }

  // 조명: 가장자리 음영 + 하이라이트
  vec3 n = normalize(vec3(-slope * 0.6, 1.0));
  vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float sp = pow(max(dot(n, H), 0.0), 48.0) * u_spec * 1.6 + pow(1.0 - n.z, 3.0) * u_spec * 0.5;
  float shade = 1.0 - (1.0 - n.z) * 0.45;
  c = c * u_tint * shade + vec3(sp) * (1.0 + pulse);
  c = mix(base, clamp(c, 0.0, 1.0), m);
  o = vec4(mix(base, c, u_mix), 1.0);
}`;

export const glass: FxModule = {
  def: {
    kind: 'glass',
    label: 'Glass / Refraction',
    blurb: '골유리·유리블록·액체·렌즈 버블 굴절과 분산',
    cat: 'distort',
    params: [
      sel('mode', 'Glass', ['Ribbed', 'Block Tiles', 'Liquid', 'Lens Bubble']),
      f('strength', 'Refraction', 0, 2, 0.8),
      f('scale', 'Scale', 4, 200, 42, 1, 'px'),
      f('angle', 'Angle', 0, 180, 0, 1, '°'),
      f('radius', 'Bubble Size', 0.05, 0.9, 0.38),
      f('frost', 'Frost', 0, 1, 0.12),
      f('disp', 'Dispersion', 0, 1, 0.4),
      f('spec', 'Specular', 0, 1, 0.45),
      f('flow', 'Flow', 0, 1, 0.2),
      f('follow', 'Follow Track', 0, 1, 0),
      f('pulse', 'Audio Pulse', 0, 1, 0.3),
    ],
    colors: [col('tint', 'Tint', '#eef6ff')],
  },
  source: { main: MAIN },
};
