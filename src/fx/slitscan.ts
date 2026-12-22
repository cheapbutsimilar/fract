// Slit-Scan — 슬릿마다 다른 시각(영상)·다른 위치(이미지)를 읽어 X-ray 필름과 크롬 사이의 톤으로 현상한다.
import { FX, PAST } from '../engine/glsl';
import { f, sel, tog, type FxModule } from './params';

const MAIN = `${FX}${PAST}
uniform float u_direction, u_slits, u_delay, u_displace, u_invert, u_contrast, u_specular;

vec2 fold(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }

// 자동 레벨 → 반전 → 대비. 어두운 소스도 필름처럼 흑백 전 구간을 쓴다.
float develop(float y) {
  y = clamp((y - u_autoLo) / max(u_autoHi - u_autoLo, 0.25), 0.0, 1.0);
  if (u_invert > 0.5) y = 1.0 - y;
  return clamp((pow(y, 0.82) - 0.5) * u_contrast + 0.5, 0.0, 1.0);
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
  vec2 q = (v_uv - 0.5) * aspect;
  bool radial = u_direction > 1.5, rows = u_direction > 0.5 && !radial;
  float reach = 0.5 * length(aspect);
  float radius = length(q);

  // s: 슬릿이 늘어선 축. 방사형은 중심에서 바깥으로 퍼지는 고리다.
  float s = radial ? radius / reach : (rows ? 1.0 - v_uv.y : v_uv.x);
  float count = floor(u_slits + 0.5);
  float cell = s * count;
  float id = floor(cell);
  float local = fract(cell) - 0.5;
  float slit = (id + 0.5) / count;
  float width = (radial ? reach * u_res.y : (rows ? u_res.y : u_res.x)) / count;

  // 시간: 스캔 방향으로 갈수록 과거의 프레임을 읽는다.
  float age = u_delay * slit;
  // 공간: 스캔 헤드가 흔들리는 궤적을 슬릿 순서대로 샘플링한다. 한 장의 이미지에서도 같은 모양이 나온다.
  float phase = TAU * (slit * (1.15 + 1.6 * u_delay) - u_loop);
  float jitter = hash12(vec2(id, 7.3)) - 0.5;
  float surge = smoothstep(-0.2, 1.0, sin(phase * 0.5 + 1.1));
  float along = u_displace * (0.085 * sin(phase) + 0.030 * sin(phase * 2.7 + 1.9));
  float across = u_displace * (0.060 * sin(phase * 1.3 + 0.8) + 0.11 * jitter * surge);
  // 슬릿 안쪽은 폭보다 넓은 구간을 보여 골유리처럼 겹친다.
  float at = slit + local * (1.0 + 3.2 * u_displace) / count + along;

  vec2 uv, axis;
  if (radial) {
    float angle = atan(q.y, q.x) + across * 2.4;
    axis = vec2(cos(angle), sin(angle));
    uv = 0.5 + axis * at * reach / aspect;
  } else {
    axis = rows ? vec2(0.0, -1.0) : vec2(1.0, 0.0);
    uv = rows ? vec2(v_uv.x + across, 1.0 - at) : vec2(at, v_uv.y + across);
  }

  vec2 d = max(1.0, 1.6 * u_px) / u_res;
  float y = develop(past(fold(uv), age));
  float dx = develop(past(fold(uv + vec2(d.x, 0.0)), age)) - y;
  float dy = develop(past(fold(uv + vec2(0.0, d.y)), age)) - y;

  // 명암의 기울기와 슬릿의 원통 곡면을 합쳐 금속 표면의 법선으로 쓴다.
  float relief = smoothstep(2.0, 7.0, width);
  vec2 slope = vec2(dx, dy) * 5.0;
  vec3 n = normalize(vec3(-slope + axis * local * 0.9 * relief, 1.0));
  float gloss = u_specular * (1.0 + 0.5 * u_react);
  float bands = 0.5 + 0.5 * sin(TAU * (y * 1.35 + 0.30 * n.x + 0.42 * n.y) - 1.2);
  y = mix(y, y * 0.55 + 0.62 * bands * smoothstep(0.04, 0.5, y), 0.55 * min(gloss, 1.0));
  y *= 1.0 - 0.52 * relief * pow(abs(local) * 2.0, 3.0);

  vec3 c = mix(vec3(0.006, 0.011, 0.022), vec3(0.105, 0.215, 0.320), smoothstep(0.0, 0.42, y));
  c = mix(c, vec3(0.560, 0.735, 0.800), smoothstep(0.32, 0.76, y));
  c = mix(c, vec3(0.965, 0.995, 1.000), smoothstep(0.70, 1.0, y));

  float edge = smoothstep(0.10, 0.85, length(slope));
  float glint = pow(max(dot(n, normalize(vec3(-0.45, 0.62, 0.95))), 0.0), 26.0) * smoothstep(0.25, 0.8, y);
  // 슬릿마다 한쪽 능선에 맺히는 가는 하이라이트
  float ridge = exp(-pow((local + 0.24) * 9.0, 2.0)) * relief * smoothstep(0.10, 0.65, y);
  c += gloss * (vec3(0.70, 0.90, 1.00) * edge * 0.60 + vec3(1.0, 0.97, 0.92) * glint * 0.38 + vec3(0.78, 0.92, 1.0) * ridge * 0.26);
  o = vec4(mix(base, clamp(c, 0.0, 1.0), u_mix), 1.0);
}`;

export const slitscan: FxModule = {
  def: {
    kind: 'slitscan',
    label: 'Slit-Scan',
    cat: 'distort',
    blurb: '슬릿마다 다른 순간과 위치를 읽어 X-ray 필름과 크롬 톤으로 이어 붙입니다',
    params: [
      sel('direction', 'Direction', ['Horizontal', 'Vertical', 'Radial']),
      f('slits', 'Slit Density', 6, 240, 72, 1),
      f('delay', 'Time Delay', 0, 1, 0.5, 0.01, 's'),
      f('displace', 'Displacement', 0, 1, 0.45),
      tog('invert', 'Invert'),
      f('contrast', 'Contrast', 0.5, 3, 1.35),
      f('specular', 'Specular Edge', 0, 1.5, 0.7),
    ],
    colors: [],
  },
  source: { main: MAIN, frames: true },
};
