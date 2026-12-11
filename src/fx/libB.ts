// fxB 이펙트(bloom·blend·glitch·duotone·kaleido·sketch) 공용 GLSL 조각.
// FX 헤더 뒤에 붙인다. 이름은 libA 와 겹치지 않게 B 접미사를 쓴다.

/** 회전·미러 래핑·HSL 계열 헬퍼 */
export const LIB_B = /* glsl */ `
// 반시계 회전
mat2 rotB(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
// 미러 반복(주기 2): 프레임 밖 좌표를 이음매 없이 되접는다
vec2 mirrorB(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
float satB(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
// W3C 합성 명세의 SetLum / SetSat (Hue·Color 블렌드용)
vec3 clipLumB(vec3 c) {
  float l = luma(c);
  float n = min(min(c.r, c.g), c.b);
  float x = max(max(c.r, c.g), c.b);
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-5);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-5);
  return c;
}
vec3 setLumB(vec3 c, float l) { return clipLumB(c + (l - luma(c))); }
vec3 setSatB(vec3 c, float s) {
  float n = min(min(c.r, c.g), c.b);
  float x = max(max(c.r, c.g), c.b);
  return x > n ? (c - n) * s / (x - n) : vec3(0.0);
}
`;
