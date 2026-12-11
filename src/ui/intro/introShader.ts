// 인트로 전용 셰이더 — 스튜디오 렌더러와 독립된 한 장짜리 풀스크린 패스.
// 좌표는 전부 GL 픽셀(원점 좌하단), u_k = CSS px → GL px 배율.

export const INTRO_VS = /* glsl */ `#version 300 es
void main() {
  // 버퍼 없이 화면을 덮는 큰 삼각형 하나
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const INTRO_FS = /* glsl */ `#version 300 es
precision highp float;
out vec4 o;

uniform vec2 u_res;
uniform float u_k;
uniform float u_time;
uniform float u_bass;
uniform float u_treble;
uniform float u_hit;
uniform vec2 u_hitPos;
uniform vec2 u_ptr;
uniform float u_ptrOn;
uniform float u_in;
uniform float u_exit;
uniform float u_calm;
uniform vec3 u_blob[3];
uniform sampler2D u_wm;
uniform vec4 u_wmRect;
uniform float u_hasWm;
uniform float u_wmLv; // 워드마크 최대 블록 레벨 (글자 크기에 비례)
uniform float u_ptrR; // 커서 영향 반경 (GL px)
uniform vec4 u_safe; // 텍스트 영역(가독성 확보용 어둡게) x0,y0,x1,y1

const vec3 BG = vec3(0.035, 0.035, 0.043);
const vec3 INK = vec3(0.957, 0.957, 0.961);
const vec3 ACC = vec3(0.843, 1.0, 0.243);

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1, 0)), c = hash12(i + vec2(0, 1)), d = hash12(i + vec2(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s / 0.875;
}

// 트래킹 블롭 근접도 (0..1)
float blobs(vec2 c) {
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    vec3 b = u_blob[i];
    float d = length(c - b.xy) / max(b.z, 1.0);
    s = max(s, exp(-d * d * 1.4));
  }
  return s;
}

// 절차적 "원본 이미지": 도메인 워프 fbm + 트래킹 대상의 밝은 코어
float field(vec2 c) {
  vec2 q = c / (u_k * 460.0);
  float t = u_time * 0.05;
  float w = fbm(q + vec2(t, -t * 0.7));
  float v = fbm(q * 1.4 + w * 1.7 + vec2(-t * 0.6, t * 0.35));
  return v * 0.85 + blobs(c) * 0.75;
}

