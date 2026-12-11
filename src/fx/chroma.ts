// Chromatic Aberration / Lens Warp — 배럴/핀쿠션(k1·k2) 왜곡 + 스펙트럼 프린지(≤12탭) + 비네트.
import { FX } from '../engine/glsl';
import { f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

const MAIN = `${FX}
${LIB_A}
uniform float u_mode;
uniform float u_amount;
uniform float u_angle;
uniform float u_k1;
uniform float u_k2;
uniform float u_zoom;
uniform float u_samples;
uniform float u_vignette;
uniform float u_follow;
uniform float u_pulse;

// 0..1 파장 위치 → RGB 가중치(빨강→초록→파랑)
vec3 spectrum(float t) {
  return clamp(vec3(1.0 - abs(t * 2.0), 1.0 - abs(t * 2.0 - 1.0), 1.0 - abs(t * 2.0 - 2.0)), 0.0, 1.0);
}

// 사용자 k 를 접힘(비단조) 없는 범위로 매핑: 배럴(음수)은 약하게, 핀쿠션(양수)은 넉넉하게
float distortK(float r2) {
  float k1 = u_k1 * (u_k1 < 0.0 ? 0.2 : 0.5);
  float k2 = u_k2 * (u_k2 < 0.0 ? 0.07 : 0.25);
  return max(1.0 + k1 * r2 + k2 * r2 * r2, 0.2);
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float aspect = u_res.x / u_res.y;
  vec2 c = mix(vec2(0.5), vec2(u_trackXY.x, 1.0 - u_trackXY.y), u_follow);
  vec2 asp = vec2(aspect, 1.0);
  vec2 d = (v_uv - c) * asp;
  vec2 half_ = 0.5 * asp;
  float r2 = dot(d, d) / dot(half_, half_);
  // 줌 보정: 모서리(r²=1)가 다시 모서리에 오도록
  float comp = mix(1.0, distortK(1.0), u_zoom);
  vec2 dw = d * distortK(r2) / comp;

  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float amt = u_amount * (1.0 + pulse * 2.0);
  int ns = int(clamp(floor(u_samples + 0.5), 3.0, 12.0));
  float a = radians(u_angle);
  vec2 ldir = vec2(cos(a), sin(a));
  vec3 acc = vec3(0.0);
  vec3 wsum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    if (i >= ns) break;
    float t = float(i) / float(ns - 1);
    vec2 p;
    if (u_mode < 0.5) {
      // 방사형: 중심에서 멀수록 파장별 배율 차이
      p = dw * (1.0 + (t - 0.5) * amt * 0.08);
    } else {
      // 선형: 고정 방향으로 파장별 평행 이동
      p = dw + ldir * (t - 0.5) * amt * 0.035;
    }
    vec2 uv = c + p / asp;
    vec3 w = spectrum(t);
    vec3 s = texture(u_tex, clamp(uv, 0.0, 1.0)).rgb;
    // 프레임 밖은 검정으로 부드럽게
    vec2 e = smoothstep(vec2(0.0), vec2(1.5) / u_res, uv) * smoothstep(vec2(0.0), vec2(1.5) / u_res, 1.0 - uv);
    acc += s * w * e.x * e.y;
    wsum += w;
  }
  vec3 col = acc / max(wsum, vec3(1e-3));
  float vg = 1.0 - u_vignette * smoothstep(0.25, 1.25, r2);
  col *= vg;
  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const chroma: FxModule = {
  def: {
    kind: 'chroma',
    label: 'Chromatic Aberration / Lens Warp',
    blurb: '스펙트럼 색수차와 배럴·핀쿠션 렌즈 왜곡',
    cat: 'distort',
    params: [
      sel('mode', 'Fringe Mode', ['Radial', 'Linear']),
      f('amount', 'Aberration', 0, 1, 0.45),
      f('angle', 'Linear Angle', 0, 360, 0, 1, '°'),
      f('k1', 'Barrel k1', -1, 1, 0.18),
      f('k2', 'Barrel k2', -1, 1, 0.04),
      f('zoom', 'Zoom Comp', 0, 1, 0.85),
      f('samples', 'Fringe Samples', 3, 12, 8, 1),
      f('vignette', 'Vignette', 0, 1, 0.35),
      f('follow', 'Follow Track', 0, 1, 0),
      f('pulse', 'Audio Pulse', 0, 1, 0.4),
    ],
    colors: [],
  },
  source: { main: MAIN },
};
