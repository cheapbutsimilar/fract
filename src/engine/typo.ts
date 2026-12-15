// 스위스 마이크로 타이포 오버레이. 레이아웃(벡터 데이터)을 한 번 계산해 캔버스와 SVG 양쪽에서 같이 쓴다.
import type { TypoParams } from '../state/types';
import type { Cell } from './quadtree';

export const FONT_SANS = "'Inter Variable', 'Pretendard', 'Noto Sans KR', 'Noto Sans JP', 'Malgun Gothic', 'Yu Gothic', sans-serif";
export const FONT_MONO = "'JetBrains Mono', ui-monospace, Consolas, monospace";

export interface TypoLabel {
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  mono: boolean;
  weight: number;
  top: boolean;
}

export interface TypoBar {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface TypoLayout {
  W: number;
  H: number;
  /** x0,y0,x1,y1 … (px) */
  lines: number[];
  lineColor: string;
  lineWidth: number;
  lineOpacity: number;
  labels: TypoLabel[];
  bars: TypoBar[];
}

export type Measure = (text: string, font: string) => number;

export const fontOf = (l: Pick<TypoLabel, 'weight' | 'size' | 'mono'>): string =>
  `${l.weight} ${l.size.toFixed(2)}px ${l.mono ? FONT_MONO : FONT_SANS}`;

let measureCtx: CanvasRenderingContext2D | null = null;
export const canvasMeasure: Measure = (text, font) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
};

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/(.)/g, '$1$1') : h, 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

