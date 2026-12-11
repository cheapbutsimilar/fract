// Datamosh / Motion Trails — 이 노드의 이전 출력(u_prev) 피드백.
// 알파 채널에 "깨끗한 현재 입력의 휘도"를 실어 다음 프레임 매크로블록 모션 추정(Lucas–Kanade)에 쓴다.
// (알파 0 = 아직 히스토리 없음 → 첫 프레임은 입력 그대로)
import { FX } from '../engine/glsl';
import { f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

const MAIN = `${FX}
${LIB_A}
uniform float u_mode;
uniform float u_block;
uniform float u_smear;
uniform float u_decay;
uniform float u_refresh;
uniform float u_bleed;
uniform float u_flow;
uniform float u_glitch;
uniform float u_beat;

float encA(float l) { return 0.004 + clamp(l, 0.0, 1.0) * 0.996; }
float decA(float a) { return (a - 0.004) / 0.996; }

// 이전 출력에서 채널별로 살짝 다른 변위로 끌어오기(컬러 블리드)
vec3 pull(vec2 offPx, float bleed) {
  vec2 o1 = offPx / u_res;
  float r = texture(u_prev, v_uv - o1 * (1.0 + bleed * 0.35)).r;
  float g = texture(u_prev, v_uv - o1).g;
  float b = texture(u_prev, v_uv - o1 * (1.0 - bleed * 0.35)).b;
  return vec3(r, g, b);
}

void main() {
  vec3 cur = texture(u_tex, v_uv).rgb;
  float aOut = encA(luma(cur));
  vec4 pv = texture(u_prev, v_uv);
  if (pv.a < 0.002) { o = vec4(cur, aOut); return; }

  int mode = int(u_mode + 0.5);
  float B = max(u_block * u_px, 2.0);
  vec2 fc = v_uv * u_res;
  vec2 blk = floor(fc / B);
  float tStep = floor(u_time * 8.0);
  float tt = u_time * 0.25;
  // 비트 리프레시: 베이스가 문턱을 넘으면 블록 단위로 확률적 리셋
  float beatHit = step(0.01, u_beat) * step(1.0 - u_beat * 0.6, u_bass) * step(hash12(blk + tStep * 3.1), 0.35 + u_bass * 0.6);
  vec3 res;

  if (mode == 0) {
    // ── Datamosh: 블록별 모션 벡터 추정 → 오래된 픽셀을 새 움직임으로 밀기 ──
    float sxx = 0.0, syy = 0.0, sxy = 0.0, sxt = 0.0, syt = 0.0, dsum = 0.0;
    float hp = B * 0.5;
    for (int i = 0; i < 4; i++) {
      vec2 p = (blk + vec2(0.25 + 0.5 * float(i & 1), 0.25 + 0.5 * float(i >> 1))) * B;
      vec2 uv = p / u_res;
      float lc = luma(texture(u_tex, uv).rgb);
      float lx = luma(texture(u_tex, uv + vec2(hp, 0.0) / u_res).rgb);
      float ly = luma(texture(u_tex, uv + vec2(0.0, hp) / u_res).rgb);
      float lp = decA(texture(u_prev, uv).a);
      float ix = (lx - lc) / hp, iy = (ly - lc) / hp, it = lc - lp;
      sxx += ix * ix; syy += iy * iy; sxy += ix * iy; sxt += ix * it; syt += iy * it;
      dsum += abs(it);
    }
    float lam = 2e-5 / max(u_px * u_px, 0.05);
    sxx += lam; syy += lam;
    float det = sxx * syy - sxy * sxy;
    vec2 mv = -vec2(syy * sxt - sxy * syt, sxx * syt - sxy * sxt) / max(det, 1e-12);
    float ml = length(mv);
    if (ml > B * 2.0) mv *= B * 2.0 / ml;
    // 합성 플로우: 정지 이미지에서도 블록이 녹아 흐르도록
    vec2 fl = (vec2(vnoise(blk * 0.11 + vec2(tt, 0.0)), vnoise(blk * 0.11 + vec2(5.2, -tt))) - 0.5) * 2.0;
    vec2 off = mv * u_smear + fl * B * 0.18 * u_flow * (0.5 + u_smear);
    // 글리치: 일부 블록은 크게 튀거나 고착
    float gh = hash12(blk + tStep * 1.7);
    bool stuck = gh < u_glitch * 0.1;
    if (gh > 1.0 - u_glitch * 0.08) off *= 3.0 + 4.0 * hash12(blk + 2.3);
    vec3 moshed = pull(off, u_bleed);
    float keep = stuck ? 1.0 : 1.0 - (1.0 - u_decay) * 0.3;
    res = mix(cur, moshed, keep);
    // 새 프레임의 색이 오래된 구조 위로 번진다
    float lr = luma(res);
    res = mix(res, clamp(vec3(lr) + (cur - vec3(luma(cur))), 0.0, 1.0), u_bleed * 0.2);
    float thr = mix(0.02, 0.6, u_refresh);
    if (!stuck && dsum * 0.25 > thr) res = cur;
  } else if (mode == 1) {
    // ── Motion Trails: 흐르는 피드백 감쇠 ──
    vec2 fl = (vec2(fbm(v_uv * 3.0 + vec2(tt, 0.0)), fbm(v_uv * 3.0 + vec2(7.7, -tt))) - 0.5);
    vec2 off = fl * 14.0 * u_px * u_flow + vec2(0.0, -1.0) * u_smear * 1.5 * u_px;
    vec3 tr = pull(off, u_bleed);
    res = mix(cur, tr, u_decay * 0.96);
  } else {
    // ── Echo / Ghost: 회전하며 밀리는 잔상 (lighten) ──
    vec2 off = loopVec(1.0) * B * u_smear * 0.35 + (vec2(vnoise(v_uv * 4.0 + tt), vnoise(v_uv * 4.0 - tt + 3.3)) - 0.5) * 10.0 * u_px * u_flow;
    vec3 g = pull(off, u_bleed);
    g = mix(g, g.brg, u_bleed * 0.25);
    res = max(cur, g * u_decay);
  }
  if (beatHit > 0.5) res = cur;
  res += (hash12(fc + fract(u_time) * 97.0) - 0.5) / 255.0;
  o = vec4(mix(cur, clamp(res, 0.0, 1.0), u_mix), aOut);
}`;

export const mosh: FxModule = {
  def: {
    kind: 'mosh',
    label: 'Datamosh / Motion Trails',
    blurb: '매크로블록 모션 스미어 · 피드백 트레일 · 에코',
    cat: 'time',
    params: [
      sel('mode', 'Mode', ['Datamosh', 'Motion Trails', 'Echo / Ghost']),
      f('block', 'Block Size', 4, 64, 16, 1, 'px'),
      f('smear', 'Smear', 0, 2, 1),
      f('decay', 'Persistence', 0, 0.99, 0.9),
      f('refresh', 'Refresh Threshold', 0, 1, 0.45),
      f('bleed', 'Color Bleed', 0, 1, 0.35),
      f('flow', 'Melt Flow', 0, 1, 0.4),
      f('glitch', 'Block Glitch', 0, 1, 0.3),
      f('beat', 'Beat Refresh', 0, 1, 0.5),
    ],
    colors: [],
  },
  source: { main: MAIN, history: true },
};
