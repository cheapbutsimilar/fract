// TrackingHUD 드로잉 (2D 캔버스 → 텍스처 → WebGL 글로우 합성). SVG 내보내기도 같은 지오메트리를 쓴다.
import type { HudParams } from '../state/types';
import type { Track } from './tracker';
import { FONT_MONO } from './typo';
import { magpieLayout, magpieUnit } from '../fx/magpie';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

const pad4 = (v: number): string => Math.max(0, Math.round(v)).toString().padStart(4, '0');

/** 화면 밖으로 나가는 박스·타원·라벨을 프레임 안으로 되돌리는 상한 */
const MAX_BOX = 0.92;
/** 타원/레티클 반지름 상한(프레임 짧은 변 대비) — 큰 블롭이 화면을 덮는 것을 막는다 */
const MAX_ELLIPSE_R = 0.26;
const MAX_RETICLE_R = 0.22;
/** 모노스페이스(JetBrains Mono) 글자 폭 ≈ 0.6em — 측정 API 가 없는 SVG 경로의 라벨 폭 추정 */
const MONO_ADVANCE = 0.6;

/**
 * 트랙 하나의 그리기 지오메트리 (캔버스·SVG 공용).
 * x0/y0/bw/bh 는 "실제로 그리는 도형"의 바운딩 박스다 — 타원·레티클은 반지름 상한이 적용된 뒤의 크기이므로
 * 라벨과 연결선이 이 박스를 기준으로 붙으면 도형과 어긋나지 않는다.
 */
export interface HudGeom {
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  bw: number;
  bh: number;
}

/** 레티클의 바깥 점선 링·눈금까지 포함한 반경 */
export function reticleExtent(r: number, s: number, lw: number): number {
  return Math.max(r * 1.14, r + 7 * s + lw);
}

/**
 * 보조선 굵기: 1px 까지만 가늘어지고, 주선(lw)보다 굵어지지는 않는다.
 * 주선은 1px 로 자르지 않는다 — 작은 프리뷰에서 슬라이더 아래쪽이 뭉치고 내보낸 결과와 굵기가 달라진다.
 */
const fine = (lw: number, width: number): number => Math.min(lw, Math.max(1, width));

const clampCenter = (v: number, half: number, size: number): number =>
  half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, v));

export function hudGeom(t: Track, W: number, H: number, shape: HudParams['shape'], pulse = 0, lw = 1): HudGeom {
  const s = H / 1080;
  const grow = 1 + pulse * 0.1;
  let bw = Math.min(Math.max(10 * s, t.w * W * grow), W * MAX_BOX);
  let bh = Math.min(Math.max(10 * s, t.h * H * grow), H * MAX_BOX);
  let hx = bw / 2;
  let hy = bh / 2;
  if (shape === 'ellipse') {
    // 두 반지름에 같은 배율을 적용해 박스의 종횡비를 유지한다
    const cap = Math.min(W, H) * MAX_ELLIPSE_R;
    const k = Math.min(1, cap / Math.max(bw / 2, bh / 2));
    bw *= k;
    bh *= k;
    hx = bw / 2;
    hy = bh / 2;
  } else if (shape === 'reticle') {
    const r = Math.min(Math.max(bw, bh) / 2, Math.min(W, H) * MAX_RETICLE_R);
    bw = bh = r * 2;
    // 링·눈금까지 프레임 안에 들어오도록 중심을 클램프한다
    hx = hy = reticleExtent(r, s, lw);
  }
  const cx = clampCenter((t.x + t.w / 2) * W, hx, W);
  const cy = clampCenter((t.y + t.h / 2) * H, hy, H);
  return { cx, cy, bw, bh, x0: cx - bw / 2, y0: cy - bh / 2 };
}

export interface HudLabelLayout {
  /** ID 태그(배경 사각형 + 글자) */
  id?: { x: number; y: number; w: number; h: number; textX: number; textY: number };
  coords?: { x: number; y: number };
  conf?: { x: number; y: number };
}

/**
 * ID / X-Y / CONF 라벨 위치 (캔버스·SVG 공용). 도형 바운딩 박스에 붙이고 항상 프레임 안에 둔다.
 * 하단 가장자리에서는 줄 전체를 위로 올려 X-Y 줄과 CONF 줄이 겹치지 않게 한다.
 */
