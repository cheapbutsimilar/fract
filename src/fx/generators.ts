import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';

const blend = sel('blend', 'Source Blend', ['Normal', 'Screen', 'Add', 'Multiply']);
const timing = [
  sel('timing', 'Animation', ['Timeline', 'Manual / LFO']),
  f('progress', 'Progress', 0, 1, 0),
  f('speed', 'Speed', 0, 4, 1),
];

// The normal pass replaces the input. Other modes and masks use the same upstream texture as effects.
const SOURCE = `${FX}
uniform float u_blend, u_speed;
vec4 composite(vec3 rgb) {
  vec3 base = texture(u_tex, v_uv).rgb;
  if (u_blend == 1.0) rgb = 1.0 - (1.0-base)*(1.0-rgb);
  if (u_blend == 2.0) rgb = min(base+rgb, vec3(1.0));
  if (u_blend == 3.0) rgb *= base;
  return vec4(mix(base, rgb, u_mix), 1.0);
}
`;

// Analytic gradient of the three simplex kernels, rotated by 90° for divergence-free flow.
// This avoids finite differences (four more noise evaluations per fragment).
const CURL = `
vec2 kernel(vec2 p, vec2 cell) {
  float a = 6.2831853 * fract(52.982 * fract(dot(cell, vec2(.06711056, .00583715))));
  vec2 g = vec2(cos(a), sin(a));
  float w = max(0.5 - dot(p,p), 0.0);
  return w*w*w * (w*g - 8.0*p*dot(g,p));
}
vec2 curl(vec2 p) {
  const float F = .366025404, G = .211324865;
  vec2 i = floor(p + (p.x+p.y)*F);
  vec2 a = p - i + (i.x+i.y)*G;
  vec2 j = a.x > a.y ? vec2(1,0) : vec2(0,1);
  vec2 d = kernel(a,i) + kernel(a-j+G,i+j) + kernel(a-1.0+2.0*G,i+1.0);
  return 14.0 * vec2(d.y,-d.x);
}
`;

export const mesh: FxModule = {
  def: {
    kind: 'gen-mesh', cat: 'generator', label: 'Mesh Gradient',
    blurb: '여러 색이 소용돌이치며 흐르는 그라디언트',
    params: [
      blend, sel('palette', 'Palette', ['Obsidian / Electric Blue', 'Lavender / Coral', 'Monochrome Slate', 'Custom']),
      f('speed', 'Speed', 0, 4, 0.8), f('scale', 'Scale', 0.25, 3, 1), f('warp', 'Warp', 0, 2, 0.72),
    ],
    colors: [col('deep', 'Custom · Deep', '#050713'), col('body', 'Custom · Body', '#182bff'),
      col('accent', 'Custom · Accent', '#42eaff'), col('light', 'Custom · Light', '#d6e7ff')],
  },
  source: { main: `${SOURCE}
${CURL}
uniform float u_scale, u_warp, u_palette;
uniform vec3 u_deep, u_body, u_accent, u_light;
float spot(vec2 p, vec2 center, float falloff) {
  vec2 d = p-center;
  return exp2(-falloff * dot(d,d));
}
void main() {
  float t = u_time * u_speed * .55;
  vec2 p = (v_uv-.5)*u_res/max(u_res.x,u_res.y) / u_scale;
  p += .21 * u_warp * curl(p*1.36 + vec2(.18*t, .21*sin(t)));
  p += .065 * u_warp * curl(p*2.4 - vec2(.24*t, .17*t));
  vec3 deep = u_deep, body = u_body, accent = u_accent, light = u_light;
  if (u_palette == 0.0) {
    deep = vec3(.009,.012,.045); body = vec3(.048,.11,1);
    accent = vec3(.04,.68,1); light = vec3(.81,.91,1);
  } else if (u_palette == 1.0) {
    deep = vec3(.27,.15,.46); body = vec3(.68,.56,1);
    accent = vec3(1,.32,.29); light = vec3(1,.85,.71);
  } else if (u_palette == 2.0) {
    deep = vec3(.024); body = vec3(.32); accent = vec3(.64); light = vec3(.98);
  }
  vec2 a = .26*vec2(cos(t),sin(t*.73));
  vec2 b = .27*vec2(sin(t*.81-1.1),cos(t*1.1));
  vec2 c = .18*vec2(sin(t*1.17),cos(t*.89+2.5));
  vec3 rgb = mix(deep,body, min(1.,spot(p,a,11.)+.95*spot(p,b,17.)));
  rgb = mix(rgb,accent,spot(p,c,30.));
  rgb = mix(rgb,deep,.96*spot(p,-a,25.));
  rgb = mix(rgb,light,spot(p,mix(b,c,.62),86.));
  o = composite(rgb);
}` },
};

