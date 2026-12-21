import { adjustment } from './adjustments';
import { f, sel } from './params';

export const tremor = adjustment({
  kind: 'tremor', label: 'Tremor', cat: 'distort',
  blurb: '파형과 갈매기 무늬로 화면을 흔들고 색 채널을 분리합니다',
  params: [
    f('waves', 'Waves', 6, 320, 36, 1),
    f('amount', 'Amount', 0, 0.25, 0.032, 0.001),
    f('chevrons', 'Chevrons', 0, 1, 0.42),
    f('colorSplit', 'Color Split', 0, 1, 0.48),
    sel('waveform', 'Waveform', ['Sine', 'Triangle', 'Spikes']),
    sel('orientation', 'Orientation', ['Vertical', 'Horizontal']),
  ],
  colors: [],
}, `
  bool vertical = u_orientation == 0.0;
  vec2 p = vertical ? v_uv : v_uv.yx;
  float zig = abs(fract(p.y * 3.0) - 0.5);
  float phase = (p.x + u_chevrons * 0.14 * zig) * u_waves - u_loop * 2.0;
  float wave = sin(phase * TAU);
  if (u_waveform > 0.5) {
    wave = 1.0 - 4.0 * abs(fract(phase + 0.25) - 0.5);
    if (u_waveform == 2.0) wave *= pow(abs(wave), 5.0);
  }
  vec2 shift = (vertical ? vec2(0,1) : vec2(1,0)) * (wave * u_amount);
  vec2 uv = v_uv + shift;
  c = texture(u_tex, mirrorB(uv)).rgb;
  if (u_colorSplit > 0.0) {
    vec2 split = shift * (0.55 * u_colorSplit);
    c.r = texture(u_tex, mirrorB(uv + split)).r;
    c.b = texture(u_tex, mirrorB(uv - split)).b;
  }
`);
