// Pixel Sort — 방향선 위 구간(span)마다 마스크(휘도 구간) 안 픽셀을 키(휘도·색상·채도) 순으로 실제 정렬.
// 픽셀마다 같은 span 의 N 개 샘플을 모아 O(N²) 순위를 매기고, 자기 위치 순위에 해당하는 샘플을 고른다.
import { FX } from '../engine/glsl';
import { f, sel, type FxModule } from './params';
import { LIB_A } from './libA';

const N = 24;

const MAIN = `${FX}
${LIB_A}
uniform float u_angle;
uniform float u_lo;
uniform float u_hi;
uniform float u_span;
uniform float u_key;
uniform float u_reverse;
uniform float u_jitter;
uniform float u_drift;
uniform float u_pulse;
const int N = ${N};

float sortKey(vec3 c, int k) {
  if (k == 0) return luma(c);
  vec3 h = rgb2hsv(c);
  return k == 1 ? h.x : h.y;
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float lo = min(u_lo, u_hi), hi = max(u_lo, u_hi);
  float bl = luma(base);
  if (bl < lo || bl > hi) { o = vec4(base, 1.0); return; }

  int kk = int(u_key + 0.5);
  float sgn = u_reverse > 0.5 ? -1.0 : 1.0;
  float a = radians(u_angle);
  vec2 d = vec2(cos(a), sin(a));
  vec2 nrm = vec2(-d.y, d.x);
  vec2 fc = v_uv * u_res;
  float s = dot(fc, d);
  float lw = max(u_px, 1.0);
  float line = floor(dot(fc, nrm) / lw);
  float tl = (line + 0.5) * lw;

  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float L = max(u_span * u_px * (1.0 - u_jitter * 0.75 * hash12(vec2(line, 1.7))) * (1.0 + pulse), 4.0);
  float off = hash12(vec2(line, 9.3)) * L + u_time * u_drift * L * 0.35;
  float start = floor((s + off) / L) * L - off;

  // 샘플 수: span 이 짧으면 줄여서 O(N²) 비용 절약 (≈5px 간격, 8..24)
  int ns = int(clamp(L / (5.0 * u_px), 8.0, float(N)));
  float fn = float(ns);
  // 레지스터 절약: 키만 배열에 두고(마스크 밖 = 큰 값), 색은 마지막에 고른 두 샘플만 다시 읽는다
  float keys[N];
  for (int k = 0; k < N; k++) keys[k] = 1e6;
  float kf = (s - start) / L * fn - 0.5;
  float rf = 0.0;
  int M = 0;
  for (int k = 0; k < N; k++) {
    if (k >= ns) break;
    float sk = start + (float(k) + 0.5) * L / fn;
    vec2 uv = (d * sk + nrm * tl) / u_res;
    vec3 c = texture(u_tex, clamp(uv, 0.0, 1.0)).rgb;
    float l = luma(c);
    bool inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
    if (inside && l >= lo && l <= hi) {
      keys[k] = sgn * sortKey(c, kk);
      M++;
      rf += clamp(kf - float(k) + 0.5, 0.0, 1.0);
    }
  }
  if (M == 0) { o = vec4(base, 1.0); return; }

  // 자기 위치(연속 순위)에 해당하는 정렬 결과 두 개를 보간
  float rp = clamp(rf - 0.5, 0.0, float(M - 1));
  int r0 = int(floor(rp));
  int r1 = min(r0 + 1, M - 1);
  float fr = rp - float(r0);
  int j0 = -1, j1 = -1;
  for (int j = 0; j < N; j++) {
    if (j >= ns) break;
    float kj = keys[j];
    if (kj > 1e5) continue;
    int rk = 0;
    for (int i = 0; i < N; i++) {
      if (i >= ns) break;
      float ki = keys[i];
      if (ki < kj || (ki == kj && i < j)) rk++;
    }
    if (rk == r0) j0 = j;
    if (rk == r1) j1 = j;
  }
  vec3 c0 = j0 < 0 ? base : texture(u_tex, clamp((d * (start + (float(j0) + 0.5) * L / fn) + nrm * tl) / u_res, 0.0, 1.0)).rgb;
  vec3 c1 = j1 < 0 ? c0 : texture(u_tex, clamp((d * (start + (float(j1) + 0.5) * L / fn) + nrm * tl) / u_res, 0.0, 1.0)).rgb;
  vec3 c = mix(c0, c1, fr);
  o = vec4(mix(base, c, u_mix), 1.0);
}`;

export const pixelsort: FxModule = {
  def: {
    kind: 'pixelsort',
    label: 'Pixel Sort',
    blurb: '휘도 구간 마스크 안을 방향선 따라 실시간 정렬',
    cat: 'distort',
    params: [
      f('angle', 'Direction', 0, 360, 90, 1, '°'),
      f('lo', 'Mask Low', 0, 1, 0.28),
      f('hi', 'Mask High', 0, 1, 0.92),
      f('span', 'Span Length', 8, 600, 220, 1, 'px'),
      sel('key', 'Sort Key', ['Luma', 'Hue', 'Saturation']),
      sel('reverse', 'Order', ['Ascending', 'Reverse']),
      f('jitter', 'Span Jitter', 0, 1, 0.55),
      f('drift', 'Drift', 0, 1, 0.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.35),
    ],
    colors: [],
  },
  source: { main: MAIN },
};
