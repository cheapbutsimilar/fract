// Sobel 엣지 + 명암/알파 분산 기반 쿼드트리 분할.
// 분석은 축소 이미지의 적분 영상(integral image)으로 한 번만 하고, 트리 빌드는 파라미터가 바뀔 때마다 ms 단위로 다시 돈다.
import type { StretchParams } from '../state/types';

export interface Cell {
  /** 안정적인 경로 ID (예: "2.1/0/3") */
  path: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  depth: number;
  /** 0 원본 고정, 1 수평 스트레치, 2 수직 스트레치 */
  dir: 0 | 1 | 2;
  anchor: number;
  ox: number;
  oy: number;
  phase: number;
  cycles: number;
  /** 랜덤 0..1 (타이포 배치용) */
  r: number;
}

export interface Analysis {
  w: number;
  h: number;
  sumL: Float64Array;
  sumL2: Float64Array;
  sumE: Float64Array;
  sumA: Float64Array;
  sumA2: Float64Array;
  hasAlpha: boolean;
  /** 테두리 링(배경 추정)과 중앙 박스(피사체 추정)의 평균 휘도 */
  bgLuma: number;
  fgLuma: number;
  /** 루마 분포의 2% / 98% 지점 — Auto Levels 범위 */
  loLuma: number;
  hiLuma: number;
}

export function analyze(img: ImageData): Analysis {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  let hasAlpha = false;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    L[i] = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255;
    const a = data[p + 3] / 255;
    A[i] = a;
    if (data[p + 3] < 250) hasAlpha = true;
  }
  const E = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - (L[i - w - 1] + 2 * L[i - 1] + L[i + w - 1]);
      const gy = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - (L[i - w - 1] + 2 * L[i - w] + L[i - w + 1]);
      E[i] = Math.min(1, Math.hypot(gx, gy) * 0.5);
    }
  }
  const W = w + 1;
  const mk = () => new Float64Array(W * (h + 1));
  const sumL = mk();
  const sumL2 = mk();
  const sumE = mk();
  const sumA = mk();
  const sumA2 = mk();
  for (let y = 0; y < h; y++) {
    let rl = 0;
    let rl2 = 0;
    let re = 0;
    let ra = 0;
    let ra2 = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      rl += L[i];
      rl2 += L[i] * L[i];
      re += E[i];
      ra += A[i];
      ra2 += A[i] * A[i];
      const o = (y + 1) * W + (x + 1);
      const up = y * W + (x + 1);
      sumL[o] = sumL[up] + rl;
      sumL2[o] = sumL2[up] + rl2;
      sumE[o] = sumE[up] + re;
      sumA[o] = sumA[up] + ra;
      sumA2[o] = sumA2[up] + ra2;
    }
  }
  const total = box(sumL, W, 0, 0, w, h);
  const ix0 = Math.round(w * 0.08);
  const iy0 = Math.round(h * 0.08);
  const inner = box(sumL, W, ix0, iy0, w - ix0, h - iy0);
  const ringN = w * h - (w - 2 * ix0) * (h - 2 * iy0);
  const cx0 = Math.round(w * 0.28);
  const cy0 = Math.round(h * 0.28);
  const centerN = (w - 2 * cx0) * (h - 2 * cy0);
  const bgLuma = ringN > 0 ? (total - inner) / ringN : 0.5;
  const fgLuma = centerN > 0 ? box(sumL, W, cx0, cy0, w - cx0, h - cy0) / centerN : 0.5;
  // 휘도 히스토그램(64단계) → 2%/98% 지점. 어둡거나 바랜 소스도 ASCII 가 또렷해진다.
  const BINS = 64;
  const hist = new Float64Array(BINS);
  for (let i = 0; i < n; i++) hist[Math.min(BINS - 1, Math.max(0, Math.floor(L[i] * BINS)))] += 1;
  const pick = (frac: number): number => {
    const want = n * frac;
    let acc = 0;
    for (let b = 0; b < BINS; b++) {
      acc += hist[b];
      if (acc >= want) return (b + 0.5) / BINS;
    }
    return 1;
  };
  let loLuma = pick(0.02);
  let hiLuma = pick(0.98);
  if (hiLuma - loLuma < 0.08) {
    // 거의 단색(로고·플랫 배경)은 확장하지 않는다 — 그대로 두면 원본 대비가 유지된다
    loLuma = 0;
    hiLuma = 1;
  }
  return { w, h, sumL, sumL2, sumE, sumA, sumA2, hasAlpha, bgLuma, fgLuma, loLuma, hiLuma };
}

function box(sum: Float64Array, W: number, x0: number, y0: number, x1: number, y1: number): number {
  return sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
}

