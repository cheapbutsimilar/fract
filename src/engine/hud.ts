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

  // 블롭 간 연결선 (x 순서로 체인)
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = [...tracks].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = Math.max(1, lw * 0.7);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const ax = (a.x + a.w / 2) * W;
      const ay = (a.y + a.h / 2) * H;
      const bx = (b.x + b.w / 2) * W;
      const by = (b.y + b.h / 2) * H;
      linkPath(ctx, p.link, ax, ay, bx, by, a.id * 13 + b.id, time, pulse);
      const r = 2.5 * s + lw;
      ctx.fillRect(ax - r, ay - r, r * 2, r * 2);
      if (i === chain.length - 2) ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  for (const t of tracks) {
    const grow = 1 + pulse * 0.1;
    const cx = (t.x + t.w / 2) * W;
    const cy = (t.y + t.h / 2) * H;
    const bw = Math.max(10 * s, t.w * W * grow);
    const bh = Math.max(10 * s, t.h * H * grow);
    const x0 = cx - bw / 2;
    const y0 = cy - bh / 2;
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
      const r = Math.max(bw, bh) / 2;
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

    const tagPad = 3 * s;
    if (p.showId) {
      const label = `ID 0x${t.hex}`;
      const tw = ctx.measureText(label).width;
      const ty = Math.max(fs + tagPad * 2, y0 - 4 * s);
      ctx.fillStyle = p.color;
      ctx.fillRect(x0, ty - fs - tagPad * 2, tw + tagPad * 2, fs + tagPad * 2);
      ctx.fillStyle = '#050505';
      ctx.fillText(label, x0 + tagPad, ty - tagPad - fs * 0.14);
      ctx.fillStyle = p.color;
    }
    const by = Math.min(H - 3 * s, y0 + bh + fs + 4 * s);
    if (p.showCoords) {
      ctx.fillText(`X ${pad4(cx)}  Y ${pad4(cy)}`, x0, by);
    }
    if (p.showConf) {
      const label = `CONF ${t.conf.toFixed(2)}`;
      const tw = ctx.measureText(label).width;
      if (!p.showCoords || bw > tw * 2.4) ctx.fillText(label, x0 + bw - tw, by);
      else ctx.fillText(label, x0, by + fs * 1.25);
    }
  }
  ctx.globalAlpha = 1;
}

const n2 = (v: number): string => (Math.round(v * 100) / 100).toString();

export function hudToSvg(W: number, H: number, tracks: Track[], p: HudParams): string {
  if (!tracks.length) return '';
  const s = H / 1080;
  const lw = Math.max(1, p.lineWidth * s);
  const fs = Math.max(8, 11 * s * p.textScale);
  let out = `  <g id="hud" fill="none" stroke="${p.color}" stroke-width="${n2(lw)}" font-family="${FONT_MONO.replace(/"/g, "'")}" font-size="${n2(fs)}">\n`;
  if (p.link !== 'none' && tracks.length > 1) {
    const chain = [...tracks].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      out += `    <line x1="${n2((a.x + a.w / 2) * W)}" y1="${n2((a.y + a.h / 2) * H)}" x2="${n2((b.x + b.w / 2) * W)}" y2="${n2((b.y + b.h / 2) * H)}" stroke-opacity="0.75"/>\n`;
    }
  }
  for (const t of tracks) {
    const x0 = t.x * W;
    const y0 = t.y * H;
    const bw = t.w * W;
    const bh = t.h * H;
    if (p.shape === 'ellipse' || p.shape === 'reticle') {
      out += `    <ellipse cx="${n2(x0 + bw / 2)}" cy="${n2(y0 + bh / 2)}" rx="${n2(bw / 2)}" ry="${n2(bh / 2)}"/>\n`;
    } else {
      out += `    <rect x="${n2(x0)}" y="${n2(y0)}" width="${n2(bw)}" height="${n2(bh)}"/>\n`;
    }
    if (p.showId) {
      out += `    <text x="${n2(x0)}" y="${n2(Math.max(fs, y0 - 6 * s))}" fill="${p.color}" stroke="none">ID 0x${t.hex}</text>\n`;
    }
    if (p.showCoords) {
      out += `    <text x="${n2(x0)}" y="${n2(y0 + bh + fs + 4 * s)}" fill="${p.color}" stroke="none">X ${pad4(x0 + bw / 2)}  Y ${pad4(y0 + bh / 2)}</text>\n`;
    }
  }
  out += '  </g>\n';
  return out;
}
