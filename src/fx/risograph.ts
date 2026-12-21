import { adjustment } from './adjustments';
import { col, f, sel } from './params';

export const risograph = adjustment({
  kind: 'risograph', label: 'Risograph', cat: 'print',
  blurb: '종이 위에 두세 가지 별색 망점을 어긋나게 겹쳐 찍습니다',
  params: [
    sel('inks', 'Ink Plates', ['Dual Ink', 'Tri Ink']),
    f('cell', 'Dot Pitch', 3, 28, 10, 0.5, 'px'),
    f('misregistration', 'Misregistration', 0, 24, 5, 0.5, 'px'),
    f('grain', 'Paper Grain', 0, 1, 0.45),
  ],
  colors: [
    col('inkA', 'Ink A', '#1354bc'), col('inkB', 'Ink B', '#ff365f'),
    col('inkC', 'Ink C', '#ffce25'), col('paper', 'Paper', '#fff3d7'),
  ],
}, `
  float offset = u_misregistration * u_px;
  float tooth = hash12(floor(gl_FragCoord.xy / max(1.0,u_px))) - 0.5;
  vec2 p = (v_uv - 0.5) * u_res;
  float a = screenDot(p + offset * vec2(1.0,-0.35), 15.0, 0, tooth);
  float b = screenDot(p - offset * vec2(0.8,0.5), 75.0, 1, tooth);
  // 각 판은 빛을 흡수한다. 투명한 곳은 밑색이 그대로 비친다.
  c = u_paper * mix(vec3(1), u_inkA, a) * mix(vec3(1), u_inkB, b);
  if (u_inks > 0.5) {
    float yellow = screenDot(p + offset * vec2(-0.25,1.0), 45.0, 2, tooth);
    c *= mix(vec3(1), u_inkC, yellow);
  }
  c += tooth * u_grain * (0.1 + 0.18 * c);
`, `
float screenDot(vec2 p, float angle, int channel, float tooth) {
  float pitch = max(1.0, u_cell * u_px);
  mat2 rotation = rotB(radians(angle));
  vec2 local = fract(rotation * p / pitch + 0.5) - 0.5;
  // 판과 망점 중심을 함께 옮긴다. 같은 점 안에서는 원본을 한 위치에서만 읽는다.
  vec2 center = p - transpose(rotation) * local * pitch;
  vec3 rgb = texture(u_tex, 0.5 + center / u_res).rgb;
  float tone = 1.0 - mix(rgb[channel], luma(rgb), u_inks > 0.5 ? 0.12 : 0.36);
  tone = smoothstep(0.03, 0.95, tone + 0.12 * u_grain * tooth);
  // 중간톤 이후에는 원형 잉크 점이 합쳐지고 종이색 구멍이 작아진다.
  vec2 corner = 0.5 - abs(local);
  float screen = mix(3.141593 * dot(local,local), 1.0 - 3.141593 * dot(corner,corner),
                     smoothstep(0.28, 0.72, tone));
  float aa = min(0.4, 0.95 / pitch);
  float coverage = smoothstep(screen - aa, screen + aa, tone * (1.0 + 2.0 * aa) - aa);
  return mix(tone, coverage, smoothstep(1.0, 3.0, pitch));
}`);
