// BabyTrack HUD 드로잉 (2D 캔버스 → 텍스처 → WebGL 글로우 합성). SVG 내보내기도 같은 지오메트리를 쓴다.
import type { HudParams } from '../state/types';
import type { Track } from './tracker';
import { FONT_MONO } from './typo';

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
  return out;
}

const idText = (t: Track): string => `ID 0x${t.hex}`;
const coordsText = (g: HudGeom): string => `X ${pad4(g.cx)}  Y ${pad4(g.cy)}`;
const confText = (t: Track): string => `CONF ${t.conf.toFixed(2)}`;

/** 연결선 체인: x 순서로 정렬한 지오메트리 중심을 잇는다(클램프된 도형 중심과 일치) */
function linkChain(tracks: Track[], geoms: Map<Track, HudGeom>): { t: Track; g: HudGeom }[] {
  return tracks.map((t) => ({ t, g: geoms.get(t)! })).sort((a, b) => a.g.cx - b.g.cx);
}

function linkPath(
  ctx: Ctx2D,
  kind: HudParams['link'],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  seed: number,
  time: number,
  pulse: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  if (kind === 'curve') {
    const bend = len * 0.22 * (seed % 2 === 0 ? 1 : -1);
    ctx.quadraticCurveTo((ax + bx) / 2 + nx * bend, (ay + by) / 2 + ny * bend, bx, by);
  } else if (kind === 'bolt') {
    const segs = Math.max(5, Math.min(18, Math.round(len / 26)));
    const tick = Math.floor(time * 14);
    const amp = len * 0.055 * (0.7 + pulse * 1.2);
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const env = Math.sin(f * Math.PI);
      const off = (hash(seed * 31.7 + i * 7.3 + tick * 3.1) - 0.5) * 2 * amp * env;
      ctx.lineTo(ax + dx * f + nx * off, ay + dy * f + ny * off);
    }
    ctx.lineTo(bx, by);
  } else {
    ctx.lineTo(bx, by);
  }
  ctx.stroke();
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
  const lw = Math.max(1, p.lineWidth * s * (1 + pulse * 0.7));
  const fs = Math.max(8, 11 * s * p.textScale);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;
  ctx.font = `500 ${fs.toFixed(2)}px ${FONT_MONO}`;
  ctx.textBaseline = 'alphabetic';

  const geoms = new Map<Track, HudGeom>();
  for (const t of tracks) geoms.set(t, hudGeom(t, W, H, p.shape, pulse, lw));

  // 블롭 간 연결선 (x 순서로 체인) — 클램프된 도형 중심끼리 잇는다
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = linkChain(tracks, geoms);
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(1, lw * 0.7);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const ax = a.g.cx;
      const ay = a.g.cy;
      const bx = b.g.cx;
      const by = b.g.cy;
      linkPath(ctx, p.link, ax, ay, bx, by, a.t.id * 13 + b.t.id, time, pulse);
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
      ctx.lineWidth = Math.max(1, lw * 0.6);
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
      ctx.lineWidth = Math.max(1, lw * 0.7);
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
    });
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
  const lw = Math.max(1, p.lineWidth * s);
  const fs = Math.max(8, 11 * s * p.textScale);
  const textW = (str: string): number => str.length * fs * MONO_ADVANCE;
  const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const geoms = new Map<Track, HudGeom>();
  for (const t of tracks) geoms.set(t, hudGeom(t, W, H, p.shape, 0, lw));
  let out = `  <g id="hud" fill="none" stroke="${esc(p.color)}" stroke-width="${n2(lw)}" font-family="${FONT_MONO.replace(/"/g, "'")}" font-size="${n2(fs)}">\n`;
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = linkChain(tracks, geoms);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i].g;
      const b = chain[i + 1].g;
      out += `    <line x1="${n2(a.cx)}" y1="${n2(a.cy)}" x2="${n2(b.cx)}" y2="${n2(b.cy)}" stroke-opacity="0.75"/>\n`;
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
    });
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
