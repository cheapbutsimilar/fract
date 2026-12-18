import { adjustment } from './adjustments';
import { f, sel } from './params';

export const slipstream = adjustment({
  kind: 'slipstream', label: 'Slipstream', cat: 'light',
  blurb: '하이라이트를 중심으로 모으거나 바깥으로 뻗어 나가는 방사형 광섬유',
  params: [
    f('streakLength', 'Streak Length', 0, 1.5, 0.86),
    f('fibers', 'Fibers', 40, 1600, 620, 1),
    f('haze', 'Haze', 0, 1, 0.28),
    f('beads', 'Beads', 0, 1, 0.55),
    f('brightness', 'Brightness', 0.2, 4, 1.65),
    sel('direction', 'Direction', ['Into Center', 'Out of Center', 'Both Ways'], 1),
  ],
  colors: [],
}, `
  vec2 d = v_uv - 0.5;
  vec2 p = d * u_res;
  float radius = length(p);
  float angle = atan(p.y, p.x + 0.00001) / TAU + 0.5;
  float strand = angle * floor(u_fibers + 0.5);
  float id = floor(strand);
  float seed = hash12(vec2(id, 3.7));
  float aa = clamp(u_fibers / (TAU * max(radius, 1.0)), 0.02, 1.0);
  float thread = 1.0 - smoothstep(0.15 - 0.45 * aa, 0.15 + 0.55 * aa, abs(fract(strand) - 0.5));
  float fiber = mix(thread * seed * seed * 3.0, 0.34, aa * aa);

  // 출력 지점에서 진행 방향을 거슬러 밝은 화소를 모은다. 광섬유 수와 무관하게 12탭.
  float reach = u_streakLength * (0.52 + 0.48 * seed);
  float toward = exp2(reach * 1.8) - 1.0;
  float away = 1.0 / (1.0 + toward) - 1.0;
  vec3 light = vec3(0.0);
  for (int i = 0; i < 12; ++i) {
    float t = (float(i) + 0.25 + 0.5 * seed) / 12.0;
    bool inward = u_direction == 0.0 || (u_direction == 2.0 && i % 2 == 0);
    float scale = 1.0 + (inward ? toward : away) * t;
    vec2 uv = 0.5 + d * scale;
    if (any(greaterThan(abs(uv - 0.5), vec2(0.5)))) continue;
    vec3 s = texture(u_tex, uv).rgb;
    light += s * smoothstep(0.18, 0.85, max(s.r, max(s.g,s.b))) * (1.0 - t * 0.62);
  }
  float signDir = u_direction == 2.0 ? (seed < 0.5 ? -1.0 : 1.0) : (u_direction == 0.0 ? -1.0 : 1.0);
  float phase = radius / u_res.y * (5.0 + 10.0 * seed) + seed - signDir * u_loop * 2.0;
  float bead = 1.0 - smoothstep(0.0, 0.065, abs(fract(phase) - 0.5));
  float amount = fiber * (1.0 + 3.0 * u_beads * bead) + u_haze * 0.72;
  float fade = smoothstep(0.0, 0.08, radius / u_res.y) * smoothstep(0.0, 0.36, u_streakLength);
  c = 1.0 - (1.0 - base) * exp(-light * (u_brightness * fade * amount / 6.0));
`);