export function hudLabels(
  g: HudGeom,
  W: number,
  H: number,
  fs: number,
  p: Pick<HudParams, 'showId' | 'showCoords' | 'showConf'>,
  widths: { id: number; coords: number; conf: number },
  reserve = labelSpace(),
): HudLabelLayout {
  const s = H / 1080;
  const pad = 3 * s;
  const edge = 2 * s;
  const fitX = (w: number, x: number): number => Math.max(edge, Math.min(W - w - edge, x));
  const out: HudLabelLayout = {};
  if (p.showId) {
    const w = widths.id + pad * 2;
    const h = fs + pad * 2;
    const base = Math.max(h + edge, Math.min(H - edge, g.y0 - 4 * s));
    const x = fitX(w, g.x0);
    out.id = { x, y: base - h, w, h, textX: x + pad, textY: base - pad - fs * 0.14 };
  }
  if (p.showCoords || p.showConf) {
    const confInline = p.showConf && (!p.showCoords || g.bw > widths.conf * 2.4);
    const twoLines = p.showConf && !confInline;
    const gap = fs * 1.25;
    let by = g.y0 + g.bh + fs + 4 * s;
    const last = by + (twoLines ? gap : 0);
    const maxBase = H - 4 * s;
    if (last > maxBase) by -= last - maxBase;
    by = Math.max(fs + edge, by);
    if (p.showCoords) out.coords = { x: fitX(widths.coords, g.x0), y: by };
    if (p.showConf) {
      out.conf = confInline
        ? { x: fitX(widths.conf, g.x0 + g.bw - widths.conf), y: by }
        : { x: fitX(widths.conf, g.x0), y: by + gap };
    }
  }
  if (out.id && !reserve(out.id.x, out.id.y, out.id.w, out.id.h)) delete out.id;
  if (out.coords && !reserve(out.coords.x, out.coords.y - fs, widths.coords, fs)) delete out.coords;
  if (out.conf && !reserve(out.conf.x, out.conf.y - fs, widths.conf, fs)) delete out.conf;
  return out;
}

// 작은 미리보기에서는 밀집된 트랙의 좌표·신뢰도가 서로 덮이지 않도록 먼저 그린 라벨을 우선한다.
function labelSpace() {
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  return (x: number, y: number, w: number, h: number) => {
    if (taken.some(r => r.x < x + w && x < r.x + r.w && r.y < y + h && y < r.y + r.h)) return false;
    taken.push({ x, y, w, h });
    return true;
  };
}

const idText = (t: Track): string => `ID 0x${t.hex}`;
const coordsText = (g: HudGeom): string => `X ${pad4(g.cx)}  Y ${pad4(g.cy)}`;
const confText = (t: Track): string => `CONF ${t.conf.toFixed(2)}`;

/** 연결선 체인: x 순서로 정렬한 지오메트리 중심을 잇는다(클램프된 도형 중심과 일치) */
function linkChain(tracks: Track[], geoms: Map<Track, HudGeom>): { t: Track; g: HudGeom }[] {
  return tracks.map((t) => ({ t, g: geoms.get(t)! })).sort((a, b) => a.g.cx - b.g.cx);
}

