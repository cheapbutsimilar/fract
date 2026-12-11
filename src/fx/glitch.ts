// Block Glitch — 루프 스텝마다 시드가 바뀌는 블록 변위 + RGB 분리 + 스캔라인 찢김 + 색 뭉개기.
// 베이스(u_bass)가 치면 글리치 블록 비율이 순간적으로 치솟는다. 루프 위상만 쓰므로 루프 내보내기가 이음매 없다.
import { FX } from '../engine/glsl';
import { f, type FxModule } from './params';

const MAIN = `${FX}
uniform float u_block;
uniform float u_stretchB;
uniform float u_amount;
uniform float u_freq;
uniform float u_rgb;
uniform float u_tear;
uniform float u_crush;
uniform float u_speed;
uniform float u_burst;

float h2(vec2 p, float s) { return hash12(p + s * vec2(17.13, 41.71)); }

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 P = v_uv * u_res;
  float seed = floor(u_loop * max(floor(u_speed + 0.5), 1.0));
  float energy = clamp(u_freq + u_burst * (u_bass * 0.65 + u_react * 0.25), 0.0, 1.0);

  // 두 단계 블록(큰 블록 + 반쪽 서브블록)
  vec2 bs = max(u_block * u_px, 2.0) * vec2(u_stretchB, 1.0);
  vec2 c1 = floor(P / bs);
  vec2 c2 = floor(P / (bs * 0.5));
  float r1 = h2(c1, seed);
  float r2 = h2(c2 + 91.0, seed);
  bool g1 = r1 < energy * 0.55;
  bool g2 = r2 < energy * energy * 0.35;
  float hit = (g1 || g2) ? 1.0 : 0.0;
  vec2 cell = g2 ? c2 + 91.0 : c1;
  float ra = h2(cell, seed + 3.0);
  float rb = h2(cell, seed + 7.0);
  float rc = h2(cell, seed + 11.0);

  vec2 uv = v_uv;
  // 블록 변위: 주로 가로, 가끔 세로
  vec2 disp = vec2(ra - 0.5, (rb - 0.5) * step(0.8, rc) * 0.4) * u_amount * 0.3;
  uv += disp * hit;

  // 스캔라인 찢김: 얇은 가로 띠가 통째로 밀린다
  float lineH = max(3.0 * u_px, 1.0);
  float row = floor(P.y / lineH);
  float band = floor(P.y / (lineH * 9.0));
  float tb = h2(vec2(band, 5.0), seed);
  float tr = h2(vec2(row, 13.0), seed);
  float tearOn = step(tb, u_tear * (0.25 + energy * 0.5)) * step(0.35, tr);
  uv.x += (h2(vec2(band, 29.0), seed) - 0.5) * u_tear * 0.12 * tearOn;
  uv.x += sin(P.y * 0.045 / u_px + seed * 2.3) * u_tear * 0.0025;

  uv = 1.0 - abs(1.0 - mod(uv, 2.0));

  // RGB 분리: 글리치 블록에서 크게, 나머지는 은은하게
  float sp = u_rgb * (0.004 + 0.03 * max(hit, tearOn)) * (1.0 + u_bass * u_burst);
  vec2 sd = vec2(sp, sp * 0.25 * (rc - 0.5));
  vec3 col;
  col.r = texture(u_tex, uv + sd).r;
  col.g = texture(u_tex, uv).g;
  col.b = texture(u_tex, uv - sd).b;

  // 일부 블록은 블록 중심 색으로 납작하게(매크로블록)
  if (hit > 0.5 && rb > 0.72) {
    vec2 cuv = ((cell - (g2 ? 91.0 : 0.0)) + 0.5) * (g2 ? bs * 0.5 : bs) / u_res + disp;
    col = mix(col, texture(u_tex, 1.0 - abs(1.0 - mod(cuv, 2.0))).rgb, 0.85);
  }
  // 채널 스왑·반전
  if (hit > 0.5 && ra > 0.86) col = col.brg;
  if (hit > 0.5 && rc < 0.06) col = 1.0 - col;

  // 색 뭉개기(양자화): 글리치 영역은 강하게
  float crush = u_crush * mix(0.35, 1.0, hit);
  float lv = mix(64.0, 2.0, crush);
  if (crush > 0.01) col = floor(col * lv + 0.5) / lv;

  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const glitch: FxModule = {
  def: {
    kind: 'glitch',
    label: 'Block Glitch',
    blurb: '박자에 맞춰 터지는 블록 변위·RGB 분리·스캔라인 찢김',
    cat: 'distort',
    params: [
      f('block', 'Block Size', 4, 200, 56, 1, 'px'),
      f('stretchB', 'Block Aspect', 1, 8, 3, 0.1),
      f('amount', 'Displacement', 0, 1, 0.45),
      f('freq', 'Frequency', 0, 1, 0.35),
      f('rgb', 'RGB Split', 0, 1, 0.45),
      f('tear', 'Scanline Tear', 0, 1, 0.35),
      f('crush', 'Color Crush', 0, 1, 0.25),
      f('speed', 'Steps / Loop', 1, 48, 12, 1),
      f('burst', 'Beat Burst', 0, 1, 0.6),
    ],
    colors: [],
  },
  source: { main: MAIN },
};
