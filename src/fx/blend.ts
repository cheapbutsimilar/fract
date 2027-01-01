// Blend / Mix — 현재 체인 이미지 위에 두 번째 레이어(원본·이전 프레임·단색·반전·미러)를
// 11가지 블렌드 모드로 합성. 마스크(루마 키·원형·직선 와이프)로 영역을 나눠 비교할 수 있다.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_B } from './libB';

export const BLEND = `vec3 blendB(vec3 b, vec3 l, float mode) {
  if (mode < 0.5) return l;                                                // Normal
  if (mode < 1.5) return b * l;                                            // Multiply
  if (mode < 2.5) return 1.0 - (1.0 - b) * (1.0 - l);                      // Screen
  if (mode < 3.5) {                                                        // Overlay
    vec3 lo = 2.0 * b * l, hi = 1.0 - 2.0 * (1.0 - b) * (1.0 - l);
    return mix(lo, hi, step(0.5, b));
  }
  if (mode < 4.5) return (1.0 - 2.0 * l) * b * b + 2.0 * l * b;            // Soft Light
  if (mode < 5.5) return abs(b - l);                                       // Difference
  if (mode < 6.5) return min(b + l, 1.0);                                  // Add
  if (mode < 7.5) return max(b - l, 0.0);                                  // Subtract
  if (mode < 8.5) return setLumB(setSatB(l, satB(b)), luma(b));            // Hue
  if (mode < 9.5) return setLumB(l, luma(b));                              // Color
  return step(vec3(0.999), b + l);                                         // Hard Mix (8비트 반올림 여유)
}`;

const MAIN = `${FX}${LIB_B}
uniform float u_layer;
uniform float u_mode;
uniform float u_opacity;
uniform float u_maskMode;
uniform float u_invert;
uniform float u_position;
uniform float u_angle;
uniform float u_feather;
uniform float u_divider;
uniform float u_shift;
uniform float u_pulse;
uniform vec3 u_solid;

vec3 layerAt(vec2 uv, out float a) {
  a = 1.0;
  if (u_layer < 0.5) {
    // 원본 소스(알파가 있으면 현재 이미지 위에 얹는다)
    vec4 s = texture(u_src, uv);
    a = s.a;
    return s.rgb;
  }
  if (u_layer < 1.5) return texture(u_prev, uv).rgb * 0.96;     // 이전 프레임(피드백 잔상, 살짝 감쇠해 화이트아웃 방지)
  if (u_layer < 2.5) return u_solid;                            // 단색
  if (u_layer < 3.5) {                                          // 루마 반전(색상 유지)
    vec3 c = texture(u_tex, uv).rgb;
    return setLumB(c, 1.0 - luma(c));
  }
  return texture(u_tex, vec2(1.0 - uv.x, uv.y)).rgb;            // 미러
}

${BLEND}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float aspect = u_res.x / u_res.y;
  // 레이어 오프셋(가로 밀기) — 이중 노출 느낌
  vec2 luv = v_uv + vec2(u_shift * 0.25, 0.0);
  luv = mirrorB(luv);
  float la;
  vec3 lay = layerAt(luv, la);

  float fe = max(u_feather, 0.002);
  float m = 1.0;
  float edge = 0.0;
  if (u_maskMode > 0.5 && u_maskMode < 1.5) {
    // 루마 키: 레이어가 position 보다 밝은 곳만
    m = smoothstep(u_position - fe * 0.5, u_position + fe * 0.5, luma(lay));
  } else if (u_maskMode > 1.5 && u_maskMode < 2.5) {
    // 원형: 중앙에서 position 반경까지
    float d = length((v_uv - 0.5) * vec2(aspect, 1.0)) / (0.5 * sqrt(aspect * aspect + 1.0));
    m = 1.0 - smoothstep(u_position - fe * 0.5, u_position + fe * 0.5, d);
    edge = 1.0 - smoothstep(0.75 * u_px, 1.75 * u_px, abs(d - u_position) * 0.5 * sqrt(aspect * aspect + 1.0) * u_res.y);
  } else if (u_maskMode > 2.5) {
    // 직선 와이프: angle 방향으로 position(0..1)만큼 레이어가 덮는다
    float a = radians(u_angle);
    vec2 dir = vec2(cos(a), sin(a));
    float span = abs(dir.x) + abs(dir.y);
    float t = dot(v_uv - 0.5, dir) / span + 0.5;
    m = 1.0 - smoothstep(u_position - fe * 0.5, u_position + fe * 0.5, t);
    // 디바이더 라인(픽셀 폭 기준)
    float pxDist = abs(t - u_position) * span / length(dir / u_res);
    edge = 1.0 - smoothstep(0.75 * u_px, 1.75 * u_px, pxDist);
  }
  if (u_invert > 0.5) m = 1.0 - m;

  float op = clamp(u_opacity * (1.0 + u_pulse * (u_bass * 0.8 + u_react * 0.4)), 0.0, 1.0);
  vec3 col = mix(base, clamp(blendB(base, lay, u_mode), 0.0, 1.0), m * op * la);
  col = mix(col, vec3(1.0), edge * u_divider);
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

export const blend: FxModule = {
  def: {
    kind: 'blend',
    label: 'Blend / Mix',
    blurb: '원본·이전 프레임·단색 레이어를 블렌드 모드와 마스크로 섞어 비교',
    cat: 'composite',
    params: [
      sel('layer', 'Layer', ['Original Source', 'Previous Frame', 'Solid Color', 'Luma Inverted', 'Mirrored Self'], 4),
      sel('mode', 'Blend Mode', ['Normal', 'Multiply', 'Screen', 'Overlay', 'Soft Light', 'Difference', 'Add', 'Subtract', 'Hue', 'Color', 'Hard Mix'], 2),
      f('opacity', 'Opacity', 0, 1, 0.8),
      sel('maskMode', 'Mask', ['None', 'Luma Key', 'Radial', 'Linear Wipe']),
      sel('invert', 'Invert Mask', ['Off', 'On']),
      f('position', 'Wipe / Key Position', 0, 1, 0.5),
      f('angle', 'Wipe Angle', 0, 360, 0, 1, '°'),
      f('feather', 'Feather', 0, 1, 0.2),
      f('divider', 'Divider Line', 0, 1, 0),
      f('shift', 'Layer Shift', -1, 1, 0),
      f('pulse', 'Audio Pulse', 0, 1, 0.2),
    ],
    colors: [col('solid', 'Solid', '#3d4bff')],
  },
  source: { main: MAIN, history: true },
};