float segDist(vec2 p, vec2 a, vec2 b, out float h) {
  vec2 pa = p - a, ba = b - a;
  h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 uv = p / u_res;
  float k = u_k;
  float t = u_time;
  float motion = mix(1.0, 0.35, u_calm);

  // ── 쿼드트리 분할: 노이즈 + 커서 + 트래킹 + 킥 + 충격파가 디테일을 끌어올린다
  float ring = 0.0;
  if (u_hit > 0.001) {
    float R = (1.0 - u_hit) * 900.0 * k;
    ring = exp(-pow((length(p - u_hitPos) - R) / (70.0 * k), 2.0)) * u_hit;
  }
  float S = 192.0 * k;
  float lv = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 c = (floor(p / S) + 0.5) * S;
    float d = vnoise(c / (k * 300.0) + vec2(t * 0.07, t * 0.045) * motion) * 0.85;
    d += u_ptrOn * smoothstep(u_ptrR * 1.25, 0.0, length(c - u_ptr)) * 0.75;
    d += blobs(c) * 0.55;
    d += u_bass * 0.16 * motion + ring * 1.2;
    d -= (1.0 - u_in) * 1.4;
    if (d < 0.36 + float(i) * 0.13) break;
    S *= 0.5;
    lv += 1.0;
  }
  vec2 cid = floor(p / S);
  vec2 cc = (cid + 0.5) * S;

  // ── 그리드 스트레치: 행 단위로 샘플 위치를 밀어 늘어진 픽셀 결을 만든다
  vec2 cs = cc;
  float row = floor(p.y / (24.0 * k));
  cs.x += sin(row * 0.37 + t * 0.8 * motion) * k * 70.0 * (0.25 + u_bass * 0.9 * motion);

  float v = field(cs);
  float vq = floor(v * 7.0) / 7.0;
  vec3 col = mix(BG, vec3(0.25, 0.255, 0.28), smoothstep(0.32, 0.92, vq));
  col = mix(col, INK * 0.82, smoothstep(0.98, 1.25, v));

  // 셀 경계(타일 간격)
  vec2 l = mod(p, S);
  vec2 e = min(l, S - l);
  float gap = 1.0 - step(0.75 * k, min(e.x, e.y));
  col *= 1.0 - gap * 0.6;
  // 레벨이 깊은 셀일수록 미세한 테두리 하이라이트
  col += gap * 0.018 * lv;

  // 텍스트 영역(u_safe)·하단 기능 소개 영역 마스크
  float inSafe = smoothstep(u_safe.x - 240.0 * k, u_safe.x + 40.0 * k, p.x) * (1.0 - smoothstep(u_safe.z - 40.0 * k, u_safe.z + 240.0 * k, p.x))
               * smoothstep(u_safe.y - 180.0 * k, u_safe.y + 40.0 * k, p.y) * (1.0 - smoothstep(u_safe.w - 40.0 * k, u_safe.w + 180.0 * k, p.y));
  float bottomFade = smoothstep(0.24, 0.0, uv.y);

  // 액센트 스파클: 고음(하이햇)에 반응 (텍스트 위에는 뿌리지 않는다)
  float hs = hash12(cid + S * 0.0137 + floor(t * 3.0 * motion));
  float spark = step(0.993 - u_treble * 0.012 * motion, hs) * (1.0 - gap) * step(S, 24.0 * k) * (1.0 - inSafe) * (1.0 - bottomFade);
  col = mix(col, ACC, spark * 0.6);

  // 충격파 링 하이라이트
  col += ACC * ring * 0.18 * (1.0 - gap);

  // ── 트래킹 링크 라인(점선)
  for (int i = 0; i < 3; i++) {
    vec3 a = u_blob[i];
    vec3 b = u_blob[(i + 1) % 3];
    float h;
    float d = segDist(p, a.xy, b.xy, h);
    float along = h * length(b.xy - a.xy) / (6.0 * k);
    float dash = step(0.5, fract(along - t * 0.6 * motion));
    float edge = smoothstep(a.z * 0.95, a.z * 1.15, length(p - a.xy)) * smoothstep(b.z * 0.95, b.z * 1.15, length(p - b.xy));
    col = mix(col, ACC, (1.0 - smoothstep(0.4 * k, 1.1 * k, d)) * dash * edge * 0.45);
  }

  // ── 가독성: 텍스트 영역과 하단을 눌러 준다
  col = mix(col, BG + (col - BG) * 0.38, inSafe);
  col = mix(col, BG, bottomFade * 0.55);

  // ── 오디오 FFT 바 (하단)
  float N = floor(u_res.x / (14.0 * k));
  float bi = floor(uv.x * N);
  float bf = fract(uv.x * N);
  float tilt = bi / N;
  float energy = vnoise(vec2(bi * 0.43, t * 7.0 * motion)) * mix(u_bass * 1.15, u_treble, smoothstep(0.1, 0.7, tilt)) * motion;
  float bh = (2.0 + pow(energy, 1.3) * 34.0) * k;
  float bar = step(bf, 0.55) * step(p.y, bh);
  float cap = step(bf, 0.55) * step(bh - 1.5 * k, p.y) * step(p.y, bh + 1.5 * k);
  col = mix(col, vec3(0.45), bar * 0.55);
  col = mix(col, ACC, cap * 0.85 * step(0.15, energy));

  // 비네트 (워드마크는 비네트 영향 없이 선명하게)
  vec2 vc = uv - 0.5;
  col *= 1.0 - dot(vc, vc) * 0.55;

  // ── 워드마크: 커서·스윕·킥에 따라 쿼드트리 블록으로 분해되는 "FRACT"
  if (u_hasWm > 0.5) {
    vec2 wuv0 = (p - u_wmRect.xy) / u_wmRect.zw;
    if (wuv0.x > -0.05 && wuv0.x < 1.05 && wuv0.y > -0.1 && wuv0.y < 1.1) {
      float G = 32.0 * k;
      vec2 C = (floor(p / G) + 0.5) * G;
      float cu = (C.x - u_wmRect.x) / u_wmRect.z;
      float sweepX = fract(t * 0.09 * motion) * 2.2 - 0.6;
      float sweep = exp(-pow((cu - sweepX) / 0.07, 2.0)) * 0.75;
      float infl = sweep;
      infl += u_ptrOn * smoothstep(u_ptrR, 0.0, length(C - u_ptr)) * 1.05;
      infl += vnoise(C / (k * 90.0) + t * 0.6 * motion) * u_bass * 0.45 * motion;
      infl += ring * 1.4 + (1.0 - u_in) * 1.2 + u_exit * 1.6;
      infl = clamp(infl, 0.0, 1.0);
      float lvq = floor(infl * (u_wmLv + 0.99));
      float q = exp2(lvq) * k;
      vec2 qid = floor(p / q);
      vec2 qp = (qid + 0.5) * q;
      // 블록이 커질수록 행 단위 스트레치
      qp.x += sin(qid.y * 1.7 + t * 2.2 * motion) * q * 0.6 * step(1.5, lvq) * infl;
      float m = lvq < 0.5 ? texture(u_wm, wuv0).r : step(0.5, texture(u_wm, (qp - u_wmRect.xy) / u_wmRect.zw).r);
      vec2 ql = mod(p, q);
      vec2 qe = min(ql, q - ql);
      float qgap = lvq > 1.5 ? 1.0 - step(0.75 * k, min(qe.x, qe.y)) : 0.0;
      float hq = hash12(qid + lvq * 7.1);
      vec3 ink = INK * (1.0 - 0.1 * hq * step(0.5, lvq));
      ink = mix(ink, ACC, step(0.86, hq) * step(2.5, lvq));
      col = mix(col, ink, m * (1.0 - qgap * 0.85));
    }
  }

  // 진입/퇴장
  col += (hash12(p + fract(t) * 91.0) - 0.5) * 0.012; // 밴딩 방지 디더
  col = mix(BG, col, smoothstep(0.0, 0.35, u_in));
  col = mix(col, BG, smoothstep(0.35, 1.0, u_exit));
  o = vec4(col, 1.0);
}
`;
