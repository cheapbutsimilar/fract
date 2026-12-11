// Bloom / Glow — 반해상도 소프트 브라이트 패스(threshold + knee) → 가우시안 블러(u_blur) →
// 코어 + 넓은 헤일로 + 아나모픽 가로 스트릭을 Screen/Add/Soft 로 합성. 오디오 펄스(u_react)로 숨쉰다.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';

const UNI = `
uniform float u_threshold;
uniform float u_knee;
uniform float u_radius;
uniform float u_intensity;
uniform float u_halo;
uniform float u_saturation;
uniform float u_tintAmt;
uniform float u_streak;
uniform float u_streakLen;
uniform float u_mode;
uniform float u_pulse;
uniform vec3 u_tint;
uniform vec3 u_streakCol;
`;

// 반해상도 프리패스: 최대 채널 기준 소프트 니 브라이트 패스(색 비율 유지)
const PRE = `${FX}${UNI}
void main() {
  vec3 c = texture(u_tex, v_uv).rgb;
  float br = max(max(c.r, c.g), c.b);
  // 오디오 펄스가 문턱을 살짝 낮춰 더 많은 영역이 빛나게
  float t = clamp(u_threshold - u_react * u_pulse * 0.18, 0.0, 1.0);
  float k = max(t * u_knee, 1e-4);
  float soft = clamp(br - t + k, 0.0, 2.0 * k);
  soft = soft * soft / (4.0 * k);
  float w = max(soft, br - t) / max(br, 1e-4);
  o = vec4(c * clamp(w, 0.0, 1.0), 1.0);
}`;

const MAIN = `${FX}${UNI}
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 px = u_px / u_res;

  // 코어(블러된 브라이트 패스) + 8탭 링으로 넓힌 헤일로
  vec3 core = texture(u_blur, v_uv).rgb;
  vec3 g = core;
  if (u_halo > 0.001) {
    vec3 halo = vec3(0.0);
    float R = u_radius * 2.6;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398 + 0.39;
      halo += texture(u_blur, v_uv + vec2(cos(a), sin(a)) * R * px).rgb;
    }
    g += halo * (0.125 * u_halo);
  }

  // 아나모픽 가로 스트릭(대칭 12탭, 지수 감쇠)
  if (u_streak > 0.001) {
    vec3 st = vec3(0.0);
    float ws = 0.0;
    float len = mix(0.02, 0.45, u_streakLen) * u_res.y / u_res.x;
    for (int i = 1; i <= 6; i++) {
      float fi = float(i) / 6.0;
      float w = exp(-fi * 3.2);
      vec2 d = vec2(fi * len, 0.0);
      vec3 s = texture(u_blur, v_uv + d).rgb + texture(u_blur, v_uv - d).rgb;
      st += s * w;
      ws += 2.0 * w;
    }
    st /= ws;
    g += luma(st) * u_streakCol * u_streak * 2.2;
  }

  // 채도 부스트 + 틴트
  float gl = luma(g);
  g = max(mix(vec3(gl), g, u_saturation), 0.0);
  g = mix(g, gl * u_tint * 1.35, u_tintAmt);

  float amp = u_intensity * (1.0 + u_pulse * (u_react * 1.4 + u_bass * 0.4));
  g *= amp;

  vec3 col;
  if (u_mode < 0.5) col = 1.0 - (1.0 - base) * (1.0 - clamp(g, 0.0, 1.0));   // Screen
  else if (u_mode < 1.5) col = base + g;                                     // Add
  else col = 1.0 - (1.0 - base) * exp(-g * 0.85);                            // Soft(지수 스크린 — 하이라이트가 덜 탄다)
  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const bloom: FxModule = {
  def: {
    kind: 'bloom',
    label: 'Bloom / Glow',
    blurb: '하이라이트만 골라 번지는 소프트 글로우와 아나모픽 스트릭',
    cat: 'light',
    params: [
      sel('mode', 'Composite', ['Screen', 'Add', 'Soft']),
      f('threshold', 'Threshold', 0, 1, 0.5),
      f('knee', 'Soft Knee', 0, 1, 0.5),
      f('radius', 'Radius', 1, 40, 12, 0.5),
      f('intensity', 'Intensity', 0, 4, 1.4),
      f('halo', 'Wide Halo', 0, 2, 0.7),
      f('saturation', 'Saturation', 0, 2, 1.25),
      f('tintAmt', 'Tint', 0, 1, 0.2),
      f('streak', 'Anamorphic Streak', 0, 1, 0.25),
      f('streakLen', 'Streak Length', 0, 1, 0.5),
      f('pulse', 'Audio Pulse', 0, 1, 0.35),
    ],
    colors: [col('tint', 'Tint', '#ffcf8a'), col('streakCol', 'Streak', '#6fb4ff')],
  },
  source: { main: MAIN, pre: PRE, blurKey: 'radius' },
};
