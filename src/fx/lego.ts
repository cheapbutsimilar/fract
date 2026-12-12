// LEGO — 벽돌 격자 위에 솟은 원형 스터드(하이라이트·방향성 그림자)를 얹고
// 벽돌 색을 클래식 레고 팔레트로 양자화하는 장난감 표면 셰이더.
import { FX } from '../engine/glsl';
import { LIB_A } from './libA';
import { col, f, sel, type FxModule } from './params';

const MAIN = `${FX}
${LIB_A}
uniform float u_stud;
uniform float u_brick;
uniform float u_stagger;
uniform float u_seam;
uniform float u_relief;
uniform float u_angle;
uniform float u_gloss;
uniform float u_palette;
uniform float u_saturate;
uniform float u_contrast;
uniform float u_pulse;
uniform vec3 u_base;

// 클래식 레고 15색
vec3 legoCol(int i) {
  if (i == 0) return vec3(0.788, 0.102, 0.035);  // Bright Red
  if (i == 1) return vec3(0.0, 0.333, 0.749);    // Bright Blue
  if (i == 2) return vec3(0.949, 0.804, 0.216);  // Bright Yellow
  if (i == 3) return vec3(0.137, 0.471, 0.255);  // Dark Green
  if (i == 4) return vec3(0.957, 0.957, 0.957);  // White
  if (i == 5) return vec3(0.020, 0.075, 0.114);  // Black
  if (i == 6) return vec3(0.996, 0.541, 0.094);  // Bright Orange
  if (i == 7) return vec3(0.353, 0.576, 0.859);  // Medium Blue
  if (i == 8) return vec3(0.733, 0.914, 0.043);  // Lime
  if (i == 9) return vec3(0.506, 0.0, 0.482);    // Bright Purple
  if (i == 10) return vec3(0.894, 0.804, 0.620); // Tan
  if (i == 11) return vec3(0.424, 0.431, 0.408); // Dark Bluish Gray
  if (i == 12) return vec3(0.631, 0.647, 0.663); // Light Bluish Gray
  if (i == 13) return vec3(0.0, 0.561, 0.608);   // Dark Turquoise
  return vec3(0.345, 0.165, 0.071);              // Reddish Brown
}

vec3 legoNearest(vec3 c) {
  vec3 best = legoCol(0);
  float bd = 1e9;
  for (int i = 0; i < 15; i++) {
    vec3 p = legoCol(i);
    vec3 d = c - p;
    float dd = d.r * d.r * 1.6 + d.g * d.g * 2.4 + d.b * d.b * 0.9;
    if (dd < bd) { bd = dd; best = p; }
  }
  return best;
}

vec3 brickTap(vec2 fc) { return texture(u_tex, clamp(fc / u_res, 0.0, 1.0)).rgb; }

void main() {
  vec3 base = texture(u_tex, v_uv).rgb;
  float pulse = (u_bass * 0.7 + u_react * 0.3) * u_pulse;
  float S = max(u_stud * u_px, 3.0);
  float B = max(floor(u_brick + 0.5), 1.0);
  float aa = max(u_px, 0.75) / S;
  vec2 fc = v_uv * u_res;

  float row = floor(fc.y / S);
  float offs = step(1.0, mod(row, 2.0)) * step(0.5, u_stagger) * 0.5;
  vec2 gp = vec2(fc.x / S + offs, fc.y / S);
  vec2 brickId = vec2(floor(gp.x / B), row);
  vec2 pStud = fract(gp) - 0.5;

  // 벽돌 색: 벽돌 안 세 지점 평균 → 색 양자화
  vec2 bc = vec2((brickId.x + 0.5) * B - offs, row + 0.5) * S;
  vec2 wide = vec2(B * S * 0.3, 0.0);
  vec3 bcol = (brickTap(bc) + brickTap(bc - wide) + brickTap(bc + wide)) * (1.0 / 3.0);
  bcol = toneRGB(bcol, u_contrast, 0.0);
  bcol = mix(vec3(luma(bcol)), bcol, 1.0 + u_saturate * 1.4);
  if (u_palette > 0.5) bcol = legoNearest(clamp(bcol, 0.0, 1.0));

  // 스터드 돔
  float R = 0.36;
  float r = length(pStud) / R;
  float inStud = 1.0 - smoothstep(1.0 - aa * 2.0, 1.0 + aa * 2.0, r);
  float z = sqrt(max(1.0 - r * r, 0.0));
  float hgt = (1.0 + pulse * 0.15) * u_relief;
  vec3 nStud = normalize(vec3(pStud / R * hgt, max(z, 0.12)));
  vec3 n = normalize(mix(vec3(0.0, 0.0, 1.0), nStud, inStud));

  float a = radians(u_angle);
  vec3 L = normalize(vec3(cos(a), sin(a), 0.85));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float diff = clamp(dot(n, L), 0.0, 1.0);
  float spec = pow(clamp(dot(n, H), 0.0, 1.0), 42.0) * u_gloss;

  // 스터드가 만드는 방향성 그림자: 광원 반대쪽 스터드 그림자 자리에 어둠을 얹는다
  vec2 q = pStud + normalize(L.xy + vec2(1e-4)) * 0.62;
  vec2 ql = q - floor(q + 0.5);
  float sr = length(ql) / R;
  float shadow = 1.0 - (1.0 - smoothstep(0.92, 1.18, sr)) * 0.5;
  shadow = mix(shadow, 1.0, inStud);

  // 벽돌 이음매
  float bx = gp.x / B;
  float dx = min(fract(bx), 1.0 - fract(bx)) * B * S;
  float dy = min(fract(fc.y / S), 1.0 - fract(fc.y / S)) * S;
  float seamPx = max(u_seam * S * 0.09, 0.5) + aa * S;
  float seam = smoothstep(seamPx, seamPx + max(u_px * 1.4, 0.8), min(dx, dy));

  // 스터드 밑동 홈
  float groove = exp(-pow((r - 1.04) * 6.0, 2.0)) * 0.4 * (1.0 - inStud);

  vec3 c = bcol * (0.7 + 0.52 * diff) * shadow * (1.0 - groove);
  c += spec * vec3(1.0) * (0.55 + 0.45 * inStud);
  c = mix(u_base * 0.55, c, seam);
  o = vec4(mix(base, clamp(c, 0.0, 1.0), u_mix), 1.0);
}`;

export const lego: FxModule = {
  def: {
    kind: 'lego',
    label: 'LEGO',
    blurb: '벽돌 격자 · 원형 스터드 · 클래식 레고 팔레트',
    cat: 'material',
    params: [
      f('stud', 'Stud Size', 6, 64, 22, 0.5, 'px'),
      f('brick', 'Studs per Brick', 1, 6, 2, 1),
      sel('stagger', 'Brick Bond', ['Stacked', 'Running Bond']),
      f('seam', 'Seam Gap', 0, 1, 0.4),
      f('relief', 'Stud Relief', 0, 2, 1),
      f('angle', 'Light Angle', 0, 360, 130, 1, '°'),
      f('gloss', 'Gloss', 0, 1.5, 0.6),
      sel('palette', 'Palette', ['Source Colors', 'LEGO Classic']),
      f('saturate', 'Color Punch', 0, 1.5, 0.45),
      f('contrast', 'Contrast', 0.5, 2.5, 1.25),
      f('pulse', 'Audio Pulse', 0, 1, 0.25),
    ],
    colors: [col('base', 'Base', '#1a1a1f')],
  },
  source: { main: MAIN },
};
