// TrackingHUD: 임계값 마스크 → Connected-Component 블롭 → 이전 프레임 트랙과 매칭 → EMA 스무딩 + 지속 ID.
import type { HudParams } from '../state/types';

export interface Blob {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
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
  conf: number;
  hits: number;
  missed: number;
}

const hexOf = (id: number): string =>
  ((Math.imul(id, 2654435761) >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');

export class Tracker {
  tracks: Track[] = [];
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
    this.mhi.fill(0);
  }

  /** gray: 0..255 휘도, w*h */
  detect(gray: Uint8Array, w: number, h: number, p: HudParams): Blob[] {
    const n = w * h;
    if (this.mask.length !== n) {
      this.mask = new Uint8Array(n);
      this.mhi = new Uint8Array(n);
      this.tmp = new Uint8Array(n);
      this.labels = new Int32Array(n);
      this.prev = null;
    }
    const mask = this.mask;
    const tmp = this.tmp;

    if (p.mode === 'brightness') {
      const thr = p.threshold * 255;
      if (p.invert) for (let i = 0; i < n; i++) tmp[i] = gray[i] < thr ? 1 : 0;
      else for (let i = 0; i < n; i++) tmp[i] = gray[i] > thr ? 1 : 0;
    } else if (p.mode === 'motion') {
      const prev = this.prev;
      const thr = Math.max(5, p.threshold * 70);
      const mhi = this.mhi;
      if (!prev) {
        tmp.fill(0);
        mhi.fill(0);
      } else {
        // 방금 움직인 픽셀은 255, 나머지는 프레임마다 감쇠 → 이동 궤적이 몇 프레임 남아 크레센트가 한 덩어리가 된다
        for (let i = 0; i < n; i++) {
          const m = Math.abs(gray[i] - prev[i]) > thr ? 255 : (mhi[i] * 0.74) | 0;
          mhi[i] = m;
          tmp[i] = m > 70 ? 1 : 0;
        }
      }
    } else {
      const thr = 20 + p.threshold * 260;
      tmp.fill(0);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - 1] + gray[i + w - 1]);
          const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1]);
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
          if (tmp[i] | tmp[i - 1] | tmp[i + 1] | tmp[i - w] | tmp[i + w] | tmp[i - w - 1] | tmp[i - w + 1] | tmp[i + w - 1] | tmp[i + w + 1]) mask[i] = 1;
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
    const stats = new Map<number, [number, number, number, number, number]>();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const l = labels[y * w + x];
        if (!l) continue;
        const r = find(l);
        const s = stats.get(r);
        if (!s) stats.set(r, [x, y, x, y, 1]);
        else {
          if (x < s[0]) s[0] = x;
          if (y < s[1]) s[1] = y;
          if (x > s[2]) s[2] = x;
          if (y > s[3]) s[3] = y;
          s[4]++;
        }
      }
    }
    const minArea = Math.max(4, (p.minArea / 100) * n);
    const blobs: Blob[] = [];
    for (const s of stats.values()) {
      if (s[4] < minArea) continue;
      const bw = (s[2] - s[0] + 1) / w;
      const bh = (s[3] - s[1] + 1) / h;
      if (bw > 0.96 && bh > 0.96) continue; // 프레임 전체를 덮는 블롭은 배경으로 본다
      blobs.push({ x: s[0] / w, y: s[1] / h, w: bw, h: bh, area: s[4] / n });
    }
    blobs.sort((a, b) => b.area - a.area);
    return blobs.slice(0, Math.round(p.maxBlobs));
  }

  /** 검출 결과를 기존 트랙에 매칭 (그리디 최근접 + 게이팅) */
  update(blobs: Blob[]): void {
    const pairs: [number, number, number][] = [];
    this.tracks.forEach((t, ti) => {
      const tcx = t.tx + t.tw / 2;
      const tcy = t.ty + t.th / 2;
      blobs.forEach((b, bi) => {
        const d = Math.hypot(b.x + b.w / 2 - tcx, b.y + b.h / 2 - tcy);
        const gate = 0.12 + 0.6 * Math.max(t.tw, t.th);
        if (d > gate) return;
        const sizeDiff = Math.abs(Math.log((b.w * b.h + 1e-5) / (t.tw * t.th + 1e-5)));
        if (sizeDiff > 1.6) return;
        pairs.push([d + sizeDiff * 0.05, ti, bi]);
      });
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const usedT = new Set<number>();
    const usedB = new Set<number>();
    const DEAD = 0.004; // 이 이하의 흔들림은 무시(데드밴드)
    const A = 0.5; // 목표 박스 EMA 계수
    for (const [, ti, bi] of pairs) {
      if (usedT.has(ti) || usedB.has(bi)) continue;
      usedT.add(ti);
      usedB.add(bi);
      const t = this.tracks[ti];
      const b = blobs[bi];
      if (Math.abs(b.x - t.tx) > DEAD) t.tx += (b.x - t.tx) * A;
      if (Math.abs(b.y - t.ty) > DEAD) t.ty += (b.y - t.ty) * A;
      if (Math.abs(b.w - t.tw) > DEAD) t.tw += (b.w - t.tw) * A;
      if (Math.abs(b.h - t.th) > DEAD) t.th += (b.h - t.th) * A;
      t.hits++;
      t.missed = 0;
      t.conf += (1 - t.conf) * 0.22;
    }
    this.tracks.forEach((t, ti) => {
      if (usedT.has(ti)) return;
      t.missed++;
      t.conf *= 0.86;
    });
    this.tracks = this.tracks.filter((t) => t.missed <= 14);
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
        conf: 0.2,
        hits: 1,
        missed: 0,
      });
    });
  }

  /** 매 렌더 프레임: 그려지는 박스를 목표로 지수 수렴시킨다 */
  step(dt: number, smoothing: number): void {
    const tau = 0.02 + smoothing * 0.45;
    const k = 1 - Math.exp(-dt / tau);
    for (const t of this.tracks) {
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