function linkPath(
  width: number,
  kind: HudParams['link'],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  seed: number,
  time: number,
  pulse: number,
): string {
  if (kind === 'elbow' || kind === 'chamfer') {
    const offset = (Math.max(1, Math.round(width)) % 2) / 2;
    const snap = (v: number) => Math.round(v - offset) + offset;
    const x = snap(ax), y = snap(ay), u = snap(bx), v = snap(by);
    const mid = snap((x + u) / 2);
    const sign = Math.sign(v - y);
    const tick = Math.max(3, Math.round(width * 3));
    const cut = kind === 'elbow' ? 0 : Math.min(tick * 2, mid - x, u - mid, Math.floor(Math.abs(y - v) / 2));
    return `M${x} ${y} H${mid - cut} L${mid} ${y + sign * cut} V${v - sign * cut} L${mid + cut} ${v} H${u}`
      + ` M${x} ${y - tick}v${tick * 2} M${u} ${v - tick}v${tick * 2}`;
  }
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let path = `M${ax} ${ay}`;
  if (kind === 'curve') {
    const bend = len * 0.22 * (seed % 2 === 0 ? 1 : -1);
    return path + ` Q${(ax + bx) / 2 + nx * bend} ${(ay + by) / 2 + ny * bend} ${bx} ${by}`;
  } else if (kind === 'bolt') {
    const segs = Math.max(5, Math.min(18, Math.round(len / 26)));
    const tick = Math.floor(time * 14);
    const amp = len * 0.055 * (0.7 + pulse * 1.2);
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const env = Math.sin(f * Math.PI);
      const off = (hash(seed * 31.7 + i * 7.3 + tick * 3.1) - 0.5) * 2 * amp * env;
      path += ` L${ax + dx * f + nx * off} ${ay + dy * f + ny * off}`;
    }
  }
  return path + ` L${bx} ${by}`;
}

export function drawHud(
  ctx: Ctx2D,
  W: number,
  H: number,
  tracks: Track[],
  p: HudParams,
  pulse: number,
  time: number,
): void {
  ctx.clearRect(0, 0, W, H);
  if (!tracks.length) return;
  const s = H / 1080;
  const lw = p.lineWidth * s * (1 + pulse * 0.7);
  const fs = Math.max(Math.min(8, H / 36), 11 * s * p.textScale);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;
  ctx.font = `500 ${fs.toFixed(2)}px ${FONT_MONO}`;
  ctx.textBaseline = 'alphabetic';

  const reserve = labelSpace();
  const geoms = new Map<Track, HudGeom>();
  for (const t of tracks) geoms.set(t, hudGeom(t, W, H, p.shape, pulse, lw));

  // 블롭 간 연결선 (x 순서로 체인) — 클램프된 도형 중심끼리 잇는다
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = linkChain(tracks, geoms);
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = fine(lw, Math.round(lw * 0.7));
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const ax = a.g.cx;
      const ay = a.g.cy;
      const bx = b.g.cx;
      const by = b.g.cy;
      ctx.stroke(new Path2D(linkPath(ctx.lineWidth, p.link, ax, ay, bx, by, a.t.id * 13 + b.t.id, time, pulse)));
      const r = 2.5 * s + lw;
      ctx.fillRect(ax - r, ay - r, r * 2, r * 2);
      if (i === chain.length - 2) ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  for (const t of tracks) {
    const g = geoms.get(t)!;
    const { cx, cy, bw, bh, x0, y0 } = g;
    ctx.globalAlpha = Math.min(1, 0.35 + t.conf);
    ctx.lineWidth = lw;

    if (p.shape === 'rect') {
      ctx.strokeRect(x0, y0, bw, bh);
    } else if (p.shape === 'lframe') {
      const k = Math.max(6 * s, Math.min(42 * s, Math.min(bw, bh) * 0.24));
      ctx.beginPath();
      ctx.moveTo(x0, y0 + k);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + k, y0);
      ctx.moveTo(x0 + bw - k, y0);
      ctx.lineTo(x0 + bw, y0);
      ctx.lineTo(x0 + bw, y0 + k);
      ctx.moveTo(x0 + bw, y0 + bh - k);
      ctx.lineTo(x0 + bw, y0 + bh);
      ctx.lineTo(x0 + bw - k, y0 + bh);
      ctx.moveTo(x0 + k, y0 + bh);
      ctx.lineTo(x0, y0 + bh);
      ctx.lineTo(x0, y0 + bh - k);
      ctx.stroke();
    } else if (p.shape === 'cross') {
      const gap = Math.min(bw, bh) * 0.12;
      ctx.beginPath();
      ctx.moveTo(x0, cy);
      ctx.lineTo(cx - gap, cy);
      ctx.moveTo(cx + gap, cy);
      ctx.lineTo(x0 + bw, cy);
      ctx.moveTo(cx, y0);
      ctx.lineTo(cx, cy - gap);
      ctx.moveTo(cx, cy + gap);
      ctx.lineTo(cx, y0 + bh);
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha *= 0.45;
      ctx.lineWidth = fine(lw, lw * 0.6);
      ctx.strokeRect(x0, y0, bw, bh);
      ctx.restore();
      ctx.fillRect(cx - lw, cy - lw, lw * 2, lw * 2);
    } else if (p.shape === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(cx, cy, bw / 2, bh / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillRect(cx - lw, cy - lw, lw * 2, lw * 2);
    } else {
      const r = bw / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha *= 0.6;
      ctx.lineWidth = fine(lw, Math.round(lw * 0.7));
      ctx.setLineDash([6 * s, 8 * s]);
      ctx.lineDashOffset = -time * 28 * s;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 7 * s + lw, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      const tk = r * 0.28;
      ctx.beginPath();
      ctx.moveTo(cx - r - tk * 0.5, cy);
      ctx.lineTo(cx - r + tk, cy);
      ctx.moveTo(cx + r - tk, cy);
      ctx.lineTo(cx + r + tk * 0.5, cy);
      ctx.moveTo(cx, cy - r - tk * 0.5);
      ctx.lineTo(cx, cy - r + tk);
      ctx.moveTo(cx, cy + r - tk);
      ctx.lineTo(cx, cy + r + tk * 0.5);
      ctx.stroke();
      ctx.fillRect(cx - lw, cy - lw, lw * 2, lw * 2);
    }

    // 라벨은 도형 바운딩 박스 기준, 항상 프레임 안에 그린다
    const lay = hudLabels(g, W, H, fs, p, {
      id: p.showId ? ctx.measureText(idText(t)).width : 0,
      coords: p.showCoords ? ctx.measureText(coordsText(g)).width : 0,
      conf: p.showConf ? ctx.measureText(confText(t)).width : 0,
    }, reserve);
    if (lay.id) {
      ctx.fillStyle = p.color;
      ctx.fillRect(lay.id.x, lay.id.y, lay.id.w, lay.id.h);
      ctx.fillStyle = '#050505';
      ctx.fillText(idText(t), lay.id.textX, lay.id.textY);
      ctx.fillStyle = p.color;
    }
    if (lay.coords) ctx.fillText(coordsText(g), lay.coords.x, lay.coords.y);
    if (lay.conf) ctx.fillText(confText(t), lay.conf.x, lay.conf.y);
  }
  ctx.globalAlpha = 1;
}