export function parseWords(list: string): string[] {
  return list
    .split(/[\n,]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .slice(0, 200);
}

export function layoutTypo(cells: Cell[], t: TypoParams, W: number, H: number, measure: Measure = canvasMeasure): TypoLayout {
  const s = (H / 1080) * t.fontScale;
  const lines: number[] = [];
  const labels: TypoLabel[] = [];
  const bars: TypoBar[] = [];
  const words = parseWords(t.wordList);
  // 멀티 컬러: 켜져 있고 팔레트에 2색 이상이면 바마다 팔레트를 결정론적으로 돌려 쓴다(프레임마다 같은 색 = 깜빡임 없음)
  const palette = t.barMulti && Array.isArray(t.barColors) && t.barColors.length > 1 ? t.barColors : [t.barColor];
  const barColorAt = (seed: number): string => {
    if (palette.length === 1) return palette[0];
    const f = ((seed % 1) + 1) % 1;
    return palette[Math.min(palette.length - 1, Math.floor(f * palette.length))];
  };

  if (t.wireframe) {
    for (const c of cells) {
      const x0 = c.x0 * W;
      const y0 = c.y0 * H;
      // 위/왼쪽 변만 그리면 공유 변이 한 번씩만 그려진다.
      if (c.y0 > 0) lines.push(x0, y0, c.x1 * W, y0);
      if (c.x0 > 0) lines.push(x0, y0, x0, c.y1 * H);
    }
  }

  cells.forEach((c, i) => {
    const x0 = c.x0 * W;
    const y0 = c.y0 * H;
    const cw = (c.x1 - c.x0) * W;
    const ch = (c.y1 - c.y0) * H;

    let wordPlaced = false;
    if (t.words && words.length && cw >= 64 * s && ch >= 30 * s && c.r < t.wordDensity) {
      const word = words[Math.floor(c.r * 9973 + c.phase * 131) % words.length].toUpperCase();
      let size = Math.min(ch * 0.22, 44 * s);
      const pad = 6 * s;
      const w0 = measure(word, fontOf({ weight: 600, size, mono: false }));
      if (w0 > cw - pad * 2) size *= (cw - pad * 2) / w0;
      if (size >= 7 * s) {
        const tw = measure(word, fontOf({ weight: 600, size, mono: false }));
        const baseY = y0 + ch - pad;
        const hasBar = t.bars && (c.anchor * 7.13) % 1 < t.barDensity;
        const barColor = barColorAt(c.anchor * 3.71 + c.phase * 1.37);
        if (hasBar) {
          bars.push({ x: x0 + pad - 3 * s, y: baseY - size * 0.92, w: tw + 6 * s, h: size * 1.16, color: barColor });
        }
        labels.push({
          x: x0 + pad,
          y: baseY,
          text: word,
          size,
          color: hasBar ? (luminance(barColor) > 0.5 ? '#0a0a0a' : '#ffffff') : t.textColor,
          mono: false,
          weight: 600,
          top: false,
        });
        wordPlaced = true;
      }
    }

    // 단어가 없는 셀 일부에는 얇은 솔리드 하이라이트 스트립
    if (t.bars && !wordPlaced && cw >= 40 * s && (c.phase * 5.31) % 1 < t.barDensity * 0.3) {
      bars.push({ x: x0, y: y0 + ch - Math.max(2, 4 * s), w: cw, h: Math.max(2, 4 * s), color: barColorAt(c.phase * 2.31 + c.anchor) });
    }

    if (t.indices && cw >= 22 * s && ch >= 18 * s) {
      const size = Math.max(7 * s, Math.min(11 * s, Math.min(cw, ch) * 0.13));
      labels.push({
        x: x0 + 4 * s,
        y: y0 + 4 * s,
        text: `${i + 1}-`,
        size,
        color: t.textColor,
        mono: true,
        weight: 500,
        top: true,
      });
    }
  });

  return {
    W,
    H,
    lines,
    lineColor: t.lineColor,
    lineWidth: Math.max(1, t.lineWidth * (H / 1080)),
    lineOpacity: t.lineOpacity,
    labels,
    bars,
  };
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function drawTypo(ctx: Ctx2D, L: TypoLayout): void {
  ctx.clearRect(0, 0, L.W, L.H);
  for (const b of L.bars) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }
  if (L.lines.length) {
    ctx.save();
    ctx.globalAlpha = L.lineOpacity;
    ctx.strokeStyle = L.lineColor;
    ctx.lineWidth = L.lineWidth;
    const snap = L.lineWidth < 1.5 ? 0.5 : 0;
    ctx.beginPath();
    for (let i = 0; i < L.lines.length; i += 4) {
      ctx.moveTo(Math.round(L.lines[i]) + snap, Math.round(L.lines[i + 1]) + snap);
      ctx.lineTo(Math.round(L.lines[i + 2]) + snap, Math.round(L.lines[i + 3]) + snap);
    }
    ctx.stroke();
    ctx.restore();
  }
  for (const l of L.labels) {
    ctx.font = fontOf(l);
    ctx.fillStyle = l.color;
    ctx.textBaseline = l.top ? 'top' : 'alphabetic';
    ctx.fillText(l.text, l.x, l.y);
  }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n2 = (v: number): string => (Math.round(v * 100) / 100).toString();

/** 편집 가능한 SVG 그룹(그리드선 + 하이라이트 바 + 텍스트) */
export function typoToSvg(L: TypoLayout): string {
  let out = '';
  if (L.bars.length) {
    out += '  <g id="highlight-bars">\n';
    for (const b of L.bars) out += `    <rect x="${n2(b.x)}" y="${n2(b.y)}" width="${n2(b.w)}" height="${n2(b.h)}" fill="${b.color}"/>\n`;
    out += '  </g>\n';
  }
  if (L.lines.length) {
    out += `  <g id="grid-lines" fill="none" stroke="${L.lineColor}" stroke-opacity="${n2(L.lineOpacity)}" stroke-width="${n2(L.lineWidth)}">\n`;
    for (let i = 0; i < L.lines.length; i += 4) {
      out += `    <line x1="${n2(L.lines[i])}" y1="${n2(L.lines[i + 1])}" x2="${n2(L.lines[i + 2])}" y2="${n2(L.lines[i + 3])}"/>\n`;
    }
    out += '  </g>\n';
  }
  if (L.labels.length) {
    out += '  <g id="typography">\n';
    for (const l of L.labels) {
      const fam = (l.mono ? FONT_MONO : FONT_SANS).replace(/"/g, "'");
      out += `    <text x="${n2(l.x)}" y="${n2(l.y)}" font-family="${fam}" font-size="${n2(l.size)}" font-weight="${l.weight}" fill="${l.color}"${l.top ? ' dominant-baseline="hanging"' : ''}>${esc(l.text)}</text>\n`;
    }
    out += '  </g>\n';
  }
  return out;
}

/** Static line atlas for Kinetic Type. The GPU applies the wipe, scale and stagger at frame time. */
export function drawHeadline(ctx: CanvasRenderingContext2D, text: string, pairing: number): number {
  const lines = text.split(/\r?\n/);
  const { width, height } = ctx.canvas;
  const row = height / lines.length;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const serif = pairing !== 2 && (i + pairing) % 2 === 1;
    ctx.font = serif ? 'italic 100px Georgia, "Times New Roman", serif' : `850 100px ${FONT_SANS}`;
    ctx.letterSpacing = serif ? '-3px' : '-5px';
    const m = ctx.measureText(line);
    const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const k = Math.min(width * .88 / Math.max(1, w), row * .89 / Math.max(1, h));
    ctx.save();
    ctx.translate(width * .06, (i + .5) * row);
    ctx.scale(k, k);
    ctx.fillText(line, m.actualBoundingBoxLeft, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    ctx.restore();
  }
  return lines.length;
}