export const MAX_PARTICLES = 40000;
const shapes = ['Sphere', 'Torus', 'Text Glyphs', 'SVG / Alpha'];
export const particles: FxModule = {
  def: {
    kind: 'gen-particles', cat: 'generator', label: 'Particle Morph',
    blurb: '입자가 도형과 글자, 투명 이미지의 윤곽 사이를 이동합니다',
    text: { label: 'Particle Text', def: 'FRACT' },
    params: [
      blend, sel('from', 'Start Shape', shapes), sel('to', 'End Shape', shapes, 2), ...timing,
      f('count', 'Particles', 10000, MAX_PARTICLES, 24000, 1000),
      f('size', 'Point Size', 0.5, 6, 2.1, 0.1, 'px'),
      f('turbulence', 'Curl Turbulence', 0, 2, 0.72), f('dof', 'Depth of Field', 0, 2, 0.8),
    ],
    colors: [col('near', 'Near', '#cefaff'), col('far', 'Far', '#4252ff'), col('paper', 'Paper', '#040510')],
  },
  source: { main: `${SOURCE}
uniform sampler2D u_generated;
uniform vec3 u_paper;
void main() {
  o = composite(min(vec3(1), u_paper + texture(u_generated,v_uv).rgb));
}` },
};

// Each ID has a stable pair of destinations. All animation is evaluated from absolute time.
export const POINT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_text;
layout(location=1) in vec2 a_image;
uniform float u_from, u_to, u_speed, u_time, u_progress, u_timing, u_size, u_turbulence, u_dof;
uniform vec2 u_res;
uniform vec3 u_near, u_far;
out vec3 radiance;
${CURL}
float rand(uint n) {
  n ^= n >> 16u; n *= 0x7feb352du; n ^= n >> 15u; n *= 0x846ca68bu; n ^= n >> 16u;
  return float(n & 0xffffffu) / 16777216.;
}
vec3 shape(float kind, float a, float v, float t) {
  if (kind >= 2.) {
    vec2 p = kind == 2. ? a_text : a_image;
    return vec3(p, (v-.5)*.08);
  }
  a += .32*t;
  float y = v*2.-1.;
  float r = sqrt(max(0.,1.-y*y));
  vec3 p = .77*vec3(r*cos(a),y,r*sin(a));
  if (kind == 1.) {
    float b = v*6.2831853;
    float radius = .61+.215*cos(b);
    p = vec3(radius*cos(a), radius*sin(a), .215*sin(b));
    float k = .95+.38*sin(.5*t);
    p.yz = mat2(cos(k),sin(k),-sin(k),cos(k))*p.yz;
  }
  p.xy *= min(u_res.x,u_res.y)/u_res;
  return p;
}
void main() {
  uint id = uint(gl_VertexID)*3u;
  float a = rand(id)*6.2831853, v = rand(id+1u), seed = rand(id+2u);
  float t = u_time*u_speed;
  float cycle = .5-.5*cos(.78539816*t);
  float phase = u_timing > .5 ? u_progress : clamp(cycle+u_progress,0.,1.);
  float m = smoothstep(.07,.93,phase);
  vec3 p = mix(shape(u_from,a,v,t), shape(u_to,a,v,t), m);
  vec2 field = p.xy*u_res/min(u_res.x,u_res.y);
  vec2 flow = curl(field*1.6 + vec2(.23*t+p.z,.13*t+seed*.34));
  float scatter = 4.*m*(1.-m);
  p.xy += flow * u_turbulence * (.024 + .47*scatter) * min(u_res.x,u_res.y)/u_res;
  p.z += scatter*(seed-.5);
  float blur = abs(p.z-.17)*u_dof;
  float diameter = u_size * (1.+blur*2.7) * (.7+.55*seed) * u_res.y/1080.;
  gl_PointSize = max(1., diameter);
  gl_Position = vec4(p.xy,0,1);
  float energy = min(1.,diameter*diameter)/(1.+blur*blur*12.);
  radiance = mix(u_far,u_near,smoothstep(-.68,.52,p.z+.24*seed))*energy;
}`;

export const POINT_FS = `#version 300 es
precision highp float;
in vec3 radiance;
out vec4 o;
void main() {
  vec2 q = gl_PointCoord*2.-1.;
  o = vec4(radiance * (1.-smoothstep(.04,1.,dot(q,q))),1.);
}`;

export const kineticType: FxModule = {
  def: {
    kind: 'gen-type', cat: 'generator', label: 'Kinetic Type',
    blurb: '산세리프와 세리프가 줄마다 시차를 두고 나타납니다',
    text: { label: 'Headline', def: 'FORM\nin motion\nFRACT' },
    params: [
      blend, ...timing, sel('pairing', 'Font Pairing', ['Sans / Serif', 'Serif / Sans', 'Sans Only']),
      f('stagger', 'Line Stagger', 0, 0.8, 0.44), f('overshoot', 'Overshoot', 0, 1, 0.56),
      f('scale', 'Scale', 0.2, 1.5, 1), sel('wipe', 'Mask Wipe', ['Up', 'Right']),
    ],
    colors: [col('ink', 'Ink', '#171719'), col('accent', 'Accent', '#fa4025'), col('paper', 'Paper', '#f5f2e9')],
  },
  source: { main: `${SOURCE}
