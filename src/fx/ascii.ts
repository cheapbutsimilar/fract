// ASCII / Glyph Matrix — 셀 밝기를 5x7 비트맵 글리프로 치환. 글리프는 셰이더 안 정수 비트맵(외부 텍스처 없음).
import { FX } from '../engine/glsl';
import { col, f, sel, tog, type FxModule } from './params';
import { ALPHANUM, LIB_A, glyphArray, patternGlyph, type Glyph } from './libA';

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

const ALL = [...RAMP, ...BLOCKS, ...BINARY, ...MATRIX, ...ALPHANUM];
const OFF_BLOCKS = RAMP.length;
const OFF_BIN = OFF_BLOCKS + BLOCKS.length;
const OFF_MAT = OFF_BIN + BINARY.length;
const OFF_ALPHA = OFF_MAT + MATRIX.length;

const MAIN = `${FX}
${LIB_A}
uniform float u_charset;
uniform float u_colorMode;
uniform float u_cell;
uniform float u_threshold;
uniform float u_padding;
uniform float u_noiseAmt;
uniform float u_noiseSpeed;
uniform float u_contrast;
uniform float u_bright;
uniform float u_gamma;
uniform float u_invert;
uniform float u_edges;
uniform float u_autolevel;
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

// 자동 레벨 — 엔진이 분석한 휘도 2~98% 구간을 0..1 로 펴 준다(어둡거나 바랜 소스도 또렷하게)
float autoLevel(float v) {
  return u_autoHi > u_autoLo + 0.05 ? clamp((v - u_autoLo) / (u_autoHi - u_autoLo), 0.0, 1.0) : v;
}

// 셀/도트 밝기 → 톤(자동 레벨 · 대비 · 감마 · 반전 · 오디오 펄스)
float cellLevel(vec3 c) {
  float v = luma(c);
  if (u_autolevel > 0.5) v = autoLevel(v);
  v = tone(v, u_contrast, u_bright, u_gamma);
  v = mix(v, 1.0 - v, u_invert);
  return clamp(v + (u_bass * 0.6 + u_react * 0.4) * u_pulse * 0.3, 0.0, 1.0);
}

// 윤곽선 강조: 셀 폭만큼 떨어진 이웃과의 루마 차이(소벨 근사)
float edgeAt(vec2 cuv, vec2 stepPx) {
  if (u_edges < 1.0) return 0.0;
  float lL = luma(texture(u_tex, cuv - vec2(stepPx.x, 0.0)).rgb);
  float lR = luma(texture(u_tex, cuv + vec2(stepPx.x, 0.0)).rgb);
  float lD = luma(texture(u_tex, cuv - vec2(0.0, stepPx.y)).rgb);
  float lU = luma(texture(u_tex, cuv + vec2(0.0, stepPx.y)).rgb);
  return clamp(length(vec2(lR - lL, lU - lD)) * 1.5, 0.0, 1.0);
}

// 점자 2x4 도트 순서 — 중간 톤이 고르게 퍼지도록 0..7 베이어 배열
int dotOrder(int dx, int dy) {
  int base = dy == 0 ? 0 : dy == 1 ? 6 : dy == 2 ? 1 : 7;
  return base + dx * ((dy - 2 * (dy / 2)) == 0 ? 4 : -4);
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  int cs = int(u_charset + 0.5);
  int cm = int(u_colorMode + 0.5);
  bool braille = cs == 4;
  // ASCII 셀은 6x8 문자 격자(5x7 글리프 + 1px 간격), 점자는 2x4 도트라 셀 비율이 다르다.
  float cw = max(u_cell * u_px * (braille ? 0.5 : 1.0), braille ? 1.5 : 3.0);
  vec2 csz = braille ? vec2(cw * 2.0, cw * 4.0) : vec2(cw, cw * 8.0 / 6.0);
  vec2 fc = v_uv * u_res;
  vec2 cell = floor(fc / csz);
  vec2 local = fract(fc / csz);
  vec2 cuv = (cell + 0.5) * csz / u_res;
  vec2 q = csz * 0.25 / u_res;
  vec3 cc = (texture(u_tex, cuv + vec2(-q.x, -q.y)).rgb + texture(u_tex, cuv + vec2(q.x, -q.y)).rgb +
             texture(u_tex, cuv + vec2(-q.x, q.y)).rgb + texture(u_tex, cuv + vec2(q.x, q.y)).rgb) * 0.25;

  float e = edgeAt(cuv, csz / u_res) * (u_edges * 0.01);
  float toneLevel = cellLevel(cc);
  float l = clamp(toneLevel + e * 0.9, 0.0, 1.0);

  // 암부 컷오프 — 원본 휘도로 판단한다. Auto Levels·대비가 어두운 셀을 밝히더라도
  // 검은 배경이 글리프로 메워지지 않게, 컷오프 아래 셀은 아무것도 그리지 않고 원본을 남긴다.
  float raw = luma(cc);
  if (u_threshold > 0.0 && raw < u_threshold) {
    o = vec4(base, 1.0);
    return;
  }

  // 셀별로 독립된 샘플·유지 노이즈 — 같은 톤 안에서도 글리프가 흩어져 성기게 남는다
  float density = l;
  if (u_noiseAmt > 0.0) {
    float tick = floor(u_time * u_noiseSpeed + hash12(cell + 91.71));
    vec2 seed = cell + tick * vec2(13.17, 7.31);
    float keep = smoothstep(u_threshold + 0.08, 1.0, l);
    if (hash12(seed + 31.8) < u_noiseAmt * (1.0 - keep)) {
      o = vec4(base, 1.0);
      return;
    }
    density = clamp(l + (hash12(seed + 4.51) * 2.0 - 1.0) * u_noiseAmt * 0.24, 0.0, 1.0);
  }
  local = (local - 0.5) / max(0.1, 1.0 - u_padding) + 0.5;
  bool margin = any(lessThan(local, vec2(0.0))) || any(greaterThanEqual(local, vec2(1.0)));

  // 매트릭스 레인: 열마다 다른 속도로 내려오는 헤드 + 꼬리 감쇠
  float colH = hash12(vec2(cell.x, 17.0));
  float head = fract(u_time * (0.12 + colH * 0.3) + hash12(vec2(cell.x, 3.0)));
  float yTop = 1.0 - cuv.y;
  float behind = fract(head - yTop);
  float trail = exp(-behind * 5.0) * 1.25;
  float headGlow = smoothstep(0.035, 0.0, behind);
  float rainK = mix(1.0, trail + headGlow, u_rain);

  float inten = 1.0;
  float on = 0.0;
  if (margin) {
    // 셀 여백 — 글리프 주변을 비워 성기게 보이게 한다(원본 위에 아무것도 안 그린다)
    on = 0.0;
  } else if (braille) {
    // 점자: 이 픽셀이 속한 2x4 도트의 밝기만 보고 그 도트를 켜고 끈다 → 도트가 또렷한 정사각형으로 남는다
    int dx = int(floor(local.x * 2.0));
    int dy = 3 - int(floor(local.y * 4.0));
    vec2 dotUv = (cell + vec2((float(dx) + 0.5) * 0.5, 1.0 - (float(dy) + 0.5) * 0.25)) * csz / u_res;
    float dl = clamp(cellLevel(texture(u_tex, dotUv).rgb) + e * 0.9, 0.0, 1.0);
    float thr = (float(dotOrder(dx, dy)) + 0.5) / 8.0;
    on = step(thr, dl + (density - l));
    inten = smoothstep(0.02, 0.18, dl);
  } else {
    int g = 0;
    bool full = false;
    if (cs == 0) {
      g = int(floor(density * float(${OFF_BLOCKS} - 1) + 0.5));
    } else if (cs == 1) {
      g = ${OFF_BLOCKS} + int(floor(density * 4.0 + 0.5));
      full = true;
    } else if (cs == 5) {
      // 영숫자 — 어두운 셀은 띄움·마침표 쪽, 밝은 셀은 0·8 쪽으로 간다(큰 글리프가 명부에만)
      g = ${OFF_ALPHA} + int(floor(density * float(${ALPHANUM.length - 1}) + 0.5));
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
      // 셀 여백을 쓰는 모드는 글리프 비트맵을 셀 안쪽에 놓고 주변은 띄운다
      float center = cs == 5 || u_padding > 0.0 ? 0.5 : 0.0;
      gx = int(floor(local.x * 6.0 - center));
      gy = int(floor((1.0 - local.y) * 8.0 - center));
    }
    on = glyphBit(g, gx, gy);
  }

  // 셀 여백(Alphanum) 모드: 글리프 픽셀이 아닌 곳은 원본을 그대로 남긴다 — 종이(검은 판)를 깔면
  // mix 0.84에서 화면 전체가 검은 격자로 덮여 어두운 배경이 막힌다.
  bool spaced = cs == 5 || u_padding > 0.0;
  if (spaced && on < 0.5) {
    o = vec4(base, 1.0);
    return;
  }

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
  // 윤곽선은 글리프·도트 격자 위에 잉크를 더해 실루엣을 살린다
  float a = clamp(on * inten * rainK + e * 0.45 * (spaced ? on : 1.0), 0.0, 1.6);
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
      sel('charset', 'Charset', ['ASCII Ramp', 'Blocks', 'Binary 0/1', 'Matrix Glyph', 'Braille (⣿⠿⠇⠃)', 'Alphanum']),
      sel('colorMode', 'Color', ['Source Color', 'Mono Ink', 'Matrix Green']),
      f('cell', 'Cell Size', 4, 48, 11, 0.5, 'px'),
      // 암부 컷오프는 원본 휘도로 판단해 Auto Levels 로도 어두운 셀이 살아나지 않게 한다
      f('threshold', 'Black Cutoff', 0, 1, 0),
      f('padding', 'Cell Padding', 0, 0.6, 0),
      f('noiseAmt', 'Noise Amount', 0, 1, 0),
      f('noiseSpeed', 'Noise Speed', 0, 30, 2.5, 0.1, 'Hz'),
      f('contrast', 'Contrast', 0.5, 3, 1.1),
      f('bright', 'Brightness', -0.5, 0.5, -0.2),
      f('gamma', 'Gamma', 0.4, 2.5, 0.92),
      f('invert', 'Invert', 0, 1, 0),
      f('edges', 'Trace Edges', 0, 100, 0, 1, '%'),
      tog('autolevel', 'Auto Levels', 1),
      f('rain', 'Matrix Rain', 0, 1, 0),
      f('backdrop', 'Backdrop', 0, 1, 0.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.35),
    ],
    colors: [col('ink', 'Ink', '#eef3e4'), col('paper', 'Paper', '#07080a')],
  },
  source: { main: MAIN },
};
