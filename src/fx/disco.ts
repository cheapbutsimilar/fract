// Disco — 미러볼 시퀸 타일. 타일마다 각도가 조금씩 틀어진 거울 조각이 이미지를 비추고,
// 스페큘러 반짝임·색 번짐·글로우가 시간/오디오에 맞춰 흔들린다.
import { FX } from '../engine/glsl';
import { LIB_A } from './libA';
import { col, f, type FxModule } from './params';

const MAIN = `${FX}
${LIB_A}
uniform float u_tile;
uniform float u_jitter;
uniform float u_sparkle;
uniform float u_gloss;
uniform float u_shine;
uniform float u_chroma;
uniform float u_speed;
uniform float u_zoom;
uniform float u_pulse;
uniform vec3 u_tintA;
uniform vec3 u_tintB;

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float S = max(u_tile * u_px, 3.0);
  vec2 fc = v_uv * u_res;
  vec2 g = fc / S;
  vec2 id = floor(g);
  vec2 p = fract(g) - 0.5;
  float aa = max(u_px, 0.7) / S;

  float h1 = hash12(id);
  float h2 = hash12(id + 13.7);
  float h3 = hash12(id + 57.3);

  // 시퀸마다 자기 자리의 작은 거울 조각 — 타일 안에서만 회전/반전해 그림은 알아보되 반짝임은 타일별로 다르다
  vec2 baseUv = clamp((id + 0.5) * S / u_res, 0.0, 1.0);
  mat2 R = rot2((h1 - 0.5) * u_jitter * 1.7);
  vec2 local = R * (p * (S / u_res));
  local.x = mix(local.x, -local.x, step(0.5, h2));
  vec2 uvs = baseUv + local * u_zoom + (vec2(h1, h3) - 0.5) * 0.04 * u_jitter * (S / u_res);

  // 색 번짐(크로마) — 타일마다 살짝 어긋난 채널
  vec2 cshift = vec2(u_chroma * 0.014, 0.0);
  vec3 c = vec3(
    texture(u_tex, clamp(uvs + cshift, 0.0, 1.0)).r,
    texture(u_tex, clamp(uvs, 0.0, 1.0)).g,
    texture(u_tex, clamp(uvs - cshift, 0.0, 1.0)).b
  );
  c = mix(c, c * mix(u_tintA, u_tintB, h3) * 1.35, 0.18 + u_chroma * 0.22);

  // 타일 노멀: 조금씩 기울어진 거울판
  vec3 n = normalize(vec3((h1 - 0.5) * 1.25 * u_jitter, (h2 - 0.5) * 1.25 * u_jitter, 0.85));
  vec3 L = normalize(vec3(cos(u_time * 0.75 * u_speed), sin(u_time * 0.95 * u_speed), 1.0));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float facing = clamp(dot(n, L), 0.0, 1.0);
  // 타일마다 방향이 달라 하이라이트가 타일 안의 한 점에서만 터진다
  float glint = pow(clamp(dot(n, H), 0.0, 1.0), 110.0) * u_gloss * 1.8;
  float spot = pow(max(0.0, 1.0 - length(p) * 1.9), 5.0);

  // 조명이 프레임을 훑고 지나간다 — 그 자리 시퀸만 터진다
  vec2 lc = vec2(0.5 + 0.34 * cos(u_time * 0.45 * max(u_speed, 0.15)), 0.48 + 0.3 * sin(u_time * 0.37 * max(u_speed, 0.15)));
  float lf = smoothstep(0.85, 0.08, distance(v_uv, lc)) * 0.85 + 0.15;
  glint *= lf;

  // 시간에 따라 무작위 타일이 톡톡 터지는 반짝임
  float tw = pow(hash12(id + floor(u_time * u_speed * 9.0)), 16.0) * u_sparkle * lf;

  float dEdge = 0.5 - max(abs(p.x), abs(p.y));
  float tile = smoothstep(0.0, aa * 1.6, dEdge);
  vec3 seamCol = vec3(0.012, 0.014, 0.02);

  vec3 col = c * (0.42 + 0.6 * facing);
  col = mix(seamCol, col, tile);
  // 반짝임: 타일 중심의 작은 점 + 4방 스타 플레어
  float flare = exp(-abs(p.x) * 17.0) + exp(-abs(p.y) * 17.0);
  float spark = (glint * spot + tw * spot * 1.1) * (0.75 + u_shine * 1.1) * (1.0 + pulse * 1.4);
  col += mix(vec3(1.0, 0.97, 0.94), mix(u_tintA, u_tintB, h3), 0.35) * spark * tile;
  col += vec3(1.0) * glint * flare * 0.18 * u_shine * tile;
  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const disco: FxModule = {
  def: {
    kind: 'disco',
    label: 'Disco',
    blurb: '미러볼 시퀸 타일 · 반짝임 · 색 번짐 글로우',
    cat: 'light',
    params: [
      f('tile', 'Tile Size', 4, 96, 24, 0.5, 'px'),
      f('jitter', 'Tile Tilt', 0, 1, 0.55),
      f('sparkle', 'Sparkle', 0, 1, 0.5),
      f('gloss', 'Glint', 0, 1.5, 0.75),
      f('shine', 'Glow', 0, 2, 0.7),
      f('chroma', 'Color Split', 0, 1, 0.35),
      f('speed', 'Shimmer Speed', 0, 2, 0.6),
      f('zoom', 'Ball Zoom', 0.5, 2.5, 1.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.5),
    ],
    colors: [col('tintA', 'Cool Tint', '#a8d8ff'), col('tintB', 'Warm Tint', '#ffd6ec')],
  },
  source: { main: MAIN },
};