const n2 = (v: number): string => (Math.round(v * 100) / 100).toString();

export function hudToSvg(W: number, H: number, tracks: Track[], p: HudParams): string {
  if (!tracks.length) return '';
  const s = H / 1080;
  const lw = p.lineWidth * s;
  const fs = Math.max(Math.min(8, H / 36), 11 * s * p.textScale);
  const textW = (str: string): number => str.length * fs * MONO_ADVANCE;
  const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const reserve = labelSpace();
  const geoms = new Map<Track, HudGeom>();
  for (const t of tracks) geoms.set(t, hudGeom(t, W, H, p.shape, 0, lw));
  let out = `  <g id="hud" fill="none" stroke="${esc(p.color)}" stroke-width="${n2(lw)}" font-family="${FONT_MONO.replace(/"/g, "'")}" font-size="${n2(fs)}">\n`;
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = linkChain(tracks, geoms);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i].g;
      const b = chain[i + 1].g;
      const width = fine(lw, Math.round(lw * 0.7));
      const path = linkPath(width, p.link, a.cx, a.cy, b.cx, b.cy, chain[i].t.id * 13 + chain[i+1].t.id, 0, 0);
      out += `    <path d="${path}" stroke-width="${n2(width)}" stroke-opacity="0.75"/>\n`;
    }
  }
  for (const t of tracks) {
    const g = geoms.get(t)!;
    const { cx, cy, bw, bh, x0, y0 } = g;
    if (p.shape === 'ellipse') {
      out += `    <ellipse cx="${n2(cx)}" cy="${n2(cy)}" rx="${n2(bw / 2)}" ry="${n2(bh / 2)}"/>\n`;
    } else if (p.shape === 'reticle') {
      out += `    <circle cx="${n2(cx)}" cy="${n2(cy)}" r="${n2(bw / 2)}"/>\n`;
    } else {
      out += `    <rect x="${n2(x0)}" y="${n2(y0)}" width="${n2(bw)}" height="${n2(bh)}"/>\n`;
    }
    const lay = hudLabels(g, W, H, fs, p, {
      id: textW(idText(t)),
      coords: textW(coordsText(g)),
      conf: textW(confText(t)),
    }, reserve);
    if (lay.id) {
      out += `    <rect x="${n2(lay.id.x)}" y="${n2(lay.id.y)}" width="${n2(lay.id.w)}" height="${n2(lay.id.h)}" fill="${esc(p.color)}" stroke="none"/>\n`;
      out += `    <text x="${n2(lay.id.textX)}" y="${n2(lay.id.textY)}" fill="#050505" stroke="none">${idText(t)}</text>\n`;
    }
    if (lay.coords) {
      out += `    <text x="${n2(lay.coords.x)}" y="${n2(lay.coords.y)}" fill="${esc(p.color)}" stroke="none">${coordsText(g)}</text>\n`;
    }
    if (lay.conf) {
      out += `    <text x="${n2(lay.conf.x)}" y="${n2(lay.conf.y)}" fill="${esc(p.color)}" stroke="none">${confText(t)}</text>\n`;
    }
  }
  out += '  </g>\n';
  return out;
}

