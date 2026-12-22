// TrackingHUD: 임계값 마스크 → Connected-Component 블롭 → 이전 프레임 트랙과 매칭 → EMA 스무딩 + 지속 ID.
import type { HudParams } from '../state/types';

/** 상자 안에서 가장 밝은/어두운 지점 (0..1, y-down). v 는 그 자리의 휘도 0..1 */
export interface Peak {
  x: number;
  y: number;
  v: number;
}

export interface Blob {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
  score?: number;
  hot?: Peak;
  cold?: Peak;
}

export interface Track {
  id: number;
  hex: string;
  /** 화면에 그려지는 스무딩된 박스 (0..1, y-down, 좌상단 기준) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 검출이 갱신하는 목표 박스 */
  tx: number;
  ty: number;
  tw: number;
  th: number;
  vx: number;
  vy: number;
  conf: number;
  hits: number;
  missed: number;
  hot?: Peak;
  cold?: Peak;
}

/** 3×3 평균의 최댓값·최솟값을 찾아 단일 픽셀 노이즈가 피크로 잡히지 않게 한다 */
function findPeaks(b: Blob, g: Uint8Array, w: number, h: number): void {
  const x0 = Math.max(1, Math.floor(b.x * w));
  const y0 = Math.max(1, Math.floor(b.y * h));
  const x1 = Math.min(w - 2, Math.ceil((b.x + b.w) * w) - 1);
  const y1 = Math.min(h - 2, Math.ceil((b.y + b.h) * h) - 1);
  let hi = -1;
  let lo = Infinity;
  let hiAt = 0;
  let loAt = 0;
  for (let y = y0; y <= y1; y++) {
    for (let i = y * w + x0; i <= y * w + x1; i++) {
      const sum = g[i - w - 1] + g[i - w] + g[i - w + 1] + g[i - 1] + g[i] + g[i + 1] + g[i + w - 1] + g[i + w] + g[i + w + 1];
      if (sum > hi) { hi = sum; hiAt = i; }
      if (sum < lo) { lo = sum; loAt = i; }
    }
  }
  if (hi < 0) return;
  const at = (i: number, sum: number): Peak => ({ x: ((i % w) + 0.5) / w, y: (Math.floor(i / w) + 0.5) / h, v: sum / 2295 });
  b.hot = at(hiAt, hi);
  b.cold = at(loAt, lo);
}

/** 가까운 이동은 부드럽게 따라가고, 뚜렷하게 다른 지점으로 바뀌면 바로 옮긴다 */
function easePeak(from: Peak | undefined, to: Peak | undefined): Peak | undefined {
  if (!from || !to || Math.hypot(to.x - from.x, to.y - from.y) > 0.12) return to;
  return { x: from.x + (to.x - from.x) * 0.35, y: from.y + (to.y - from.y) * 0.35, v: from.v + (to.v - from.v) * 0.35 };
}

/** detect 가 읽는 HUD 값. 여기 없는 값(선 굵기·색·글로우·스무딩 등)은 검출 결과를 바꾸지 않는다 */
const DETECT_KEYS = ['mode', 'threshold', 'invert', 'minArea', 'maxBlobs'] as const;

/** fill: 화면을 거의 채우는 영역도 배경으로 버리지 않고 표본으로 잡는다 (Specimen HUD) */
export type DetectParams = Pick<HudParams, (typeof DETECT_KEYS)[number]> & { fill?: boolean };

/** 두 설정의 검출 입력이 같은가. 표시용 값만 바뀐 HUD 는 다시 검출하지 않는다 */
export const sameDetection = (a: DetectParams, b: DetectParams): boolean =>
  a === b || (a.fill === b.fill && DETECT_KEYS.every((k) => a[k] === b[k]));

