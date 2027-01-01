import { adjustment, HUE } from './adjustments';
import { f, sel } from './params';
import { BLEND } from './blend';

const placement = [
  f('scale', 'Scale', 0.05, 5, 1), f('posX', 'Position X', -1, 1, 0), f('posY', 'Position Y', -1, 1, 0),
  f('rotation', 'Rotation', -180, 180, 0, 1, '°'),
];
const UV = `
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 uv = (v_uv - 0.5 - vec2(u_posX, -u_posY)) * aspect;
  uv = rotB(radians(u_rotation)) * uv / (aspect * max(u_scale, 0.001)) + 0.5;
`;

export const overlay = adjustment({
  kind: 'overlay', cat: 'composite', label: 'Image / Video Overlay',
  blurb: 'Composite a second image or muted video in sync with the timeline',
  params: [
    sel('mode', 'Blend Mode', ['Normal', 'Multiply', 'Screen', 'Overlay', 'Soft Light', 'Difference', 'Add']),
    f('opacity', 'Opacity', 0, 1, 1), ...placement,
    sel('fit', 'Texture Fit', ['Contain', 'Cover', 'Tile', 'Mirror', 'Stretch']),
  ], colors: [],
}, `${UV}
  vec2 ratio = vec2(aspect.x / u_mediaAspect, u_mediaAspect / aspect.x);
  if (u_fit < 3.5) uv = (uv - 0.5) * (u_fit == 1.0 ? min(vec2(1.0), ratio) : max(vec2(1.0), ratio)) + 0.5;
  if (u_fit == 2.0) uv = fract(uv);
  if (u_fit == 3.0) uv = mirrorB(uv);
  if (all(equal(clamp(uv, 0.0, 1.0), uv))) {
    vec4 layer = texture(u_media, uv);
    c = mix(base, blendB(base, layer.rgb, u_mode), layer.a * u_opacity);
  }
`, `uniform sampler2D u_media;
uniform float u_mediaAspect;
${BLEND}`);

export const transform = adjustment({
  kind: 'transform', cat: 'distort', label: 'Transform / Tile',
  blurb: 'Reframe, rotate or repeat the image with mirrored seams',
  params: [...placement, sel('wrap', 'Wrap', ['Clamp', 'Mirror', 'Tile', 'Black'], 1)], colors: [],
}, `${UV}
  if (u_wrap == 1.0) uv = mirrorB(uv);
  if (u_wrap == 2.0) uv = fract(uv);
  c = u_wrap == 3.0 && any(notEqual(clamp(uv, 0.0, 1.0), uv)) ? vec3(0.0) : texture(u_tex, uv).rgb;
`);

export const blurGrain = adjustment({
  kind: 'blurGrain', cat: 'material', label: 'Blur / Film Grain',
  blurb: 'Gaussian or directional blur with animated, tone-sensitive grain',
  params: [
    sel('mode', 'Blur', ['Gaussian', 'Directional']), f('radius', 'Radius', 0, 24, 2, 0.1, 'px'),
    f('angle', 'Direction', 0, 180, 0, 1, '°'), f('grain', 'Film Grain', 0, 1, 0.18),
    f('size', 'Grain Size', 1, 6, 1.2), f('speed', 'Grain Speed', 0, 60, 24, 1),
  ], colors: [],
}, `
  if (u_radius > 0.0) {
    vec2 d = u_px * u_radius / u_res;
    if (u_mode < 0.5) {
      // 3×3 가우시안 커널 [1 2 1]²
      c = base * 4.0;
      for (int i = -1; i <= 1; ++i) for (int j = -1; j <= 1; ++j) {
        if (i != 0 || j != 0) c += texture(u_tex, v_uv + d * vec2(i,j)).rgb * (i*j == 0 ? 2.0 : 1.0);
      }
      c /= 16.0;
    } else {
      d *= vec2(cos(radians(u_angle)), sin(radians(u_angle))) / 5.0;
      for (int i = 1; i <= 5; ++i)
        c += texture(u_tex, v_uv + d * float(i)).rgb + texture(u_tex, v_uv - d * float(i)).rgb;
      c /= 11.0;
    }
  }
  vec2 p = gl_FragCoord.xy / max(1.0, u_size * u_px) + floor(u_time * u_speed) * vec2(13.2, 19.37);
  float g = vnoise(p) + hash12(floor(p) + 4.7) - 1.0;
  float y = luma(c);
  c += g * u_grain * (0.08 + 0.85 * y * (1.0 - y));
`);

export const feedback = adjustment({
  kind: 'feedback', cat: 'time', label: 'Feedback Loop',
  blurb: 'Feed the previous output back through zoom, rotation and hue drift',
  params: [
    f('decay', 'Decay', 0, 1, 0.96), f('scale', 'Zoom Drift', 0.8, 1.2, 1.012, 0.001),
    f('rotation', 'Rotation', -15, 15, 0.4, 0.1, '°'), f('posX', 'Offset X', -0.25, 0.25, 0, 0.001),
    f('posY', 'Offset Y', -0.25, 0.25, 0, 0.001), f('hue', 'Hue Shift', -90, 90, 1, 0.5, '°'),
  ], colors: [],
}, `${UV}
  vec4 last = texture(u_prev, mirrorB(uv));
  if (last.a > 0.0) c = hueRotate(last.rgb, u_hue) * u_decay;
`, HUE, true);

export const displace = adjustment({
  kind: 'displace', cat: 'distort', label: 'Noise / Displace',
  blurb: 'Warp UVs with moving Perlin noise or source luminance',
  params: [
    sel('driver', 'Driver', ['Perlin Noise', 'Source Luma']),
    f('strengthX', 'Strength X', -0.5, 0.5, 0.08, 0.001), f('strengthY', 'Strength Y', -0.5, 0.5, 0.04, 0.001),
    f('scale', 'Scale', 0.1, 40, 5, 0.1), f('speed', 'Speed', -5, 5, 0.5), f('audio', 'Audio Mod', 0, 2, 0),
  ], colors: [],
}, `
  vec2 p = v_uv * vec2(u_res.x / u_res.y, 1.0) * u_scale + vec2(0.4, -0.7) * u_time * u_speed;
  vec2 field = u_driver < 0.5 ? vec2(perlin(p), perlin(p + 39.7))
      : vec2(luma(texture(u_src, mirrorB(p)).rgb) - 0.5);
  vec2 uv = v_uv + field * vec2(u_strengthX, u_strengthY) * (1.0 + u_audio * u_level);
  c = texture(u_tex, mirrorB(uv)).rgb;
`, `
float grad(vec2 cell, vec2 offset) {
  float a = TAU * hash12(cell + 19.74);
  return dot(vec2(cos(a), sin(a)), offset);
}
float perlin(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 w = f*f*f*(f*(f*6.0 - 15.0) + 10.0);
  vec2 a = vec2(1.0, 0.0);
  return mix(mix(grad(i, f), grad(i+a, f-a), w.x),
             mix(grad(i+a.yx, f-a.yx), grad(i+1.0, f-1.0), w.x), w.y);
}`);
