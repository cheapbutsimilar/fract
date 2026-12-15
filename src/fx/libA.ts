// fxA 이펙트(ascii·halftone·dither·pixelsort·mosh·glass·chroma) 공용 GLSL 조각과 글리프 비트맵 패커.

/** 2D 회전 / HSV 키 등 자주 쓰는 GLSL 헬퍼 (FX 헤더 뒤에 붙인다) */
export const LIB_A = /* glsl */ `
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = c.g < c.b ? vec4(c.bg, K.wz) : vec4(c.gb, K.xy);
  vec4 q = c.r < p.x ? vec4(p.xyw, c.r) : vec4(c.r, p.yzx);
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
// 대비·밝기·감마를 한 번에 (값은 0..1 로 클램프)
float tone(float l, float contrast, float bright, float gam) {
  return pow(clamp((l - 0.5) * contrast + 0.5 + bright, 0.0, 1.0), max(gam, 0.05));
}
vec3 toneRGB(vec3 c, float contrast, float bright) {
  return clamp((c - 0.5) * contrast + 0.5 + bright, 0.0, 1.0);
}
`;

/** 5x7 글리프 하나 = 7줄 문자열('#' = 잉크). 위 4줄 → x, 아래 3줄 → y 비트로 패킹 */
export type Glyph = readonly [string, string, string, string, string, string, string];

export function packGlyph(rows: Glyph): [number, number] {
  let a = 0;
  let b = 0;
  rows.forEach((row, y) => {
    for (let x = 0; x < 5; x++) {
      if (row[x] !== '#') continue;
      if (y < 4) a |= 1 << (y * 5 + x);
      else b |= 1 << ((y - 4) * 5 + x);
    }
  });
  return [a, b];
}

/** GLSL const ivec2 배열 선언 문자열 */
export function glyphArray(name: string, glyphs: readonly Glyph[]): string {
  const items = glyphs.map((g) => {
    const [a, b] = packGlyph(g);
    return `ivec2(${a}, ${b})`;
  });
  return `const ivec2 ${name}[${glyphs.length}] = ivec2[${glyphs.length}](\n  ${items.join(',\n  ')}\n);`;
}

/** 패턴 함수로 5x7 글리프 생성 (블록 셰이드용) */
export function patternGlyph(on: (x: number, y: number) => boolean): Glyph {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    let r = '';
    for (let x = 0; x < 5; x++) r += on(x, y) ? '#' : '.';
    rows.push(r);
  }
  return rows as unknown as Glyph;
}

/** 5×7 terminal ramp. Each row is a five-bit mask, most significant bit on the left.
 * Group by visual weight so neighbouring noise samples stay in the same tonal family. */
export const ALPHANUM = [
  [0, 0, 0, 0, 0, 0, 0],        // space
  [0, 0, 0, 0, 0, 0, 4],        // .
  [0, 0, 0, 0, 0, 4, 8],        // ,
  [0, 0, 4, 0, 0, 4, 0],        // :
  [0, 0, 0, 14, 0, 0, 0],       // -
  [0, 0, 4, 0, 0, 4, 8],        // ;
  [0, 0, 0, 0, 0, 0, 31],       // _
  [4, 4, 4, 4, 4, 0, 4],        // !
  [0, 0, 15, 0, 15, 0, 0],      // =
  [0, 4, 4, 31, 4, 4, 0],       // +
  [14, 17, 1, 2, 4, 0, 4],      // ?
  [0, 0, 14, 16, 16, 16, 14],   // c
  [0, 0, 14, 1, 15, 17, 15],    // a
  [16, 16, 30, 17, 17, 17, 30], // b
  [4, 12, 4, 4, 4, 4, 14],      // 1
  [31, 1, 2, 4, 8, 8, 8],       // 7
  [2, 6, 10, 18, 31, 2, 2],     // 4
  [14, 17, 1, 2, 4, 8, 31],     // 2
  [30, 1, 1, 14, 1, 1, 30],     // 3
  [31, 16, 16, 30, 1, 1, 30],   // 5
  [14, 17, 17, 15, 1, 2, 12],   // 9
  [6, 8, 16, 30, 17, 17, 14],   // 6
  [14, 17, 17, 14, 17, 17, 14], // 8
  [14, 17, 19, 21, 25, 17, 14], // 0
].map(rows => patternGlyph((x, y) => !!(rows[y] & (16 >> x))));
