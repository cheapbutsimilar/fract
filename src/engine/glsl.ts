// 셰이더 공통 헤더·타입. shaders.ts(코어)와 src/fx/*(확장 이펙트)가 함께 쓴다 — 순환 import 를 피하려고 분리.
// 좌표 규칙: v_uv 는 좌하단 원점(y-up), "img" 좌표는 좌상단 원점(y-down).

export const HEAD = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
`;


// ── 시그니처 셰이더 공통 헤더 ─────────────────────────────────────────
export const FX = `${HEAD}
uniform sampler2D u_tex;
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform sampler2D u_blur;
uniform sampler2D u_prev;
uniform sampler2D u_pen;
uniform vec2 u_res;
uniform float u_px;
uniform float u_time;
uniform float u_loop;
uniform float u_bass;
uniform float u_treble;
uniform float u_react;
uniform float u_mix;
uniform float u_hasAlpha;
// 실시간 신호(0..1): 오디오 레벨·트래킹 모션·트래킹 중심(y-down)
uniform float u_level;
uniform float u_motionSig;
uniform vec2 u_trackXY;
// 소스 루마 자동 레벨 구간(엔진 분석값, 0..1) — 없으면 0/1
uniform float u_autoLo;
uniform float u_autoHi;
const float TAU = 6.28318530718;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
vec2 loopVec(float k) { return vec2(cos(TAU * u_loop * k), sin(TAU * u_loop * k)); }
`;

// ── 프레임 히스토리(engine/frames.ts) ─────────────────────────────────
export const FRAME_COUNT = 32;
/** 레이어 사이 간격(초). 최대 지연 = (FRAME_COUNT - 1) × FRAME_STEP */
export const FRAME_STEP = 1 / 30;

/** past(uv, age): age 초 전 입력의 휘도. 정지 이미지처럼 히스토리가 없으면 현재 입력을 읽는다. */
export const PAST = /* glsl */ `
uniform highp sampler2DArray u_frames;
uniform int u_frameHead, u_frameCount;
uniform float u_frameLag;
float past(vec2 uv, float age) {
  if (u_frameCount < 2) return luma(texture(u_tex, uv).rgb);
  // 레이어 0은 지금, 1은 u_frameLag 초 전, 이후는 일정한 간격이다.
  float k = age < u_frameLag ? age / u_frameLag : 1.0 + (age - u_frameLag) * ${(1 / FRAME_STEP).toFixed(1)};
  k = clamp(k, 0.0, float(u_frameCount - 1));
  int a = int(k);
  int b = min(a + 1, u_frameCount - 1);
  ivec2 layer = (u_frameHead - ivec2(a, b) + ${FRAME_COUNT}) % ${FRAME_COUNT};
  return mix(texture(u_frames, vec3(uv, layer.x)).r, texture(u_frames, vec3(uv, layer.y)).r, k - float(a));
}
`;

export interface FxSource {
  main: string;
  pre?: string;
  /** 프리패스 블러 반경을 결정하는 파라미터 key */
  blurKey?: string;
  /** 이전 프레임 피드백 사용 */
  history?: boolean;
  /** 움직이는 소스의 최근 입력 프레임 보관 (PAST 의 past() 로 읽는다) */
  frames?: boolean;
  /** TrackingHUD 트랙으로 그린 표본 계측 레이어를 u_hud 로 받는다 */
  specimen?: boolean;
  /** 상자 배치(magpieLayout)를 u_spots 로, 연결선 레이어를 u_hud 로 받는다 */
  magpie?: boolean;
}