uniform sampler2D u_generated;
uniform float u_lines, u_progress, u_timing, u_stagger, u_overshoot, u_scale, u_wipe;
uniform vec3 u_ink, u_accent, u_paper;
void main() {
  float t = fract(u_time*u_speed/5. + .22);
  float cycle = smoothstep(0.,.49,t)*(1.-smoothstep(.79,1.,t));
  float phase = u_timing > .5 ? u_progress : min(1.,cycle+u_progress);
  vec2 uv = (vec2(v_uv.x,1.-v_uv.y)-.5)/u_scale+.5;
  float row = (uv.y-.06)/.88*u_lines;
  float i = floor(row);
  float delay = u_stagger*i/max(1.,u_lines-1.);
  float k = clamp((phase-delay)/(1.-u_stagger*step(1.5,u_lines)),0.,1.);
  float b = k-1.;
  float ease = 1.+b*b*((1.+3.8*u_overshoot)*b+3.8*u_overshoot);
  float zoom = .61+.39*ease;
  vec2 local = vec2(uv.x,fract(row));
  float edge = u_wipe > .5 ? local.x : 1.-local.y;
  float coverage = smoothstep(edge,edge+.005,k*1.005);
  vec2 q = (local-vec2(.06,.5))/zoom+vec2(.06,.5);
  q.y -= (1.-ease)*.42;
  float ink = texture(u_generated,vec2(q.x,1.-(i+q.y)/u_lines)).a;
  if (i < 0. || i >= u_lines || q.y < 0. || q.y > 1.) ink = 0.;
  o = composite(mix(u_paper, mod(i,2.) < 1. ? u_ink : u_accent, ink*coverage));
}` },
};
