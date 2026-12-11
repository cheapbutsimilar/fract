// Kaleido / Mirror — 만화경(각 분할 접기)·X/Y/4분할 미러·폴라 타일. 회전 + 루프당 정수 회전(스핀)으로
// 루프가 이음매 없이 돈다. 중심은 오프셋 + 트래킹 중심(u_trackXY)을 따라갈 수 있다.
import { FX } from '../engine/glsl';
import { f, sel, type FxModule } from './params';
import { LIB_B } from './libB';

const MAIN = `${FX}${LIB_B}
uniform float u_mode;
uniform float u_segments;
uniform float u_rotation;
uniform float u_spin;
uniform float u_zoom;
uniform float u_cx;
uniform float u_cy;
uniform float u_follow;
uniform float u_soft;
uniform float u_pulse;

// 부드러운 절댓값: 접힘 이음매의 꺾임을 둥글게
float sabs(float x, float k) { return sqrt(x * x + k * k) - k; }

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float aspect = u_res.x / u_res.y;
  vec2 asp = vec2(aspect, 1.0);
  vec2 track = vec2(u_trackXY.x, 1.0 - u_trackXY.y);
  vec2 c = mix(vec2(0.5 + u_cx, 0.5 + u_cy), track, u_follow);
  vec2 p = (v_uv - c) * asp;

  float zoom = max(u_zoom * (1.0 + u_pulse * (u_bass * 0.25 + u_react * 0.1)), 0.05);
  float spin = TAU * u_loop * u_spin;
  float k = u_soft * 0.08;
  p = rotB(radians(u_rotation)) * p;

  vec2 q;
  if (u_mode < 0.5) {
    // 만화경: 각도를 segments 조각으로 접는다
    float n = max(floor(u_segments + 0.5), 2.0);
    float seg = TAU / n;
    float r = length(p);
    float a = atan(p.y, p.x);
    float x = mod(a + seg * 0.5, seg) - seg * 0.5;
    a = sabs(x, k * seg);
    q = r * vec2(cos(a), sin(a)) / zoom;
    q = rotB(spin) * q;
  } else if (u_mode < 3.5) {
    // 미러: X(1) · Y(2) · 4분할(3)
    vec2 m = p;
    if (u_mode < 1.5 || u_mode > 2.5) m.x = sabs(m.x, k);
    if (u_mode > 1.5) m.y = sabs(m.y, k);
    q = rotB(spin) * (m / zoom);
  } else {
    // 폴라 타일: 각도 → 가로, log 반경 → 세로. 정수 스핀이 터널처럼 빨려 들어간다
    float n = max(floor(u_segments + 0.5), 2.0);
    float r = max(length(p), 1e-4);
    float a = atan(p.y, p.x);
    vec2 t = vec2(a / TAU * n, log(r) * zoom * 0.9 - u_loop * u_spin * 2.0);
    vec2 uvT = mirrorB(t);
    vec3 col = texture(u_tex, uvT).rgb;
    o = vec4(mix(base, col, u_mix), 1.0);
    return;
  }
  vec2 uv = mirrorB(c + q / asp);
  vec3 col = texture(u_tex, uv).rgb;
  o = vec4(mix(base, col, u_mix), 1.0);
}`;

export const kaleido: FxModule = {
  def: {
    kind: 'kaleido',
    label: 'Kaleido / Mirror',
    blurb: '만화경·미러·폴라 타일 대칭 변형, 트래킹 중심을 따라 회전',
    cat: 'distort',
    params: [
      sel('mode', 'Mode', ['Kaleidoscope', 'Mirror X', 'Mirror Y', 'Quad Mirror', 'Polar Tile']),
      f('segments', 'Segments', 2, 24, 8, 1),
      f('rotation', 'Rotation', 0, 360, 0, 1, '°'),
      f('spin', 'Spin / Loop', -4, 4, 1, 1),
      f('zoom', 'Zoom', 0.25, 4, 1.2),
      f('cx', 'Center X', -0.5, 0.5, 0),
      f('cy', 'Center Y', -0.5, 0.5, 0),
      f('follow', 'Follow Track', 0, 1, 0),
      f('soft', 'Seam Softness', 0, 1, 0.15),
      f('pulse', 'Audio Pulse', 0, 1, 0.3),
    ],
    colors: [],
  },
  source: { main: MAIN },
};