const hexOf = (id: number): string => ((Math.imul(id, 2654435761) >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');

export class Tracker {
  tracks: Track[] = [];
  private readonly border = new Uint32Array(256);
  private readonly shifts = new Uint32Array(511);
  private mode?: HudParams['mode'];
  private nextId = 1;
  private prev: Uint8Array | null = null;
  private mask = new Uint8Array(0);
  /** 모션 히스토리(감쇠 누적) */
  private mhi = new Uint8Array(0);
  private tmp = new Uint8Array(0);
  private labels = new Int32Array(0);

  reset(): void {
    this.tracks = [];
    this.prev = null;
    this.nextId = 1;
    this.mask.fill(0);
    this.mhi.fill(0);
  }

  // Shi–Tomasi: 두 방향 모두 기울기가 강한 점만 남겨 긴 직선·평탄부를 배제한다.
  private corners(g: Uint8Array, w: number, h: number, p: DetectParams): Blob[] {
    const candidates: Blob[] = [];
    const size = Math.max(5, Math.sqrt((p.minArea * w * h) / 100));
    const half = size / 2;
    const threshold = (10 + 95 * p.threshold) ** 2;
    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        let xx = 0,
          yy = 0,
          xy = 0;
        for (let j = -1; j <= 1; j++) {
          for (let k = -1; k <= 1; k++) {
            const i = (y + j) * w + x + k;
            const dx = g[i + 1] - g[i - 1];
            const dy = g[i + w] - g[i - w];
            xx += dx * dx;
            yy += dy * dy;
            xy += dx * dy;
          }
        }
        const score = (xx + yy - Math.hypot(xx - yy, 2 * xy)) / 18;
        if (score < threshold) continue;
        candidates.push({
          x: Math.max(0, Math.min(w - size, x - half)) / w,
          y: Math.max(0, Math.min(h - size, y - half)) / h,
          w: Math.min(1, size / w),
          h: Math.min(1, size / h),
          area: (size * size) / (w * h),
          score,
        });
      }
    }
    candidates.sort((a, b) => b.score! - a.score!);
    const out: Blob[] = [];
    for (const b of candidates) {
      if (out.every((a) => Math.hypot((a.x - b.x) * w, (a.y - b.y) * h) > size * 1.4)) out.push(b);
      if (out.length >= p.maxBlobs) break;
    }
    return out;
  }

  /** 배경 링의 중앙값과 프레임 간 전역 노출 이동량을 기준으로 피사체·모션 에너지를 분리한다. */
  private saliency(gray: Uint8Array, w: number, h: number, p: DetectParams): void {
    const border = this.border.fill(0);
    const shifts = this.shifts.fill(0);
    let count = 0;
    const prev = this.prev;
    for (let i = 0; i < gray.length; i++) {
      const x = i % w,
        y = Math.floor(i / w);
      if (x < w * 0.08 || x >= w * 0.92 || y < h * 0.08 || y >= h * 0.92) {
        border[gray[i]]++;
        count++;
      }
      if (prev) shifts[gray[i] - prev[i] + 255]++;
    }
    const median = (bins: Uint32Array, total: number) => {
      let acc = 0;
      for (let i = 0; i < bins.length; i++) if ((acc += bins[i]) >= total / 2) return i;
      return 0;
    };
    const background = median(border, count);
    const drift = prev ? median(shifts, gray.length) - 255 : 0;
    const motion = p.mode === 'motion';
    const threshold = motion ? 18 + p.threshold * 64 : 14 + p.threshold * 115;
    this.tmp.fill(0);
    // 하늘과 땅처럼 수평으로 나뉜 배경은 해당 행의 양쪽 가장자리도 기준으로 삼는다.
    const strip = Math.max(1, Math.round(w * 0.08));
    const flank = Math.max(2, Math.round(w * 0.09));
    for (let y = 1; y < h - 1; y++) {
      let left = 0,
        right = 0;
      for (let x = 0; x < strip; x++) {
        left += gray[y * w + x] / strip;
        right += gray[(y + 1) * w - 1 - x] / strip;
      }
      const row = Math.abs(left - right) < 55 ? (left + right) / 2 : background;
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const delta = prev ? Math.abs(gray[i] - prev[i] - drift) : 0;
        this.mhi[i] = Math.max(this.mhi[i] * 0.68, Math.max(0, delta - 4));
        const mean = (gray[i] * 4 + gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w]) / 8;
        // 움직이는 물체의 앞뒤 윤곽만 별도 트랙으로 분리되지 않게 현재 전경을 연결한다.
        // 전경 내부의 누적 모션 에너지는 컴포넌트별로 아래에서 확인한다.
        const contrast = Math.abs(mean - (row * 0.75 + background * 0.25));
        // 양옆과 같은 방향의 명암 차이가 있으면 전체 배경과 비슷한 색의 피사체도 잡는다.
        // 한쪽만 다른 긴 경계선은 이 항에 기여하지 않는다.
        let local = 0;
        if (!motion && x > flank && x + flank < w) {
          const a = mean - (gray[i - flank] + gray[i - flank - w] + gray[i - flank + w]) / 3;
          const b = mean - (gray[i + flank] + gray[i + flank - w] + gray[i + flank + w]) / 3;
          if (a * b > 0) local = Math.sqrt(a * b);
        }
        const energy = motion
          ? Math.max(contrast, this.mhi[i] * Math.min(1, contrast / 25))
          : Math.max(contrast, local * 2.6) + 0.3 * this.mhi[i];
        // 낮은 임계값은 직전 검출 픽셀에만 적용한다.
        this.tmp[i] = energy >= threshold * (this.mask[i] ? 0.72 : 1) ? 1 : 0;
      }
    }
    // 고립된 노이즈 제거 후 팽창 단계에서 작은 틈만 잇는다.
    this.mask.set(this.tmp);
    for (let i = w + 1; i < gray.length - w - 1; i++) {
      if (this.mask[i - 1] + this.mask[i + 1] + this.mask[i - w] + this.mask[i + w] < 2) this.tmp[i] = 0;
    }
  }

  /** gray: 0..255 휘도, w*h */
  detect(gray: Uint8Array, w: number, h: number, p: DetectParams): Blob[] {
    const blobs = this.find(gray, w, h, p);
    for (const b of blobs) findPeaks(b, gray, w, h);
    return blobs;
  }

  private find(gray: Uint8Array, w: number, h: number, p: DetectParams): Blob[] {
    const n = w * h;
    if (this.mode !== p.mode || this.mask.length !== n) this.reset();
    this.mode = p.mode;
    if (this.mask.length !== n) {
      this.mask = new Uint8Array(n);
      this.mhi = new Uint8Array(n);
      this.tmp = new Uint8Array(n);
      this.labels = new Int32Array(n);
      this.prev = null;
    }
    if (p.mode === 'feature') return this.corners(gray, w, h, p);
    const mask = this.mask;
    const tmp = this.tmp;

    if (p.mode === 'brightness') {
      const thr = p.threshold * 255;
      if (p.invert) for (let i = 0; i < n; i++) tmp[i] = gray[i] < thr ? 1 : 0;
      else for (let i = 0; i < n; i++) tmp[i] = gray[i] > thr ? 1 : 0;
    } else if (p.mode === 'motion' || p.mode === 'subject') {
      this.saliency(gray, w, h, p);
    } else {
      const thr = 20 + p.threshold * 260;
      tmp.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const gx =
            gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - 1] + gray[i + w - 1]);
          const gy =
            gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1]);
          tmp[i] = Math.abs(gx) + Math.abs(gy) > thr ? 1 : 0;
        }
      }
    }
    if (!this.prev) this.prev = new Uint8Array(n);
    this.prev.set(gray);

    // 3x3 팽창으로 조각난 영역을 이어 붙인다 (모션/엣지 모드에서 박스가 쪼개져 튀는 것을 방지)
    const dilate = p.mode !== 'brightness';
    if (dilate) {
      mask.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (
            tmp[i] |
            tmp[i - 1] |
            tmp[i + 1] |
            tmp[i - w] |
            tmp[i + w] |
            tmp[i - w - 1] |
            tmp[i - w + 1] |
            tmp[i + w - 1] |
            tmp[i + w + 1]
          )
            mask[i] = 1;
        }
      }
    } else {
      mask.set(tmp);
    }

    // Two-pass connected component labeling (4-이웃, union-find)
    const labels = this.labels;
    labels.fill(0);
    const parent: number[] = [0];
    const find = (a: number): number => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const left = x > 0 ? labels[i - 1] : 0;
        const up = y > 0 ? labels[i - w] : 0;
        if (!left && !up) {
          parent.push(parent.length);
          labels[i] = parent.length - 1;
        } else if (left && up) {
          const a = find(left);
          const b = find(up);
          if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
          labels[i] = Math.min(a, b);
        } else {
          labels[i] = left || up;
        }
      }
    }
    const stats = new Map<number, [number, number, number, number, number, number]>();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const l = labels[y * w + x];
        if (!l) continue;
        const r = find(l);
        const energy = this.mhi[y * w + x];
        const s = stats.get(r);
        if (!s) stats.set(r, [x, y, x, y, 1, energy]);
        else {
          if (x < s[0]) s[0] = x;
          if (y < s[1]) s[1] = y;
          if (x > s[2]) s[2] = x;
          if (y > s[3]) s[3] = y;
          s[4]++;
          s[5] += energy;
        }
      }
    }
    const minArea = Math.max(4, (p.minArea / 100) * n);
    const blobs: Blob[] = [];
    for (const s of stats.values()) {
      if (s[4] < minArea) continue;
      const bw = (s[2] - s[0] + 1) / w;
      const bh = (s[3] - s[1] + 1) / h;
      if (!p.fill && bw > 0.96 && bh > 0.96) continue; // 프레임 전체를 덮는 블롭은 배경으로 본다
      const x = s[0] / w,
        y = s[1] / h,
        area = s[4] / n;
      const center = Math.hypot(x + bw / 2 - 0.5, y + bh / 2 - 0.5);
      const energy = s[5] / s[4] / 255;
      if (p.mode === 'motion' && energy < 0.005 + p.threshold * 0.025) continue;
      const border = s[0] <= 1 || s[1] <= 1 || s[2] >= w - 2 || s[3] >= h - 2;
      const subject = p.mode === 'subject';
      if (subject && border && area > 0.05 && energy < 0.01) continue;
      const priority = subject ? (border ? 0.45 : 1) * (1 - center) ** 2 : 1 - center * 0.65;
      const score = (subject ? Math.cbrt(area) : Math.sqrt(area)) * priority * (1 + energy * 4);
      if ((!p.fill && bw * bh > 0.72) || Math.max(bw / bh, bh / bw) > 20) continue;
      blobs.push({ x, y, w: bw, h: bh, area, score });
    }
    blobs.sort((a, b) => b.score! - a.score!);
    return blobs.slice(0, Math.round(p.maxBlobs));
  }

  /** 검출 결과를 기존 트랙에 매칭 (그리디 최근접 + 게이팅) */
  update(blobs: Blob[]): void {
    const pairs: [number, number, number][] = [];
    this.tracks.forEach((t, ti) => {
      const tcx = t.tx + t.tw / 2 + t.vx;
      const tcy = t.ty + t.th / 2 + t.vy;
      blobs.forEach((b, bi) => {
        const d = Math.hypot(b.x + b.w / 2 - tcx, b.y + b.h / 2 - tcy);
        const gate = 0.045 + 0.42 * Math.max(t.tw, t.th) + 0.008 * t.missed;
        if (d > gate) return;
        const sizeDiff = Math.abs(Math.log((b.w * b.h + 1e-5) / (t.tw * t.th + 1e-5)));
        if (sizeDiff > 1.6) return;
        const overlap =
          Math.max(0, Math.min(t.tx + t.tw, b.x + b.w) - Math.max(t.tx, b.x)) *
          Math.max(0, Math.min(t.ty + t.th, b.y + b.h) - Math.max(t.ty, b.y));
        const iou = overlap / (t.tw * t.th + b.w * b.h - overlap);
        pairs.push([d + sizeDiff * 0.04 + (1 - iou) * 0.06, ti, bi]);
      });
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const usedT = new Set<number>();
    const usedB = new Set<number>();
    const DEAD = 0.004; // 이 이하의 흔들림은 무시(데드밴드)

    for (const [, ti, bi] of pairs) {
      if (usedT.has(ti) || usedB.has(bi)) continue;
      usedT.add(ti);
      usedB.add(bi);
      const t = this.tracks[ti];
      const b = blobs[bi];
      const dx = b.x - t.tx + (b.w - t.tw) / 2;
      const dy = b.y - t.ty + (b.h - t.th) / 2;
      const A = Math.min(0.88, 0.36 + Math.hypot(dx, dy) * 9);
      t.vx = t.vx * 0.55 + dx * A * 0.45;
      t.vy = t.vy * 0.55 + dy * A * 0.45;
      if (Math.abs(b.x - t.tx) > DEAD) t.tx += (b.x - t.tx) * A;
      if (Math.abs(b.y - t.ty) > DEAD) t.ty += (b.y - t.ty) * A;
      if (Math.abs(b.w - t.tw) > DEAD) t.tw += (b.w - t.tw) * A;
      if (Math.abs(b.h - t.th) > DEAD) t.th += (b.h - t.th) * A;
      t.hits++;
      t.missed = 0;
      t.conf += (1 - t.conf) * 0.22;
      t.hot = easePeak(t.hot, b.hot);
      t.cold = easePeak(t.cold, b.cold);
    }
    this.tracks.forEach((t, ti) => {
      if (usedT.has(ti)) return;
      t.missed++;
      t.vx *= 0.6;
      t.vy *= 0.6;
      t.conf *= 0.85;
    });
    this.tracks = this.tracks.filter((t) => t.missed <= (t.hits >= 3 ? 8 : 0));
    blobs.forEach((b, bi) => {
      if (usedB.has(bi) || this.tracks.length >= 24) return;
      const id = this.nextId++;
      this.tracks.push({
        id,
        hex: hexOf(id),
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        tx: b.x,
        ty: b.y,
        tw: b.w,
        th: b.h,
        vx: 0,
        vy: 0,
        conf: 0.2,
        hits: 1,
        missed: 0,
        hot: b.hot,
        cold: b.cold,
      });
    });
  }

  /** 매 렌더 프레임: 그려지는 박스를 목표로 지수 수렴시킨다 */
  step(dt: number, smoothing: number): void {
    for (const t of this.tracks) {
      const speed = Math.hypot(t.vx, t.vy);
      const tau = 0.014 + (smoothing * 0.24) / (1 + 65 * speed);
      const k = 1 - Math.exp(-dt / tau);
      t.x += (t.tx - t.x) * k;
      t.y += (t.ty - t.y) * k;
      t.w += (t.tw - t.w) * k;
      t.h += (t.th - t.h) * k;
    }
  }

  /** 썸네일/정지 이미지 내보내기용: 즉시 확정된 트랙으로 만든다 */
  prime(blobs: Blob[]): void {
    this.tracks = [];
    this.nextId = 1;
    this.update(blobs);
    for (const t of this.tracks) {
      t.hits = 10;
      t.conf = 0.72 + Math.min(0.26, t.tw * t.th * 2);
    }
  }

  visible(max: number): Track[] {
    return this.tracks
      .filter((t) => t.hits >= 3 && t.conf > 0.3)
      .sort((a, b) => a.id - b.id)
      .slice(0, Math.round(max));
  }
}

/** RGBA ImageData → 휘도 Uint8Array */
export function toGray(img: ImageData, out?: Uint8Array): Uint8Array {
  const n = img.width * img.height;
  const g = out && out.length === n ? out : new Uint8Array(n);
  const d = img.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    g[i] = (d[p] * 54 + d[p + 1] * 183 + d[p + 2] * 19) >> 8;
  }
  return g;
}
