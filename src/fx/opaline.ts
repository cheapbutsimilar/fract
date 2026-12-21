import { adjustment } from './adjustments';
import { f, sel } from './params';

export const opaline = adjustment({
  kind: 'opaline', label: 'Opaline', cat: 'light',
  blurb: '이미지의 밝기를 따라 굽이치는 등고선에 색과 빛을 입힙니다',
  params: [
    f('lines', 'Lines', 20, 320, 72, 1),
    f('thickness', 'Thickness', 0.05, 1, 0.28),
    f('bend', 'Bend', 0, 1, 0.52),
    f('ripple', 'Ripple', 0, 1, 0.24),
    f('glow', 'Glow', 0, 1, 0.38),
    sel('colorMode', 'Color Mode', ['Gold Wire', 'Oil Slick', 'Neon Tube', 'Heat Haze', 'Image Colors']),
  ],
  colors: [],
}, `
  // 경사면의 작은 노이즈를 눌러 윤곽이 끊어지지 않도록 높이장을 평활화한다.
  vec2 d = max(1.0, 3.0 * u_px) / u_res;
  vec3 avg = base * 2.0 + texture(u_tex, v_uv + d).rgb + texture(u_tex, v_uv - d).rgb
           + texture(u_tex, v_uv + vec2(d.x,-d.y)).rgb + texture(u_tex, v_uv + vec2(-d.x,d.y)).rgb;
  float height = luma(avg) / 6.0;
  vec2 p = v_uv * u_res / u_res.y;
  float ripple = sin(TAU * (p.x * 2.6 + height * 0.6 - u_loop)) * cos(TAU * (p.y * 1.7 + u_loop));
  float phase = (p.y - 0.115 * u_bend * height + 0.022 * u_ripple * ripple) * u_lines;
  float dist = abs(fract(phase) - 0.5);
  float aa = clamp(fwidth(phase), 0.002, 1.0);
  // 픽셀과 선 폭이 겹치는 길이. 촘촘한 곳은 평균 잉크량으로 수렴한다.
  float width = u_thickness * 0.5;
  float band = clamp((width + 0.5 * aa - dist) / aa, 0.0, min(1.0, u_thickness / aa));
  band += max(0.0, (width + 0.5 * aa + dist - 1.0) / aa);
  float halo = exp2(-10.0 * max(0.0, dist - width)) * u_glow;
  vec3 ink = mix(vec3(0.85,0.34,0.04), vec3(1.0,0.95,0.65), height);
  if (u_colorMode == 1.0) ink = 0.54 + 0.46 * cos(TAU * (height + p.x * 0.4 + vec3(0.0,0.34,0.67)));
  if (u_colorMode == 2.0) ink = mix(vec3(1.0,0.02,0.56), vec3(0.04,0.97,1.0), smoothstep(0.18,0.76,height));
  if (u_colorMode == 3.0) ink = mix(vec3(0.48,0.06,1.0), vec3(1.0,0.12,0.02), smoothstep(0.0,0.5,height))
                              + vec3(0.0,0.83,0.3) * smoothstep(0.5,0.9,height);
  if (u_colorMode == 4.0) ink = base;
  c = base * 0.08 + ink * (0.09 + 1.65 * height) * (band + halo * 0.65);
`);
