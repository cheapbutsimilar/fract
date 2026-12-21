import { adjustment } from './adjustments';
import { col, f } from './params';

export const linocut = adjustment({
  kind: 'linocut', label: 'Linocut', cat: 'print',
  blurb: '명암에 따라 굵기가 달라지는 칼자국으로 판화의 결을 새깁니다',
  params: [
    f('angle', 'Chisel Angle', 0, 180, 32, 1, '°'),
    f('spacing', 'Hatch Spacing', 3, 36, 14, 0.5, 'px'),
    f('depth', 'Cut Depth', 0, 1, 0.68),
    f('threshold', 'Threshold', 0, 1, 0.4),
    f('roughness', 'Roughness', 0, 1, 0.46),
  ],
  colors: [col('ink', 'Ink', '#16182a'), col('paper', 'Paper', '#f7e7c3')],
}, `
  float spacing = max(1.0, u_spacing * u_px);
  // 픽셀 좌표에서 회전해야 세로 영상과 가로 영상의 칼자국 각도와 간격이 같아진다.
  vec2 p = rotB(-radians(u_angle)) * ((v_uv - 0.5) * u_res) / spacing;
  float tooth = hash12(floor(gl_FragCoord.xy)) - 0.5;
  float y = luma(base);
  vec2 dx = vec2(0.32 * spacing / u_res.x, 0.0);
  vec2 dy = vec2(0.0, 0.32 * spacing / u_res.y);
  float nearby = luma(texture(u_tex,v_uv+dx).rgb + texture(u_tex,v_uv-dx).rgb
                    + texture(u_tex,v_uv+dy).rgb + texture(u_tex,v_uv-dy).rgb) * 0.25;
  // 경계는 잉크로 남기고 중간톤에만 길쭉하고 끝이 가는 칼자국을 낸다.
  float edge = abs(y - nearby);
  float grain = vnoise(p * vec2(0.08, 0.43)) - 0.5;
  float lane = p.y + 1.4 * grain * u_roughness + 1.2 * nearby;
  float gouge = vnoise(vec2(p.x * 0.18, floor(lane) * 5.0)) - 0.5;
  float tone = clamp((y - u_autoLo) / max(0.1, u_autoHi - u_autoLo), 0.0, 1.0);
  float light = mix(y, sqrt(tone), 0.55) + (0.12 * tooth + 0.26 * gouge) * u_roughness - 1.4 * edge;
  float span = 0.04 + 0.42 * u_depth;
  float cut = smoothstep(u_threshold - span, u_threshold + span, light);
  float dist = 2.0 * abs(fract(lane) - 0.5);
  float aa = min(0.48, 0.8 / spacing);
  float exposed = smoothstep(dist - aa, dist + aa, cut * (1.0 + 2.0 * aa) - aa);
  exposed = mix(cut, exposed, smoothstep(1.0, 2.8, spacing));
  c = mix(u_ink, u_paper, exposed) + tooth * u_roughness * 0.07;
`);
