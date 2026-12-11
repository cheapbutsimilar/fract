// ASCII / Glyph Matrix — 셀 밝기를 5x7 비트맵 글리프로 치환. 글리프는 셰이더 안 정수 비트맵(외부 텍스처 없음).
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_A, glyphArray, patternGlyph, type Glyph } from './libA';

// 밀도 순 램프 " .:-=+*#%@"
const RAMP: Glyph[] = [
  ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
  ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  ['.....', '#.#.#', '.###.', '#####', '.###.', '#.#.#', '.....'],
  ['.#.#.', '.#.#.', '#####', '.#.#.', '#####', '.#.#.', '.#.#.'],
  ['##..#', '##..#', '...#.', '..#..', '.#...', '#..##', '#..##'],
  ['.###.', '#...#', '#.###', '#.#.#', '#.###', '#....', '.####'],
];

// 블록 셰이드 ' ░▒▓█'
const BLOCKS: Glyph[] = [
  patternGlyph(() => false),
  patternGlyph((x, y) => (x + 2 * y) % 4 === 0),
  patternGlyph((x, y) => (x + y) % 2 === 0),
  patternGlyph((x, y) => (x + 2 * y) % 4 !== 0),
  patternGlyph(() => true),
];

const BINARY: Glyph[] = [
  ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
];

// 가타카나 풍 기호 (매트릭스 레인)
const MATRIX: Glyph[] = [
  ['#####', '....#', '..##.', '..#..', '..#..', '.#...', '#....'],
  ['....#', '...#.', '..##.', '.#.#.', '#..#.', '...#.', '...#.'],
  ['..#..', '#####', '#...#', '....#', '...#.', '..#..', '##...'],
  ['.....', '#####', '..#..', '..#..', '..#..', '..#..', '#####'],
  ['...#.', '#####', '...#.', '..##.', '.#.#.', '#..#.', '..##.'],
  ['.#...', '#####', '.#..#', '.#..#', '.#..#', '#...#', '#..#.'],
  ['..#..', '#####', '..#..', '#####', '..#..', '..#..', '..#..'],
  ['.#...', '.####', '#...#', '....#', '...#.', '..#..', '##...'],
  ['#....', '.#..#', '#...#', '.#..#', '....#', '...#.', '###..'],
  ['#.#.#', '#.#.#', '#...#', '....#', '...#.', '..#..', '##...'],
  ['#..#.', '#..#.', '#..#.', '#..#.', '...#.', '..#..', '.#...'],
  ['###..', '...##', '.....', '###..', '...##', '.....', '####.'],
];

const ALL = [...RAMP, ...BLOCKS, ...BINARY, ...MATRIX];
const OFF_BLOCKS = RAMP.length;
const OFF_BIN = OFF_BLOCKS + BLOCKS.length;
const OFF_MAT = OFF_BIN + BINARY.length;

