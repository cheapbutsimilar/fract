// Optical Pentone — 방사형 블러와 반복 잔상으로 번진 휘도를 5색 톤으로 계단화하고 원본과 합성한다.
// 순서: 01 블러·잔상 → 02 5스톱 톤·포스터라이즈 → 03 원본 합성 → 04 3D 트림 링(선택) → 05 입자.
import { adjustment } from './adjustments';
import { BLEND } from './blend';
import { col, f, sel, tog } from './params';

export const pentone = adjustment({
  kind: 'pentone', label: 'Optical Pentone', cat: 'composite',
  blurb: '방사형 블러와 잔상을 5색 펜톤 톤으로 계단화해 원본과 겹칩니다',
  params: [
    f('radial', 'Radial Blur', 0, 1, 0.3),
    f('centerX', 'Center X', 0, 1, 0.5), f('centerY', 'Center Y', 0, 1, 0.5),
    f('repeats', 'Repeats', 0, 8, 3, 1),
    f('spacing', 'Repeat Offset', 0, 0.5, 0.12),
    f('vary', 'Position Variation', 0, 1, 0.2),
    f('levels', 'Posterize', 0, 12, 5, 1),
    sel('mode', 'Blend Mode', ['Screen', 'Hard Mix']),
    f('blend', 'Source Mix', 0, 1, 0.25),
    tog('ring', 'Trim Ring'),
    f('ringSize', 'Ring Size', 0.1, 1, 0.7),
    f('ringWidth', 'Ring Width', 0.5, 24, 4, 0.5, 'px'),
    f('ringTrim', 'Trim Arc', 0, 1, 0.65),
    f('ringTilt', 'Ring Tilt', 0, 85, 58, 1, '°'),
    f('ringSpin', 'Turns / Loop', -4, 4, 1, 1),
    sel('grainType', 'Grain Type', ['Coarse Grain', 'Halftone Dots']),
    f('grain', 'Grain', 0, 1, 0.3),
    f('grainSize', 'Grain Size', 1, 12, 2.5, 0.5, 'px'),
  ],
  colors: [
    col('shadows', 'Shadows', '#14081f'), col('darktones', 'Darktones', '#4b1d6b'),
    col('midtones', 'Midtones', '#d6336c'), col('brights', 'Brights', '#ff9f43'),
    col('highlights', 'Highlights', '#fff1c9'), col('ringColor', 'Ring Color', '#ffffff'),
  ],
}, `
  // 01 — 중심에서 커지는 사본을 점점 옅게 겹친다.
  vec2 center = vec2(u_centerX, 1.0 - u_centerY);
  float tone = radialTone(v_uv, center), total = 1.0, weight = 1.0;
  for (int i = 1; i <= 8; ++i) {
    if (float(i) > u_repeats) break;
    float k = float(i), a = TAU * hash12(vec2(k, 7.3));
    weight *= 0.8;
    vec2 uv = center + (v_uv - center) / (1.0 + u_spacing * k);
    uv += 0.15 * u_vary * vec2(cos(a) * u_res.y / u_res.x, sin(a));
    tone += weight * radialTone(uv, center);
    total += weight;
  }
  tone = clamp((tone / total - u_autoLo) / max(u_autoHi - u_autoLo, 0.25), 0.0, 1.0);

  // 02 — 휘도를 먼저 계단화해야 5단계에서 팔레트 색이 그대로 나온다.
  if (u_levels > 1.5) tone = clamp(floor(tone * u_levels) / (u_levels - 1.0), 0.0, 1.0);
  c = pentoneRamp(tone);

  // 03 — 2 = Screen, 10 = Hard Mix (blend.ts 의 모드 번호)
  // 모드는 상수로 넘긴다. 삼항식으로 넘기면 Windows(ANGLE D3D11)의 HLSL 컴파일러가 내부 오류로 죽는다.
  c = mix(c, u_mode < 0.5 ? blendB(base, c, 2.0) : blendB(base, c, 10.0), u_blend);

  // 04
  if (u_ring > 0.5) for (int i = 0; i < 3; ++i) c = mix(c, u_ringColor, trimRing(float(i)));

  // 05
  vec2 p = gl_FragCoord.xy;
  float size = max(1.0, u_grainSize * u_px);
  if (u_grainType < 0.5) {
    vec2 cell = floor(p / size) + floor(u_loop * 144.0) * vec2(7.31, 3.17);
    c += (hash12(cell) + hash12(cell * 1.7 + 4.7) - 1.0) * 0.55 * u_grain;
  } else {
    // 밝을수록 점이 커지는 45° 망점
    float pitch = max(3.0, 3.0 * size);
    vec2 q = cos(TAU * (rotB(radians(45.0)) * p) / pitch);
    float screen = 0.5 - 0.25 * (q.x + q.y);
    float aa = min(0.5, 2.0 / pitch);
    c *= mix(1.0, 0.35 + 0.8 * smoothstep(screen - aa, screen + aa, luma(c)), u_grain);
  }
`, `
${BLEND}
float radialTone(vec2 uv, vec2 center) {
  if (u_radial <= 0.0) return luma(texture(u_tex, mirrorB(uv)).rgb);
  // 표본 사이의 띠를 픽셀마다 다른 시작점으로 흩는다.
  float start = hash12(gl_FragCoord.xy), sum = 0.0;
  for (int i = 0; i < 12; ++i) {
    float s = 1.0 - 0.6 * u_radial * (float(i) + start) / 12.0;
    sum += luma(texture(u_tex, mirrorB(center + (uv - center) * s)).rgb);
  }
  return sum / 12.0;
}
vec3 pentoneRamp(float t) {
  t *= 4.0;
  vec3 c = mix(u_shadows, u_darktones, clamp(t, 0.0, 1.0));
  c = mix(c, u_midtones, clamp(t - 1.0, 0.0, 1.0));
  c = mix(c, u_brights, clamp(t - 2.0, 0.0, 1.0));
  return mix(c, u_highlights, clamp(t - 3.0, 0.0, 1.0));
}
// 원근 카메라의 시선을 기울어진 링 평면과 교차시켜 호의 덮임 정도를 구한다.
float trimRing(float i) {
  float turn = TAU * (u_loop * u_ringSpin + i / 3.0);
  float tilt = radians(u_ringTilt) * (1.0 - 0.25 * i);
  const float eye = 3.0;
  vec2 center = vec2(u_centerX, 1.0 - u_centerY);
  vec3 ray = vec3((v_uv - center) * u_res * 2.0 / u_res.y, -eye);
  // 평면의 두 축과 법선: X축으로 기울인 뒤 시선축으로 돌린다.
  mat2 spin = rotB(turn);
  vec3 ax = vec3(spin * vec2(1.0, 0.0), 0.0);
  vec3 ay = vec3(spin * vec2(0.0, cos(tilt)), sin(tilt));
  float facing = dot(ray, cross(ax, ay));
  float t = -eye * cross(ax, ay).z / min(facing, -1e-4);
  vec3 hit = vec3(0.0, 0.0, eye) + ray * t;
  vec2 q = vec2(dot(hit, ax), dot(hit, ay));
  float radius = u_ringSize * (1.0 - 0.16 * i);
  float r = length(q);
  float arc = abs(mod(atan(q.y, q.x) - 2.0 * turn, TAU) - 0.5 * TAU) - 0.5 * TAU * u_ringTrim;
  float line = abs(r - radius) / max(length(vec2(dFdx(r), dFdy(r))), 1e-5) - 0.5 * max(1.0, u_ringWidth * u_px);
  float ends = arc / max(length(vec2(dFdx(arc), dFdy(arc))), 1e-5);
  // 지평선 근처는 미분값이 튀어 점선이 생기므로 링의 깊이 범위만 그린다.
  if (facing > -1e-3 || abs(hit.z) > radius + 0.3 || u_ringTrim <= 0.0) return 0.0;
  float cover = clamp(0.5 - line, 0.0, 1.0) * (u_ringTrim < 1.0 ? clamp(0.5 - ends, 0.0, 1.0) : 1.0);
  // 뒤로 넘어간 쪽은 옅게 그려 깊이를 만든다.
  return cover * mix(0.3, 1.0, smoothstep(-radius, radius, hit.z));
}`);