// ── Specimen HUD (표본 계측) ──────────────────────────────────────────
export interface SpecimenParams {
  /** 프레임 너비를 나누는 눈금 수 */
  ticks: number;
  weight: number;
  speed: number;
  invert: boolean;
  color: string;
}

const HALO = 'rgba(2,5,10,0.7)';
const MAX_SPECIMENS = 6;

/**
 * 표본 계측 레이어: 프레임 가장자리 눈금자, 주 피사체의 박스와 크로스헤어, 피크 지점 마커.
 * 트랙·박스 지오메트리·좌표 표기는 TrackingHUD 와 같다. 표시하는 글자는 좌표와 피크 수치뿐이다.
 */
export function drawSpecimen(ctx: Ctx2D, W: number, H: number, tracks: Track[], p: SpecimenParams, pulse: number, time: number): void {
  ctx.clearRect(0, 0, W, H);
  const s = H / 1080;
  const lw = p.weight * s * (1 + pulse * 0.5);
  const thin = fine(lw, lw * 0.5);
  const fs = Math.max(Math.min(8, H / 36), 16 * s);
  const phase = time * p.speed;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.font = `500 ${fs.toFixed(2)}px ${FONT_MONO}`;
  ctx.textBaseline = 'alphabetic';

  // 밝은 열 영역 위에서도 읽히도록 모든 선과 글자 밑에 어두운 테두리를 깐다.
  const stroke = (path: Path2D, width: number, alpha: number): void => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = HALO;
    ctx.lineWidth = width + Math.max(1, 2 * s) * Math.min(1, width);
    ctx.stroke(path);
    ctx.strokeStyle = p.color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  const text = (str: string, x: number, y: number, alpha: number): void => {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = HALO;
    ctx.lineWidth = Math.max(1.5, 3 * s);
    ctx.strokeText(str, x, y);
    ctx.fillStyle = p.color;
    ctx.fillText(str, x, y);
  };

  // 눈금자 — 5칸마다 중간, 10칸마다 큰 눈금과 픽셀 좌표. 작은 프리뷰에서는 3px 보다 촘촘해지지 않게 솎는다.
  let pitch = W / Math.max(1, Math.round(p.ticks));
  pitch *= Math.ceil(3 / pitch);
  const size = (i: number): number => Math.max(2, (i % 10 === 0 ? 17 : i % 5 === 0 ? 11 : 6) * s);
  const ruler = new Path2D();
  for (let i = 1; i * pitch < W; i++) {
    const x = i * pitch;
    ruler.moveTo(x, 0);
    ruler.lineTo(x, size(i));
    ruler.moveTo(x, H);
    ruler.lineTo(x, H - size(i));
  }
  for (let i = 1; i * pitch < H; i++) {
    const y = i * pitch;
    ruler.moveTo(0, y);
    ruler.lineTo(size(i), y);
    ruler.moveTo(W, y);
    ruler.lineTo(W - size(i), y);
  }
  stroke(ruler, Math.max(1, 1.1 * s), 0.72);
  // 가장 오래 추적한 트랙이 주 피사체다(정지 이미지에서는 검출 점수 1위). 나머지는 모서리와 점으로만 표시한다.
  const [main, ...others] = tracks.slice(0, MAX_SPECIMENS);
  const g = main && hudGeom(main, W, H, 'rect', pulse * 0.4, lw);
  const charW = fs * MONO_ADVANCE;
  const pad = 3 * s;
  const tagW = charW * 4 + pad * 2;
  const rim = size(10);
  if (pitch * 10 > charW * 6) {
    // 주 피사체의 좌표 표시와 겹치는 숫자는 비운다
    for (let x = pitch * 10; x < W - tagW; x += pitch * 10) {
      if (!g || Math.abs(x + tagW / 2 - g.cx) > tagW * 1.15) text(pad4(x), x + 3 * s, rim + fs * 0.35, 0.85);
    }
    for (let y = pitch * 10; y < H - fs * 2; y += pitch * 10) {
      if (!g || Math.abs(y - g.cy) > fs * 1.6) text(pad4(y), rim + 4 * s, y + fs * 0.36, 0.85);
    }
  }
  if (!g) {
    ctx.globalAlpha = 1;
    return;
  }

  const peakOf = (t: Track): { x: number; y: number; v: number } | null => {
    const at = p.invert ? t.cold : t.hot;
    return at ? { x: at.x * W, y: at.y * H, v: p.invert ? 1 - at.v : at.v } : null;
  };
  const corners = (g: HudGeom, k: number): Path2D => {
    const { x0, y0, bw, bh } = g;
    const x1 = x0 + bw;
    const y1 = y0 + bh;
    return new Path2D(
      `M${x0} ${y0 + k}V${y0}H${x0 + k}M${x1 - k} ${y0}H${x1}V${y0 + k}M${x1} ${y1 - k}V${y1}H${x1 - k}M${x0 + k} ${y1}H${x0}V${y1 - k}`,
    );
  };

  for (const t of others) {
    const box = hudGeom(t, W, H, 'rect', 0, thin);
    stroke(corners(box, Math.max(3, Math.min(box.bw, box.bh, 120 * s) * 0.2)), thin, 0.6);
    const peak = peakOf(t);
    if (peak) {
      const r = Math.max(1.5, 3 * s);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = p.color;
      ctx.fillRect(peak.x - r, peak.y - r, r * 2, r * 2);
    }
  }

  const { cx, cy, x0, y0, bw, bh } = g;
  const x1 = x0 + bw;
  const y1 = y0 + bh;
  const alpha = Math.min(1, 0.35 + main.conf);

  // 박스 안을 오르내리는 계측선
  const sweep = Math.abs(((phase * 0.22 + 0.62) % 1) * 2 - 1);
  const down = (phase * 0.22 + 0.62) % 1 >= 0.5;
  const sy = y0 + bh * sweep;
  const tail = Math.min(bh * 0.3, 120 * s) * (down ? -1 : 1);
  const fade = ctx.createLinearGradient(0, sy, 0, sy + tail);
  fade.addColorStop(0, p.color);
  fade.addColorStop(1, p.color + '00');
  ctx.globalAlpha = 0.2 * alpha;
  ctx.fillStyle = fade;
  const ty = Math.max(y0, Math.min(sy, sy + tail));
  ctx.fillRect(x0, ty, bw, Math.min(y1, Math.max(sy, sy + tail)) - ty);
  ctx.globalAlpha = 0.75 * alpha;
  ctx.fillStyle = p.color;
  ctx.fillRect(x0, sy - thin / 2, bw, thin);

  // 크로스헤어: 눈금자에서 박스까지 이어지는 얇은 선 + 박스 중심의 십자
  const gap = 6 * s + lw;
  const arm = Math.max(4, Math.min(bw, bh, 150 * s) * 0.16);
  stroke(new Path2D(
    `M${rim} ${cy}H${Math.max(rim, x0 - gap)}M${Math.min(W - rim, x1 + gap)} ${cy}H${W - rim}`
    + `M${cx} ${rim}V${Math.max(rim, y0 - gap)}M${cx} ${Math.min(H - rim, y1 + gap)}V${H - rim}`,
  ), thin, 0.5 * alpha);
  stroke(new Path2D(
    `M${cx - arm} ${cy}H${cx - arm * 0.3}M${cx + arm * 0.3} ${cy}H${cx + arm}M${cx} ${cy - arm}V${cy - arm * 0.3}M${cx} ${cy + arm * 0.3}V${cy + arm}`,
  ), lw, alpha);

  // 박스: 굵은 모서리 + 변을 따라 이어지는 미세 눈금
  const k = Math.max(5, Math.min(54 * s, Math.min(bw, bh) * 0.2));
  const edge = new Path2D();
  const len = Math.max(2, 6 * s);
  for (let x = x0 + k + pitch; x < x1 - k; x += pitch) {
    edge.moveTo(x, y0);
    edge.lineTo(x, y0 + len);
    edge.moveTo(x, y1);
    edge.lineTo(x, y1 - len);
  }
  for (let y = y0 + k + pitch; y < y1 - k; y += pitch) {
    edge.moveTo(x0, y);
    edge.lineTo(x0 + len, y);
    edge.moveTo(x1, y);
    edge.lineTo(x1 - len, y);
  }
  stroke(edge, thin, 0.7 * alpha);
  stroke(corners(g, k), lw * 1.35, alpha);

  // 채워진 태그 — 박스 중심의 좌표(눈금자 위)와 피크 수치에 쓴다
  const tag = (str: string, x: number, y: number): void => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.fillRect(x, y, charW * str.length + pad * 2, fs + pad * 2);
    ctx.fillStyle = '#05070b';
    ctx.fillText(str, x + pad, y + pad + fs * 0.84);
  };
  tag(pad4(cx), Math.max(0, Math.min(W - tagW, cx - tagW / 2)), 0);
  tag(pad4(cy), 0, Math.max(0, Math.min(H - fs - pad * 2, cy - fs / 2 - pad)));

  // 피크 지점: 조준 고리 + 퍼지는 파동 + 열 수치
  const peak = peakOf(main);
  if (peak) {
    const r = Math.max(3, 9 * s + lw);
    const wave = phase * 0.7 - Math.floor(phase * 0.7);
    const ring = new Path2D();
    ring.arc(peak.x, peak.y, r * (1 + 2.2 * wave), 0, Math.PI * 2);
    stroke(ring, thin, 0.7 * (1 - wave) * alpha);
    const mark = new Path2D();
    mark.arc(peak.x, peak.y, r, 0, Math.PI * 2);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      mark.moveTo(peak.x + dx * r, peak.y + dy * r);
      mark.lineTo(peak.x + dx * r * 1.8, peak.y + dy * r * 1.8);
    }
    const label = `${Math.round(peak.v * 100)}%`;
    const side = peak.x + r * 5 + charW * 5 > W ? -1 : 1;
    const up = peak.y - r * 5 < rim + fs * 2 ? 1 : -1;
    const lx = peak.x + side * r * 3;
    const ly = peak.y + up * r * 3;
    mark.moveTo(peak.x + side * r * 1.15, peak.y + up * r * 1.15);
    mark.lineTo(lx, ly);
    mark.lineTo(lx + side * r, ly);
    stroke(mark, lw, alpha);
    tag(label, side > 0 ? lx + r : lx - r - charW * label.length - pad * 2, ly - fs / 2 - pad);
    ctx.fillStyle = p.color;
    ctx.fillRect(peak.x - lw, peak.y - lw, lw * 2, lw * 2);
  }
  ctx.globalAlpha = 1;
}