const MAIN = `${FX}
${LIB_A}
uniform float u_charset;
uniform float u_colorMode;
uniform float u_cell;
uniform float u_contrast;
uniform float u_bright;
uniform float u_gamma;
uniform float u_invert;
uniform float u_rain;
uniform float u_backdrop;
uniform float u_pulse;
uniform vec3 u_ink;
uniform vec3 u_paper;
${glyphArray('GLYPHS', ALL)}

// 글리프 g 의 (x, y-from-top) 비트
float glyphBit(int g, int x, int y) {
  if (x < 0 || x > 4 || y < 0 || y > 6) return 0.0;
  ivec2 b = GLYPHS[g];
  int bits = y < 4 ? (b.x >> (y * 5 + x)) : (b.y >> ((y - 4) * 5 + x));
  return float(bits & 1);
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  int cs = int(u_charset + 0.5);
  int cm = int(u_colorMode + 0.5);
  // 셀: 6x8 문자 격자(5x7 글리프 + 1px 간격) 비율
  float cw = max(u_cell * u_px, 3.0);
  vec2 csz = vec2(cw, cw * 8.0 / 6.0);
  vec2 fc = v_uv * u_res;
  vec2 cell = floor(fc / csz);
  vec2 local = fract(fc / csz);
  vec2 cuv = (cell + 0.5) * csz / u_res;
  vec2 q = csz * 0.25 / u_res;
  vec3 cc = (texture(u_tex, cuv + vec2(-q.x, -q.y)).rgb + texture(u_tex, cuv + vec2(q.x, -q.y)).rgb +
             texture(u_tex, cuv + vec2(-q.x, q.y)).rgb + texture(u_tex, cuv + vec2(q.x, q.y)).rgb) * 0.25;

  float l = tone(luma(cc), u_contrast, u_bright, u_gamma);
  l = mix(l, 1.0 - l, u_invert);
  l = clamp(l + (u_bass * 0.6 + u_react * 0.4) * u_pulse * 0.3, 0.0, 1.0);

  // 매트릭스 레인: 열마다 다른 속도로 내려오는 헤드 + 꼬리 감쇠
  float colH = hash12(vec2(cell.x, 17.0));
  float head = fract(u_time * (0.12 + colH * 0.3) + hash12(vec2(cell.x, 3.0)));
  float yTop = 1.0 - cuv.y;
  float behind = fract(head - yTop);
  float trail = exp(-behind * 5.0) * 1.25;
  float headGlow = smoothstep(0.035, 0.0, behind);
  float rainK = mix(1.0, trail + headGlow, u_rain);

  int g;
  float inten = 1.0;
  bool full = false;
  if (cs == 0) {
    g = int(floor(l * float(${OFF_BLOCKS} - 1) + 0.5));
  } else if (cs == 1) {
    g = ${OFF_BLOCKS} + int(floor(l * 4.0 + 0.5));
    full = true;
  } else if (cs == 2) {
    float flick = floor(u_time * (1.0 + hash12(cell + 9.1) * 3.0) * (0.3 + u_rain));
    g = ${OFF_BIN} + int(hash12(cell + flick * 1.37) > 0.5);
    inten = smoothstep(0.04, 0.22, l) * (0.35 + 0.65 * l);
  } else {
    float rate = 1.5 + hash12(cell + 4.2) * 6.0;
    float flick = floor(u_time * rate);
    g = ${OFF_MAT} + int(floor(hash12(cell * 1.31 + flick * 0.73) * ${MATRIX.length}.0)) % ${MATRIX.length};
    inten = smoothstep(0.04, 0.22, l) * (0.35 + 0.65 * l);
  }

  // 글리프 내 픽셀 좌표 (위에서부터)
  int gx, gy;
  if (full) {
    gx = int(floor(local.x * 5.0));
    gy = int(floor((1.0 - local.y) * 7.0));
  } else {
    gx = int(floor(local.x * 6.0));
    gy = int(floor((1.0 - local.y) * 8.0));
  }
  float on = glyphBit(g, gx, gy);

  vec3 ink;
  vec3 paper = u_paper;
  if (cm == 0) {
    float mx = max(max(cc.r, cc.g), cc.b);
    ink = mix(cc, cc / max(mx, 0.12), 0.55);
  } else if (cm == 1) {
    ink = u_ink;
  } else {
    paper = vec3(0.0, 0.025, 0.008);
    ink = mix(vec3(0.02, 0.32, 0.08), vec3(0.35, 1.0, 0.5), l);
    ink = mix(ink, vec3(0.85, 1.0, 0.9), headGlow * u_rain);
  }
  paper = mix(paper, cc * 0.3, u_backdrop);
  float a = clamp(on * inten * rainK, 0.0, 1.6);
  vec3 c = mix(paper, ink, min(a, 1.0)) + ink * max(a - 1.0, 0.0);
  o = vec4(mix(base, clamp(c, 0.0, 1.0), u_mix), 1.0);
}`;

export const ascii: FxModule = {
  def: {
    kind: 'ascii',
    label: 'ASCII / Glyph Matrix',
    blurb: '셀 밝기를 문자·블록·바이너리·매트릭스 글리프로',
    cat: 'print',
    params: [
      sel('charset', 'Charset', ['ASCII Ramp', 'Blocks', 'Binary 0/1', 'Matrix Glyph']),
      sel('colorMode', 'Color', ['Source Color', 'Mono Ink', 'Matrix Green']),
      f('cell', 'Cell Size', 4, 48, 11, 0.5, 'px'),
      f('contrast', 'Contrast', 0.5, 3, 1.35),
      f('bright', 'Brightness', -0.5, 0.5, 0.02),
      f('gamma', 'Gamma', 0.4, 2.5, 0.9),
      f('invert', 'Invert', 0, 1, 0),
      f('rain', 'Matrix Rain', 0, 1, 0),
      f('backdrop', 'Backdrop', 0, 1, 0.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.35),
    ],
    colors: [col('ink', 'Ink', '#eef3e4'), col('paper', 'Paper', '#07080a')],
  },
  source: { main: MAIN },
};
