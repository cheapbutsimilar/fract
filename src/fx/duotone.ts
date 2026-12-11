// Gradient Map / Duotone — 루마를 2~3색 그라디언트로 매핑. 대비·중간점·포스터라이즈·필름 그레인.
// 그레인은 포스터라이즈 전에 더해져 계단 경계를 디더처럼 풀어 준다.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';

const MAIN = `${FX}
uniform float u_tones;
uniform float u_contrast;
uniform float u_midpoint;
uniform float u_bright;
uniform float u_levels;
uniform float u_grain;
uniform float u_keep;
uniform float u_pulse;
uniform vec3 u_shadow;
uniform vec3 u_mid;
uniform vec3 u_high;

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float l = luma(base);
  l = (l - 0.5) * u_contrast + 0.5 + u_bright + u_pulse * (u_react * 0.18 + u_bass * 0.06);
  l = clamp(l, 0.0, 1.0);
  // 중간점 감마: midpoint 휘도가 그라디언트 한가운데로 오게
  float m = clamp(u_midpoint, 0.02, 0.98);
  l = pow(l, log(0.5) / log(m));

  // 루프 스텝마다 바뀌는 그레인(24fps 필름 느낌)
  float gs = floor(u_loop * 144.0);
  vec2 gp = floor(v_uv * u_res / max(u_px, 0.5));
  float n = hash12(gp + gs * 7.31) + hash12(gp * 1.7 + gs * 3.1) - 1.0;
  l = clamp(l + n * u_grain * 0.22, 0.0, 1.0);

  float lv = floor(u_levels + 0.5);
  if (lv >= 2.0) l = clamp(floor(l * lv) / (lv - 1.0), 0.0, 1.0);

  vec3 col;
  if (u_tones < 0.5) col = mix(u_shadow, u_high, l);
  else col = l < 0.5 ? mix(u_shadow, u_mid, l * 2.0) : mix(u_mid, u_high, l * 2.0 - 1.0);

  // 원본 색 일부 유지(소프트 라이트 계열로 얹기)
  col = mix(col, col * (0.6 + 0.8 * base), u_keep);
  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const duotone: FxModule = {
  def: {
    kind: 'duotone',
    label: 'Gradient Map / Duotone',
    blurb: '루마를 2~3색 그라디언트로 매핑하는 듀오톤·포스터 그레이딩',
    cat: 'color',
    params: [
      sel('tones', 'Tones', ['Duotone', 'Tritone'], 1),
      f('contrast', 'Contrast', 0, 3, 1.25),
      f('midpoint', 'Midpoint', 0.05, 0.95, 0.45),
      f('bright', 'Brightness', -0.5, 0.5, 0),
      f('levels', 'Posterize', 0, 12, 0, 1),
      f('grain', 'Grain', 0, 1, 0.15),
      f('keep', 'Keep Color', 0, 1, 0),
      f('pulse', 'Audio Pulse', 0, 1, 0.25),
    ],
    colors: [col('shadow', 'Shadow', '#1a0b45'), col('mid', 'Mid', '#ff2e6c'), col('high', 'Highlight', '#ffecb0')],
  },
  source: { main: MAIN },
};
