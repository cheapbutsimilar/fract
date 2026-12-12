// Halftone / Dot Matrix — 회전 스크린 망점(모노·CMYK)과 LED 도트 매트릭스.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

const MAIN = `${FX}
${LIB_A}
uniform float u_mode;
uniform float u_shape;
uniform float u_cell;
uniform float u_angle;
uniform float u_gain;
uniform float u_soft;
uniform float u_contrast;
uniform float u_pulse;
uniform vec3 u_ink;
uniform vec3 u_paper;

float gShape;
float gCellPx;
float gGain;
float gAA;

// 셀 내부 좌표 p(-0.5..0.5) 에서 농도 d 의 망점 커버리지
float dotCov(vec2 p, float d) {
  d = clamp(d + gGain * d * (1.0 - d) * 2.0, 0.0, 1.0);
  if (d <= 0.001) return 0.0;
  int s = int(gShape + 0.5);
  float dist, r;
  vec2 q = abs(p);
  // 면적 = 농도가 되도록 반경을 역산 (진한 톤에선 망점이 이어져 셀을 꽉 채운다)
  if (s == 0) {
    dist = length(p);
    r = d < 0.785 ? sqrt(d / 3.14159265) : mix(0.5, 0.7072, (d - 0.785) / 0.215);
  } else if (s == 1) { dist = max(q.x, q.y); r = sqrt(d) * 0.5; }
  else if (s == 2) { dist = q.x + q.y; r = d < 0.5 ? sqrt(d * 0.5) : 1.0 - sqrt((1.0 - d) * 0.5); }
  else if (s == 3) { dist = q.y; r = d * 0.5; }
  else if (s == 4) {
    // Cross(+): 가로팔·세로팔 두 사각형의 합집합 — 농도가 오르면 팔이 길고 두꺼워져 셀을 채운다
    float ext = 0.5 * sqrt(clamp(d, 0.0, 1.0));
    float arm = 0.5 * pow(clamp(d, 0.0, 1.0), 1.12);
    vec2 d1 = q - vec2(ext, arm);
    vec2 d2 = q - vec2(arm, ext);
    float sd = min(length(max(d1, 0.0)) + min(max(d1.x, d1.y), 0.0),
                   length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0));
    return 1.0 - smoothstep(-gAA, gAA, sd);
  } else {
    // Diagonal(/): 45° 대각 해칭 — 셀 안에 주기 0.5 의 대각선, 농도가 선 두께가 된다
    float t = dot(p, vec2(0.70710678, 0.70710678));
    float dd = abs(fract(t * 2.0 + 0.5) - 0.5) * 0.5;
    float w2 = 0.25 * clamp(d, 0.0, 1.0);
    return 1.0 - smoothstep(w2 - gAA, w2 + gAA, dd);
  }
  r += gAA * smoothstep(0.85, 1.0, d) * 1.5;
  return smoothstep(r + gAA, r - gAA, dist);
}

// 채널 ch(0..3 = C,M,Y,K / 4 = 모노 농도)의 잉크 농도
float inkOf(vec3 c, int ch) {
  if (ch == 4) return 1.0 - luma(c);
  float k = 1.0 - max(max(c.r, c.g), c.b);
  if (ch == 3) return k;
  float ik = 1.0 / max(1.0 - k, 1e-3);
  if (ch == 0) return (1.0 - c.r - k) * ik;
  if (ch == 1) return (1.0 - c.g - k) * ik;
  return (1.0 - c.b - k) * ik;
}

vec3 tapColor(vec2 uv) {
  return toneRGB(texture(u_tex, clamp(uv, 0.0, 1.0)).rgb, u_contrast, 0.0);
}

// 각도 ang 의 스크린으로 채널 ch 커버리지 — 자기 셀 + 가까운 3이웃(큰 망점이 셀을 넘어도 이어지게)
float screenCov(vec2 fc, float ang, int ch) {
  mat2 R = rot2(ang);
  mat2 Ri = rot2(-ang);
  vec2 g = (R * fc) / gCellPx;
  vec2 id = floor(g);
  vec2 p = fract(g) - 0.5;
  vec2 sg = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  float cov = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o2 = vec2(float(i & 1), float(i >> 1)) * sg;
    vec2 cid = id + o2;
    vec2 cuv = (Ri * ((cid + 0.5) * gCellPx)) / u_res;
    float d = inkOf(tapColor(cuv), ch);
    cov = max(cov, dotCov(p - o2, d));
  }
  return cov;
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  int mode = int(u_mode + 0.5);
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  gShape = u_shape;
  gCellPx = max(u_cell * u_px, 2.0);
  gGain = u_gain + pulse * 0.6;
  gAA = (0.7 + u_soft * gCellPx * 0.35) / gCellPx;
  vec2 fc = v_uv * u_res;
  float ang = radians(u_angle);
  vec3 c;

  if (mode == 0) {
    float cov = screenCov(fc, ang, 4);
    c = mix(u_paper, u_ink, cov);
  } else if (mode == 1) {
    // CMYK: 채널별 회전 스크린(Y 0°, C 15°, M 75°, K 45° 기준 + 사용자 각도 오프셋)
    float off = ang - radians(45.0);
    float cc = screenCov(fc, radians(15.0) + off, 0);
    float mm = screenCov(fc, radians(75.0) + off, 1);
    float yy = screenCov(fc, off, 2);
    float kk = screenCov(fc, radians(45.0) + off, 3);
    c = u_paper;
    c *= mix(vec3(1.0), vec3(0.0, 0.68, 0.94), cc);
    c *= mix(vec3(1.0), vec3(0.93, 0.0, 0.55), mm);
    c *= mix(vec3(1.0), vec3(1.0, 0.92, 0.0), yy);
    c *= mix(vec3(1.0), u_ink, kk);
  } else {
    // LED 도트 매트릭스: 정렬 격자, 셀 색으로 발광 + 할로
    vec2 g = fc / gCellPx;
    vec2 p = fract(g) - 0.5;
    vec3 led = tapColor((floor(g) + 0.5) * gCellPx / u_res);
    float lv = max(max(led.r, led.g), led.b);
    led = mix(led, led / max(lv, 0.08), 0.35) * smoothstep(0.02, 0.9, lv);
    float r = clamp(0.36 + u_gain * 0.18, 0.08, 0.5);
    float dd = length(p);
    float core = smoothstep(r + gAA, r - gAA, dd);
    float halo = exp(-dd * dd / max(r * r * (0.6 + u_soft * 2.0), 1e-3)) * (0.25 + u_soft * 0.6 + pulse * 0.8);
    vec3 offLed = u_ink * 0.6 + vec3(0.018);
    c = u_ink * 0.35 + offLed * core * 0.6 + led * (core + halo) * (1.0 + pulse * 0.5);
  }
  o = vec4(mix(base, clamp(c, 0.0, 1.0), u_mix), 1.0);
}`;

export const halftone: FxModule = {
  def: {
    kind: 'halftone',
    label: 'Halftone / Dot Matrix',
    blurb: '회전 스크린 망점 · CMYK 인쇄 · LED 도트',
    cat: 'print',
    params: [
      sel('mode', 'Mode', ['Mono', 'CMYK', 'LED Dot Matrix']),
      sel('shape', 'Dot Shape', ['Circle', 'Square', 'Diamond', 'Line', 'Cross', 'Diagonal']),
      f('cell', 'Cell Size', 3, 40, 9, 0.5, 'px'),
      f('angle', 'Screen Angle', 0, 180, 45, 1, '°'),
      f('gain', 'Dot Gain', -0.5, 0.8, 0.1),
      f('soft', 'Softness', 0, 1, 0.2),
      f('contrast', 'Contrast', 0.5, 2.5, 1.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.3),
    ],
    colors: [col('ink', 'Ink', '#141414'), col('paper', 'Paper', '#f1ece0')],
  },
  source: { main: MAIN },
};