/** 영역의 "디테일 점수": 명암 표준편차 + 엣지 밀도 + 알파 표준편차 */
function score(an: Analysis, x0: number, y0: number, x1: number, y1: number): number {
  const W = an.w + 1;
  const px0 = Math.max(0, Math.min(an.w - 1, Math.floor(x0 * an.w)));
  const py0 = Math.max(0, Math.min(an.h - 1, Math.floor(y0 * an.h)));
  const px1 = Math.max(px0 + 1, Math.min(an.w, Math.ceil(x1 * an.w)));
  const py1 = Math.max(py0 + 1, Math.min(an.h, Math.ceil(y1 * an.h)));
  const n = (px1 - px0) * (py1 - py0);
  const mL = box(an.sumL, W, px0, py0, px1, py1) / n;
  const vL = Math.max(0, box(an.sumL2, W, px0, py0, px1, py1) / n - mL * mL);
  const mE = box(an.sumE, W, px0, py0, px1, py1) / n;
  const mA = box(an.sumA, W, px0, py0, px1, py1) / n;
  const vA = Math.max(0, box(an.sumA2, W, px0, py0, px1, py1) / n - mA * mA);
  return 2.2 * Math.sqrt(vL) + 1.6 * mE + 1.5 * Math.sqrt(vA);
}

function hashStr(s: string, seed: number): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_CELLS = 5000;

export function buildCells(an: Analysis | null, p: StretchParams, aspect: number): Cell[] {
  const cells: Cell[] = [];
  const cols = Math.max(1, Math.round(2 + p.density * 7));
  const rows = Math.max(1, Math.round(cols / Math.max(0.2, aspect)));
  const maxDepth = Math.round(1 + p.complexity * 4);
  // 임계값은 이미지 전체 디테일 점수에 대한 상대값이고 깊이가 깊어질수록 올라간다.
  // → 어떤 이미지에서도 "디테일은 잘게, 여백은 크게" 위계가 생긴다(전부 최대 깊이로 쪼개지지 않는다).
  const globalScore = an ? score(an, 0, 0, 1, 1) : 0.3;
  const thrBase = Math.max(0.015, globalScore * (1.3 - p.complexity * 1.02));
  const pinned = new Set(p.pinned);
  const flipped = new Set(p.flipped);
  const split = new Set(p.split);
  const balance = p.balance / 100;
  const off = p.offset / 100;
  const minSize = 1 / 200;

  const visit = (path: string, x0: number, y0: number, x1: number, y1: number, depth: number): void => {
    const rnd = mulberry(hashStr(path, p.seed));
    const w = x1 - x0;
    const h = y1 - y0;
    const canSplit = w > minSize * 2 && h > minSize * 2 && cells.length < MAX_CELLS;
    let doSplit = false;
    if (canSplit) {
      if (split.has(path)) doSplit = true;
      else if (depth < maxDepth) {
        const thr = thrBase * (1 + 0.3 * depth) * (0.82 + 0.36 * rnd());
        const sc = an ? score(an, x0, y0, x1, y1) : rnd() * 0.3;
        doSplit = sc > thr;
      }
    }
    if (doSplit) {
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2;
      visit(`${path}/0`, x0, y0, mx, my, depth + 1);
      visit(`${path}/1`, mx, y0, x1, my, depth + 1);
      visit(`${path}/2`, x0, my, mx, y1, depth + 1);
      visit(`${path}/3`, mx, my, x1, y1, depth + 1);
      return;
    }
    // 속성 난수는 분할 판정과 분리된 스트림을 쓴다 → 복잡도를 바꿔도 남은 셀의 방향/앵커가 유지된다.
    const ra = mulberry(hashStr(`${path}#`, p.seed));
    let dir: 0 | 1 | 2 = ra() < balance ? 2 : 1;
    if (flipped.has(path)) dir = dir === 1 ? 2 : 1;
    const isPinned = pinned.has(path);
    const anchor = 0.15 + ra() * 0.7;
    const kx = Math.floor(ra() * 3) - 1;
    const ky = Math.floor(ra() * 3) - 1;
    const phase = ra();
    const cycles = 1 + Math.floor(ra() * 3);
    const r = ra();
    cells.push({
      path,
      x0,
      y0,
      x1,
      y1,
      depth,
      dir: isPinned ? 0 : dir,
      anchor,
      ox: isPinned ? 0 : kx * off,
      oy: isPinned ? 0 : ky * off,
      phase,
      cycles,
      r,
    });
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      visit(`${c}.${r}`, c / cols, r / rows, (c + 1) / cols, (r + 1) / rows, 0);
    }
  }
  return cells;
}

export function cellAt(cells: Cell[], x: number, y: number): Cell | null {
  for (const c of cells) {
    if (x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1) return c;
  }
  return null;
}

/** GPU 인스턴스 버퍼 (셀당 10 float) */
export function packCells(cells: Cell[]): Float32Array {
  const out = new Float32Array(cells.length * 10);
  let o = 0;
  for (const c of cells) {
    out[o++] = c.x0;
    out[o++] = c.y0;
    out[o++] = c.x1;
    out[o++] = c.y1;
    out[o++] = c.dir;
    out[o++] = c.anchor;
    out[o++] = c.ox;
    out[o++] = c.oy;
    out[o++] = c.phase;
    out[o++] = c.cycles;
  }
  return out;
}
