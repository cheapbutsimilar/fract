import { colorKeys, hypnoticSchema, type HypnoticOptions } from '../../state/media';
import { compile, hexToRgb, makeTexture } from '../gl';
import { HEAD } from '../glsl';
import { VS_FULL } from '../shaders';

// A logarithmic polar lattice. Tile identity repeats every four rings, including
// stagger, palette, bevel and noise. Both winding counts close at phase = 1.
const fragment =
  HEAD +
  /* glsl */ `
uniform vec2 resolution, center;
uniform float phase, tiles, twist, mirrorCount, spin, zoomSpeed, tempo, depth, variety, gap;
uniform float lightAngle, gloss, relief, fog, blend;
uniform int motif, photoMode;
uniform vec3 palette[4], glowColor, gapColor, coreColor;
uniform sampler2D photo;
const float tau = 6.28318530718;
float winding(float speed) {
  float cycles = round(speed);
  return cycles * phase + (speed - cycles) * sin(phase*tau) * 0.32;
}
float noiseAt(vec2 tile) {
  vec3 q = fract(tile.xyx * vec3(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y)*q.z);
}
void main() {
  vec2 uv = vec2(v_uv.x, 1.0-v_uv.y);
  vec2 p = (uv-center)*resolution / min(resolution.x, resolution.y);
  float r = max(length(p), .0001);
  float theta = atan(p.y, p.x+.000001);
  float angle = theta/tau + winding(spin*tempo);
  if (mirrorCount > 0.) angle = abs(fract(angle * mirrorCount + .5) - .5) / mirrorCount;
  float logR = log(r);
  float row = logR * (2.4 + depth*3.8) - 4.0*winding(zoomSpeed*tempo);
  float col = (angle + twist*logR/tau)*tiles;
  if (motif == 4) col += .33*sin(row*tau*.5);
  float ring = floor(row);
  if (motif == 0 || motif == 1 || motif == 3 || motif == 6 || motif == 9)
    col += .5 * mod(ring,2.);
  vec2 q = 2.*fract(vec2(col,row))-1.;
  // Borrow the adjacent row's hexagon at each diagonal corner.
  if (motif == 1 && abs(q.x) + 1.5*abs(q.y) > 2.) {
    ring += sign(q.y);
    col -= .5*sign(q.x);
    q = vec2(q.x-sign(q.x), q.y-2.*sign(q.y));
  }
  vec2 id = vec2(mod(floor(col),tiles),mod(ring,4.));
  float rnd = noiseAt(id);
  float index = mod(id.x + id.y + floor(variety*3.*rnd), 4.);
  vec2 a = abs(q);
  float d = max(a.x,a.y);
  float h = 1.-d;
  if (motif == 0) {
    h = 1. - max(abs(q.x+q.y*.34), abs(q.y-q.x*.34))*.8;
    h += .24 * abs(q.x-q.y);
  } else if (motif == 1) {
    d = max(a.x, .5*a.x+.75*a.y);
    h = 1. - pow(d, 4.);
  } else if (motif == 2) {
    d = length(max(a-.72,0.)) + min(d,.72);
    h = sqrt(max(0.,1.-d*d));
  } else if (motif == 3) {
    d = length(vec2(q.x,q.y*.74+.26));
    h = 1.-d*d+.3*q.y;
  } else if (motif == 4) {
    d = a.x;
    h = cos(q.x*1.57);
    index = mod(id.x,4.);
  } else if (motif == 5) {
    index = mod(id.x+id.y,2.);
    h = .5;
  } else if (motif == 6) {
    d = length(q * vec2(1.22,1.)) + .16*cos(5.*atan(q.y,q.x+.00001));
    h = 1.-d+.38*sin(d*6.);
  } else if (motif == 7) {
    d = abs(length(q)-.66)*3.;
    h = sqrt(max(0.,1.-d*d));
  } else if (motif == 8) {
    bool over = mod(id.x+id.y,2.) < .5;
    d = over ? a.x : a.y;
    h = cos(d*1.57) * (1.-.34*pow(over ? a.y : a.x,2.));
    index = over ? 1. : 3.;
  } else if (motif == 9) {
    d = a.x + a.y*.55;
    h = 1. - d + .6*abs(q.x-.32*q.y);
  }
  float aa = clamp(fwidth(d),.003,.18);
  float edge = (1.-gap*.86)-d;
  float mask = gap == 0. && motif == 5 ? 1. : smoothstep(-aa,aa,edge);
  float bevel = smoothstep(-.04,.14,edge);
  float height = h*.72 + bevel*.32;
  vec2 normalXY = vec2(dFdx(height),dFdy(height)) * r * min(resolution.x,resolution.y) * .105;
  vec3 normal = normalize(vec3(-normalXY*relief,1.));
  vec3 light = normalize(vec3(cos(lightAngle),sin(lightAngle),.84));
  float diffuse = max(0.,dot(light,normal));
  float spec = pow(max(0.,dot(normal,normalize(light+vec3(0.,0.,1.)))),14.);
  vec3 base = palette[int(index)];
  vec3 tile = base * mix(1.,.53+.74*diffuse, min(1.,relief));
  tile *= 1.+variety*(rnd-.5)*.6;
  tile += gloss*(spec*vec3(1.,.94,1.) + .46*glowColor*pow(1.-bevel,3.));
  vec3 color = mix(gapColor, tile, mask);
  color += glowColor*gloss*.15*exp(-abs(edge)*11.);
  color = mix(color,coreColor,(1.-smoothstep(.004,.19,r))*fog);
  if (photoMode > 0) {
    float portal = 1.-smoothstep(.12,.16,r);
    float visible = photoMode == 1 ? 1.-mask : photoMode == 2 ? portal :
      photoMode == 3 ? max(1.-mask,portal) : 1.;
    vec4 sampleColor = texture(photo, uv);
    color = mix(color,sampleColor.rgb,visible*blend*sampleColor.a);
  }
  o = vec4(color,1.);
}`;

export function createHypnotic(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, alpha: false, antialias: false });
  if (!gl) throw new Error('WebGL2 unavailable');
  const { prog, u } = compile(gl, VS_FULL, fragment, 'Hypnotic source');
  const texture = makeTexture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  let uploaded: HTMLCanvasElement | null = null;
  return (p: HypnoticOptions, phase: number, input: HTMLCanvasElement | null) => {
    if (gl.isContextLost()) throw new Error('WebGL context lost');
    gl.useProgram(prog);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (input && uploaded !== input && p.photo !== 'Hidden') {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
      uploaded = input;
    }
    gl.uniform2f(u('resolution'), canvas.width, canvas.height);
    gl.uniform2f(u('center'), p.centerX, p.centerY);
    gl.uniform1f(u('phase'), phase);
    for (const key of [
      'tiles',
      'twist',
      'spin',
      'zoomSpeed',
      'tempo',
      'depth',
      'variety',
      'gap',
      'gloss',
      'relief',
      'blend',
    ] as const)
      gl.uniform1f(u(key), p[key]);
    gl.uniform1f(u('mirrorCount'), p.mirror);
    gl.uniform1f(u('fog'), p.coreFog);
    gl.uniform1f(u('lightAngle'), (p.lightAngle * Math.PI) / 180);
    gl.uniform1i(u('motif'), hypnoticSchema.shape.motif.options.indexOf(p.motif));
    gl.uniform1i(u('photoMode'), input ? hypnoticSchema.shape.photo.options.indexOf(p.photo) : 0);
    colorKeys.forEach((key, i) => gl.uniform3f(u(i < 4 ? 'palette[' + i + ']' : key), ...hexToRgb(p[key])));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
