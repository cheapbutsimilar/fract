import { adjustment } from './adjustments';
import { col, f, sel, type FxModule } from './params';

// 정규화 좌표(y-up). xy는 상자 위치, zw는 확대할 원본 지점이다.
const ANCHOR = [
  [0.10, 0.73, 0.54, 0.91], [0.47, 0.62, 0.18, 0.77],
  [0.88, 0.90, 0.38, 0.33], [0.79, 0.29, 0.05, 0.13],
  [0.26, 0.13, 0.71, 0.62], [0.53, 0.05, 0.12, 0.45],
  [0.96, 0.57, 0.33, 0.18], [0.35, 0.97, 0.51, 0.72],
  [0.01, 0.36, 0.89, 0.42], [0.55, 0.34, 0.45, 0.55],
];

export interface MagpieLayout {
  /** 상자 한 변의 절반(테두리 제외) */
  half: number;
  /** 캔버스 좌표(px, y-down). x·y는 상자 중심, sx·sy는 확대할 원본 지점 */
  boxes: { x: number; y: number; sx: number; sy: number }[];
}

/** 테두리·숫자 태그의 기본 단위(px) */
export const magpieUnit = (H: number): number => Math.max(1, Math.round(H / 540));

/** 프레임마다 같은 배치. 셰이더의 상자와 연결선 오버레이(engine/hud.ts)가 이 값을 함께 쓴다. */
export function magpieLayout(count: number, boxSize: number, shuffle: number, W: number, H: number, unit: number): MagpieLayout {
  const half = 0.5 * boxSize * Math.min(W, H);
  const margin = half + unit * 3;
  const seed = Math.round(shuffle);
  const at = (v: number, step: number, size: number): number => {
    const k = v + seed * step;
    return margin + (size - margin * 2) * (k - Math.floor(k));
  };
  return {
    half,
    boxes: ANCHOR.slice(0, Math.max(0, Math.round(count))).map(([x, y, sx, sy]) => ({
      x: Math.floor(at(x, 0.317, W)),
      y: H - Math.floor(at(y, 0.463, H)),
      sx: at(sx, 0.573, W),
      sy: H - at(sy, 0.733, H),
    })),
  };
}

// 3×5 비트 숫자. 작은 프리뷰에서도 한 칸은 최소 한 픽셀을 차지한다.
const digits = [
  '111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
  '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111',
].map(bits => parseInt(bits, 2));

const fx = adjustment({
  kind: 'magpie', label: 'Magpie', cat: 'composite',
  blurb: '화면 일부를 확대해 연결선과 숫자가 달린 추적 상자에 표시합니다',
  params: [
    f('count', 'Boxes', 1, 10, 5, 1),
    f('boxSize', 'Box Size', 0.05, 0.5, 0.21),
    f('magnify', 'Magnify', 1, 10, 2.4, 0.1, '×'),
    f('shuffle', 'Shuffle', 0, 100, 0, 1),
    sel('mode', 'Mode', ['Zoom', 'Mono', 'Invert', 'Thermal', 'Pixel', 'Blur']),
    sel('connectors', 'Connector Lines', ['Chain', 'To source', 'Hub', 'None']),
    sel('linkStyle', 'Link Style', ['Straight', 'Elbow', 'Chamfer', 'Curve', 'Bolt']),
    f('lineWidth', 'Line Width', 0.5, 5, 1.5, 0.1),
    sel('readout', 'Readout', ['Brightness', 'Number', 'Off']),
  ],
  colors: [col('lineColor', 'Line Color', '#dbff40')],
}, `
  vec2 p = v_uv * u_res;
  float halfSide = u_frame.x, unit = u_frame.y;
  vec3 accent = vec3(0.86, 1.0, 0.25);

  int box = 0;
  vec2 q = vec2(0), origin = vec2(0);
  for (int i = 0; i < u_spotCount; ++i) {
    // 배치는 y-down 이다.
    vec2 center = vec2(u_spots[i].x, u_res.y - u_spots[i].y);
    vec2 sampleAt = vec2(u_spots[i].z, u_res.y - u_spots[i].w);
    vec2 delta = p - center;
    if (max(abs(delta.x), abs(delta.y)) <= halfSide + unit) {
      box = i + 1;
      origin = sampleAt;
      q = delta;
    }
  }

  // 겹친 영역은 맨 위 상자 한 번만 샘플링한다. 연결선은 상자 밖에만 합성해 항상 상자 뒤에 놓인다.
  if (box == 0) {
    if (u_connectors < 2.5) {
      vec4 link = texture(u_hud, v_uv);
      c = base * (1.0 - link.a) + link.rgb;
    }
  } else {
    vec2 edge = abs(q) - halfSide;
    float d = max(edge.x, edge.y);
    vec2 local = u_mode == 4.0 ? (floor(q / (7.0 * unit)) + 0.5) * (7.0 * unit) : q;
    vec2 uv = (origin + local / u_magnify) / u_res;
    c = texture(u_tex, uv).rgb;
    if (u_mode == 1.0) c = vec3(luma(c));
    if (u_mode == 2.0) c = 1.0 - c;
    if (u_mode == 3.0) {
      float t = luma(c);
      c = smoothstep(vec3(0.15,0.45,0.76), vec3(0.54,0.85,1.0), vec3(t));
      c.b += 0.85 * (1.0 - smoothstep(0.25,0.66,t));
    }
    if (u_mode == 5.0) {
      vec2 b = 2.5 * unit / u_res;
      c = (c + texture(u_tex, uv+b).rgb + texture(u_tex, uv-b).rgb
           + texture(u_tex, uv+b*vec2(1,-1)).rgb + texture(u_tex, uv+b*vec2(-1,1)).rgb) * 0.2;
    }
    bool corner = min(edge.x, edge.y) > -6.0 * unit;
    c = mix(c, corner ? accent : vec3(1.0), smoothstep(-unit * (corner ? 2.0 : 0.65), 0.0, d));
    vec2 tag = floor((vec2(q.x, -q.y) + floor(halfSide)) / unit);
    if (u_readout < 1.5 && all(greaterThanEqual(tag, vec2(0))) && tag.x < 15.0 && tag.y < 9.0) {
      int value = u_readout < 0.5 ? int(luma(texture(u_tex, origin / u_res).rgb) * 100.0 + 0.5) : box;
      ivec2 xy = ivec2(tag) - 2;
      int digit = xy.x < 4 ? value / 100 : (xy.x < 8 ? value / 10 : value) % 10;
      bool ink = xy.x >= 0 && xy.x % 4 < 3 && xy.y >= 0 && xy.y < 5;
      int bit = clamp(14 - xy.y * 3 - xy.x % 4, 0, 14);
      c = ink && ((DIGITS[digit] >> bit) & 1) == 1 ? vec3(0.015) : accent;
    }
  }
`, `
const int DIGITS[10] = int[10](${digits.join(', ')});
uniform sampler2D u_hud;
uniform int u_spotCount;
uniform vec4 u_spots[10];
uniform vec2 u_frame;`);

export const magpie: FxModule = { ...fx, source: { ...fx.source, magpie: true } };