// ── Magpie 연결선 ─────────────────────────────────────────────────────
export interface MagpieParams {
  count: number;
  boxSize: number;
  shuffle: number;
  /** 0 Chain · 1 To source · 2 Hub · 3 None */
  connectors: number;
  linkStyle: number;
  lineWidth: number;
  color: string;
}

/** linkStyle 옵션 순서와 같다 */
const MAGPIE_LINKS: HudParams['link'][] = ['line', 'elbow', 'chamfer', 'curve', 'bolt'];

/**
 * 두 중심을 잇는 선이 상자 밖으로 나오는 양 끝점. ra·rb 는 중심에서 끝점까지의 거리(점이면 0)다.
 * 선이 상자에 모두 가려지면 null.
 */
function magpieEnds(a: Point, b: Point, ra: number, rb: number, ortho: boolean): [Point, Point] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const span = Math.max(Math.abs(dx), Math.abs(dy));
  if (span <= ra + rb) return null;
  if (!ortho) {
    return [{ x: a.x + (dx * ra) / span, y: a.y + (dy * ra) / span }, { x: b.x - (dx * rb) / span, y: b.y - (dy * rb) / span }];
  }
  if (Math.abs(dx) > ra + rb) {
    const side = Math.sign(dx);
    return [{ x: a.x + side * ra, y: a.y }, { x: b.x - side * rb, y: b.y }];
  }
  // 위아래로 놓여 옆면끼리 마주 보지 않으면 수직선으로 잇는다.
  const x = a.x + (ra + rb ? (dx * ra) / (ra + rb) : 0);
  const side = Math.sign(dy);
  return [{ x, y: a.y + side * ra }, { x, y: b.y - side * rb }];
}

