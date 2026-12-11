// Ink Sketch / Edge — Sobel 또는 DoG 윤곽 잉크선 + 루마 기반 3단 크로스 해칭 + 종이 질감.
// 루프 스텝(12fps)마다 선이 살짝 떨리는 '라인 보일'로 손그림처럼 살아 움직인다.
import { FX } from '../engine/glsl';
import { col, f, sel, type FxModule } from './params';
import { LIB_B } from './libB';

const MAIN = `${FX}${LIB_B}
uniform float u_edgeMode;
uniform float u_weight;
uniform float u_threshold;
uniform float u_lines;
uniform float u_hatch;
uniform float u_spacing;
uniform float u_lift;
uniform float u_angle;
uniform float u_paperTex;
uniform float u_keep;
uniform float u_boil;
uniform float u_pulse;
uniform vec3 u_paper;
uniform vec3 u_ink;

float L(vec2 uv) { return luma(texture(u_tex, uv).rgb); }

// 해칭 한 겹: 간격 sp(px), 어두울수록 굵어지는 선
float hatchLayer(vec2 P, float ang, float sp, float dark, float wob) {
  vec2 q = rotB(ang) * P;
  q.y += (vnoise(q * 0.02 / u_px) - 0.5) * sp * 0.5 * wob;
  float d = abs(fract(q.y / sp) - 0.5) * 2.0;           // 0 = 선 중심, 1 = 간격 중앙
  float w = clamp(dark, 0.0, 1.0) * 0.55;
  float aa = 1.6 / sp;
  return (1.0 - smoothstep(w - aa, w + aa, d)) * smoothstep(0.0, 0.08, w);
}

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  vec2 P = v_uv * u_res;
  float stp = floor(u_loop * 72.0);
  // 라인 보일: 저주파 노이즈 지터
  vec2 jit = (vec2(vnoise(P * 0.004 / u_px + stp * 3.7), vnoise(P * 0.004 / u_px + stp * 5.3 + 19.0)) - 0.5);
  vec2 uv = v_uv + jit * u_boil * 3.0 * u_px / u_res;
  vec2 t = max(u_weight, 0.3) * u_px / u_res;

  // 3x3 이웃(톤 평균과 Sobel 공용)
  float tl = L(uv + t * vec2(-1.0, 1.0)), tc = L(uv + t * vec2(0.0, 1.0)), tr = L(uv + t * vec2(1.0, 1.0));
  float ml = L(uv + t * vec2(-1.0, 0.0)), mc = L(uv), mr = L(uv + t * vec2(1.0, 0.0));
  float bl = L(uv + t * vec2(-1.0, -1.0)), bc = L(uv + t * vec2(0.0, -1.0)), br = L(uv + t * vec2(1.0, -1.0));
  float tone = (tl + tc + tr + ml + mc * 4.0 + mr + bl + bc + br) / 12.0;

  float e;
  if (u_edgeMode < 0.5) {
    vec2 g = vec2((tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl), (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br));
    float mag = length(g) * 0.5;
    float lo = mix(0.02, 0.45, u_threshold);
    e = smoothstep(lo, lo + 0.1, mag);
  } else {
    // DoG: 3x3 중심 평균 - 반경 2.6 배 링(8탭) 평균, 어두운 쪽 선만
    float inner = tone;
    float outer = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      outer += L(uv + vec2(cos(a), sin(a)) * t * 2.6);
    }
    outer *= 0.125;
    float dog = outer - inner;
    float lo = mix(0.005, 0.12, u_threshold);
    e = smoothstep(lo, lo + 0.035, dog);
  }
  float pulse = 1.0 + u_pulse * (u_react * 0.6 + u_bass * 0.3);
  e = clamp(e * u_lines * pulse, 0.0, 1.0);

  // 크로스 해칭: 어두움 단계별로 각도를 더한다
  // 톤 리프트: 어두운 소스에서도 종이가 숨 쉬도록 감마 + 오프셋
  float lit = clamp(pow(clamp(tone, 0.0, 1.0), 0.7) + u_lift, 0.0, 1.0);
  float dark = 1.0 - lit;
  float sp = max(u_spacing * u_px, 2.0);
  float ang = radians(u_angle);
  float hw = u_boil;
  float h = hatchLayer(P, ang, sp, smoothstep(0.3, 0.9, dark), hw);
  h = max(h, hatchLayer(P, ang + 1.5708, sp, smoothstep(0.55, 1.0, dark) * 0.85, hw));
  h = max(h, hatchLayer(P, ang + 0.7854, sp * 0.8, smoothstep(0.75, 1.0, dark) * 0.7, hw));
  float ink = max(e, h * u_hatch);

  // 종이: 섬유 fbm + 미세 입자
  float fib = fbm(P * vec2(0.012, 0.05) / u_px) * 0.6 + hash12(floor(P / max(u_px, 0.5))) * 0.4;
  vec3 paper = u_paper * (1.0 - u_paperTex * (fib - 0.3) * 0.35);
  paper = mix(paper, paper * (base * 1.15 + 0.05), u_keep);
  vec3 inkC = mix(u_ink, u_ink * base * 1.4, u_keep * 0.5);
  vec3 col = mix(paper, inkC, ink * (0.85 + 0.15 * fib));
  o = vec4(mix(base, clamp(col, 0.0, 1.0), u_mix), 1.0);
}`;

export const sketch: FxModule = {
  def: {
    kind: 'sketch',
    label: 'Ink Sketch / Edge',
    blurb: '윤곽 잉크선과 크로스 해칭, 종이 질감의 손그림 스케치',
    cat: 'print',
    params: [
      sel('edgeMode', 'Edge', ['Sobel', 'DoG']),
      f('weight', 'Line Weight', 0.5, 4, 1.4, 0.05, 'px'),
      f('threshold', 'Edge Threshold', 0, 1, 0.25),
      f('lines', 'Ink Lines', 0, 2, 1.1),
      f('hatch', 'Hatching', 0, 1, 0.75),
      f('spacing', 'Hatch Density', 3, 24, 7, 0.5, 'px'),
      f('angle', 'Hatch Angle', 0, 180, 45, 1, '°'),
      f('lift', 'Tone Lift', -0.5, 0.5, 0.12),
      f('paperTex', 'Paper Texture', 0, 1, 0.4),
      f('keep', 'Keep Color', 0, 1, 0.1),
      f('boil', 'Line Boil', 0, 1, 0.35),
      f('pulse', 'Audio Pulse', 0, 1, 0.2),
    ],
    colors: [col('paper', 'Paper', '#f1ebdf'), col('ink', 'Ink', '#17151f')],
  },
  source: { main: MAIN },
};
