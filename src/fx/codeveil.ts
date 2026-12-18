import { adjustment } from './adjustments';
import { ALPHANUM, glyphArray } from './libA';
import { f, sel } from './params';

export const codeveil = adjustment({
  kind: 'codeveil', label: 'Codeveil', cat: 'distort',
  blurb: '수평으로 찢어진 이미지 사이에 대시와 코드, 블록을 흩뿌립니다',
  params: [
    f('rows', 'Rows', 30, 320, 54, 1),
    f('scatter', 'Scatter', 0, 1, 0.29),
    f('tearLength', 'Tear Length', 0, 1, 0.48),
    f('coverage', 'Coverage', 0, 1, 0.36),
    sel('character', 'Character', ['Dashes', 'Code', 'Blocks'], 1),
    sel('colorMode', 'Color Treatment', ['Cyan Wire', 'Amber Log', 'Mixed', 'Mono'], 2),
  ],
  colors: [],
}, `
  float rows = floor(u_rows + 0.5);
  vec2 grid = vec2(v_uv.x, 1.0 - v_uv.y) * u_res * rows / u_res.y;
  grid.x *= 1.35;
  float row = floor(grid.y);
  float clock = floor(u_loop * 16.0);
  // 한 행의 같은 구간은 함께 움직인다. Scatter를 올리면 개별 셀이 떨어져 나온다.
  float jitter = hash12(vec2(row, 13.1));
  vec2 block = vec2(floor(grid.x / 12.0 + jitter), row);
  float group = hash12(block + floor(clock * 0.25));
  float pixel = hash12(floor(grid) + clock);
  float pick = hash12(floor(grid) + 5.2) < u_scatter ? pixel : group;
  if (pick < u_coverage) {
    float tear = (jitter - 0.5) * (0.12 + group * 0.5) * u_tearLength;
    vec2 uv = v_uv + vec2(tear, (pixel - 0.5) * u_scatter * 3.0 / rows);
    vec3 torn = texture(u_tex, mirrorB(uv)).rgb;
    vec2 xy = fract(grid);
    float glyph;
    if (u_character == 0.0) {
      glyph = step(abs(xy.y - 0.5), 0.09 + group * 0.18) * step(xy.x, 0.88);
    } else if (u_character == 1.0) {
      ivec2 cell = ivec2(floor(xy * vec2(6,8)));
      ivec2 bits = CODE[int(pixel * 16.0)];
      int line = cell.y < 4 ? bits.x : bits.y;
      glyph = cell.x < 5 && cell.y < 7 ? float((line >> (5 * (cell.y % 4) + cell.x)) & 1) : 0.0;
    } else {
      glyph = step(xy.y, 0.88) * (0.3 + 0.7 * group);
    }
    vec3 cyan = vec3(0.12, 1.0, 0.94), amber = vec3(1.0, 0.54, 0.1);
    vec3 ink = u_colorMode == 0.0 ? cyan : amber;
    if (u_colorMode == 2.0) ink = jitter < 0.62 ? cyan : amber;
    if (u_colorMode == 3.0) { ink = vec3(1.0); torn = vec3(luma(torn)); }
    c = mix(torn * (0.26 + 0.52 * group), ink * (0.42 + 0.8 * luma(torn) + 0.24 * pixel), glyph);
  }
`, glyphArray('CODE', ALPHANUM.slice(-16)));