interface Point {
  x: number;
  y: number;
}

/**
 * Magpie 상자의 연결선 레이어. 셰이더가 상자 밖에만 합성하므로 상자를 덮지 않는다.
 * 끝점을 상자 중심에 두면 앵커와 틱이 상자에 가려지므로 상자 바깥 변에 붙인다.
 */
export function drawMagpieLinks(ctx: Ctx2D, W: number, H: number, p: MagpieParams, time: number, pulse: number): void {
  ctx.clearRect(0, 0, W, H);
  const s = H / 1080;
  const unit = magpieUnit(H);
  const { half, boxes } = magpieLayout(p.count, p.boxSize, p.shuffle, W, H, unit);
  const kind = MAGPIE_LINKS[p.linkStyle] ?? 'line';
  const ortho = kind === 'elbow' || kind === 'chamfer';
  const lw = p.lineWidth * s * (1 + pulse * 0.7);
  // 직각선은 정수 굵기라야 linkPath 의 픽셀 스냅이 선명하게 떨어진다.
  const width = ortho && lw > 1 ? Math.round(lw) : lw;
  // 셰이더가 칠하는 상자의 바깥 변(테두리 포함)
  const edge = Math.floor(half + unit + 0.5);
  const r = 2.5 * s + lw;
  ctx.globalAlpha = 1;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.lineWidth = width;
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;

  const anchor = (at: Point, size = r): void => ctx.fillRect(at.x - size, at.y - size, size * 2, size * 2);
  const link = (ends: [Point, Point], seed: number): void => {
    // linkPath 의 모따기는 왼쪽에서 오른쪽으로 가는 선을 전제로 한다.
    const [a, b] = ends[0].x <= ends[1].x ? ends : [ends[1], ends[0]];
    ctx.stroke(new Path2D(linkPath(width, kind, a.x, a.y, b.x, b.y, seed, time, pulse)));
  };

  if (p.connectors === 0) {
    for (let i = 1; i < boxes.length; i++) {
      const ends = magpieEnds(boxes[i - 1], boxes[i], edge + r, edge + r, ortho);
      if (!ends) continue;
      link(ends, i);
      ends.forEach((at) => anchor(at));
    }
  } else if (p.connectors === 1) {
    boxes.forEach((box, i) => {
      const at = { x: box.sx, y: box.sy };
      const ends = magpieEnds(box, at, edge + (ortho ? width / 2 : 0), 0, ortho);
      if (ends) link(ends, i);
      anchor(at, 1.5 * s + lw);
    });
  } else if (p.connectors === 2 && boxes.length) {
    const hub = { x: W / 2, y: H / 2 };
    boxes.forEach((box, i) => {
      const ends = magpieEnds(box, hub, edge + r, 0, ortho);
      if (!ends) return;
      link(ends, i);
      anchor(ends[0]);
    });
    anchor(hub);
  }
}
