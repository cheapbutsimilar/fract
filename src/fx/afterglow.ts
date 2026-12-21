import { FX } from '../engine/glsl';
import { f, sel, type FxModule } from './params';

// 반해상도에서 발광량과 림을 분리한다. u_mask에는 선명한 원본, u_blur에는 번진 두 채널이 남는다.
const PRE = `${FX}
uniform float u_cutoff;
void main() {
  vec2 d = max(1.5, 4.0 * u_px) / u_res;
  vec3 rgb = texture(u_tex, v_uv).rgb;
  float y = mix(luma(rgb), max(rgb.r, max(rgb.g, rgb.b)), 0.35);
  float dx = luma(texture(u_tex, v_uv + vec2(d.x,0)).rgb) - luma(texture(u_tex, v_uv - vec2(d.x,0)).rgb);
  float dy = luma(texture(u_tex, v_uv + vec2(0,d.y)).rgb) - luma(texture(u_tex, v_uv - vec2(0,d.y)).rgb);
  float edge = length(vec2(dx,dy));
  float light = smoothstep(u_cutoff, min(1.0, u_cutoff + 0.42), y);
  float rim = smoothstep(0.02, 0.28, edge) * smoothstep(u_cutoff, u_cutoff + 0.12, y + edge);
  o = vec4(light * y, rim, 0.0, 1.0);
}`;

const MAIN = `${FX}
uniform float u_glowSize, u_rimLight, u_echoes, u_vapor, u_brightness, u_preset;
void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 uv = v_uv;
  vec2 stepUV = u_glowSize * u_px / u_res;
  vec2 drift = vec2(0.68, 0.32) * stepUV;
  if (u_vapor > 0.0) {
    vec2 p = uv * u_res / u_res.y;
    float wisps = vnoise(p * vec2(9,4) + loopVec(1.0)) + 0.4 * vnoise(p * vec2(23,8) + loopVec(2.0)) - 0.7;
    drift += u_vapor * stepUV * vec2(wisps, 0.75);
    uv -= u_vapor * stepUV * vec2(wisps, 1.0 + wisps);
  }
  vec2 hot = texture(u_mask, v_uv).rg;
  vec2 fog = texture(u_blur, uv).rg;
  float echo = 0.0;
  for (int i = 1; i <= 8; ++i) {
    if (float(i) > floor(u_echoes + 0.5)) break;
    vec2 q = v_uv - drift * float(i);
    if (any(notEqual(q, clamp(q, 0.0, 1.0)))) break;
    vec2 tap = texture(u_mask, q).rg;
    echo += (tap.g * u_rimLight + tap.r * 0.18) * exp2(-0.52 * float(i));
  }
  vec3 halo = vec3(1.0, 0.105, 0.012), core = vec3(1.0, 0.79, 0.25);
  if (u_preset == 1.0) { halo = vec3(0.045, 0.28, 1.0); core = vec3(0.47, 1.0, 1.0); }
  if (u_preset == 2.0) { halo = vec3(0.93, 0.02, 0.42); core = vec3(0.11, 1.0, 0.96); }
  float bloom = fog.r + fog.g * u_rimLight;
  vec3 energy = halo * (1.75 * bloom + echo) + core * (hot.g * u_rimLight * 2.2 + hot.r * 0.55);
  vec3 color = 1.0 - (1.0 - base) * exp(-energy * u_brightness);
  o = vec4(mix(base, color, u_mix), 1.0);
}`;

export const afterglow: FxModule = {
  def: {
    kind: 'afterglow', label: 'Afterglow', cat: 'light',
    blurb: '밝은 윤곽에서 번진 빛이 연기처럼 휘어지며 잔상을 남깁니다',
    params: [
      f('glowSize', 'Glow Size', 4, 90, 18, 1, 'px'),
      f('cutoff', 'Cutoff', 0, 0.9, 0.34),
      f('rimLight', 'Rim Light', 0, 1, 0.8),
      f('echoes', 'Echoes', 0, 8, 3, 1),
      f('vapor', 'Vapor', 0, 1, 0.38),
      f('brightness', 'Brightness', 0.3, 2.5, 1.35),
      sel('preset', 'Color Preset', ['Molten', 'Ice Beam', 'Infra Sky']),
    ],
    colors: [],
  },
  source: { main: MAIN, pre: PRE, blurKey: 'glowSize' },
};
