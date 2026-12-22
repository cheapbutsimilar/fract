// Specimen HUD — 명암을 열로 읽는 서멀 팔레트 위에 TrackingHUD 트랙으로 그린 계측 레이어(engine/hud.ts)를 얹는다.
import { FX } from '../engine/glsl';
import { f, sel, tog, type FxModule } from './params';

/** 램프마다 어울리는 계측선 색 (ramp 옵션 순서와 같다) */
export const SPECIMEN_INK = ['#fff3dc', '#f3fff6', '#d9f4ff'];

// 적외선 센서처럼 뭉근한 열을 얻으려고 반해상도로 흐린 휘도(u_blur)와 선명한 원본을 섞는다.
const PRE = `${FX}
void main() { o = vec4(vec3(luma(texture(u_tex, v_uv).rgb)), 1.0); }`;

const MAIN = `${FX}
uniform sampler2D u_hud;
uniform float u_ramp, u_blend, u_threshold, u_speed, u_invert;

// Cold → Hot 5단계 × 3종
const vec3 RAMP[15] = vec3[15](
  vec3(0.012, 0.010, 0.060), vec3(0.235, 0.020, 0.480), vec3(0.830, 0.130, 0.330), vec3(1.000, 0.560, 0.080), vec3(1.000, 0.965, 0.780),
  vec3(0.020, 0.030, 0.240), vec3(0.000, 0.420, 0.840), vec3(0.090, 0.800, 0.460), vec3(1.000, 0.800, 0.090), vec3(0.960, 0.130, 0.090),
  vec3(0.008, 0.016, 0.036), vec3(0.060, 0.165, 0.280), vec3(0.240, 0.470, 0.590), vec3(0.620, 0.830, 0.890), vec3(0.965, 1.000, 1.000)
);
vec3 thermal(float t) {
  float x = clamp(t, 0.0, 1.0) * 4.0;
  int i = min(int(x), 3), k = int(u_ramp + 0.5) * 5;
  return mix(RAMP[k + i], RAMP[k + i + 1], x - float(i));
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float heat = mix(texture(u_blur, v_uv).r, luma(base), 0.42);
  heat = clamp((heat - u_autoLo) / max(u_autoHi - u_autoLo, 0.25), 0.0, 1.0);
  if (u_invert > 0.5) heat = 1.0 - heat;
  // 등온선은 센서 노이즈를 더하기 전의 값으로 그려야 깜빡이지 않는다.
  float field = clamp((texture(u_blur, v_uv).r - u_autoLo) / max(u_autoHi - u_autoLo, 0.25), 0.0, 1.0);
  if (u_invert > 0.5) field = 1.0 - field;
  float iso = 1.0 - smoothstep(0.0, 1.0, abs(field - u_threshold) / max(fwidth(field), 0.0015) / max(1.0, 1.1 * u_px));
  float hot = smoothstep(u_threshold - 0.05, u_threshold + 0.05, field);
  heat += (hash12(floor(v_uv * u_res / max(1.0, 2.0 * u_px)) + floor(u_time * u_speed * 12.0) * 7.31) - 0.5) * 0.035;
  heat *= 1.0 + 0.18 * u_react;

  vec3 c = thermal(heat);
  if (u_blend > 1.5) c = mix(base, c, hot);
  else if (u_blend > 0.5) c = 1.0 - (1.0 - base * 0.62) * (1.0 - c * 0.78);
  c = mix(c, vec3(1.0), iso * 0.42);
  c = mix(base, clamp(c, 0.0, 1.0), u_mix);

  // Mix 는 열 색의 농도만 조절한다. 계측선은 Mix 가 0에 가까울 때만 함께 사라진다.
  vec4 hud = texture(u_hud, v_uv) * min(1.0, u_mix * 5.0);
  o = vec4(c * (1.0 - hud.a) + hud.rgb, 1.0);
}`;

export const specimen: FxModule = {
  def: {
    kind: 'specimen',
    label: 'Specimen HUD',
    cat: 'composite',
    blurb: '열화상 팔레트 위에 피사체 상자와 눈금자, 가장 뜨거운 지점을 표시합니다',
    params: [
      sel('ramp', 'Thermal Ramp', ['Ironbow', 'Spectrum', 'X-Ray']),
      sel('blend', 'Thermal Layer', ['Full Frame', 'Blend with Source', 'Hot Areas Only']),
      f('ticks', 'Tick Density', 20, 160, 80, 1),
      f('weight', 'Line Weight', 0.5, 5, 1.6, 0.1),
      f('threshold', 'Threshold', 0.02, 0.98, 0.55),
      f('speed', 'Animation Speed', 0, 3, 1, 0.05, '×'),
      tog('invert', 'Invert'),
    ],
    colors: [],
  },
  source: { main: MAIN, pre: PRE, specimen: true },
};
