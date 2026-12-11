// 캔버스 뷰포트(팬/줌). React 상태가 아니라 ref + transform 으로만 갱신한다(리렌더 없음).
// 변경은 구독자(미니맵·줌 표시)에 알리고 localStorage 에 저장한다.
import { VIEW_KEY, ZOOM_MAX, ZOOM_MIN } from './constants';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clampZ = (z: number): number => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

export class Viewport {
  x = 0;
  y = 0;
  z = 1;
  root: HTMLElement | null = null;
  world: HTMLElement | null = null;
  /** 저장된 뷰가 있었는지 (없으면 첫 진입 때 Fit) */
  restored = false;
  private subs = new Set<() => void>();
  private saveTimer = 0;

  constructor() {
    try {
      const raw = localStorage.getItem(VIEW_KEY);
      if (raw) {
        const v = JSON.parse(raw) as { x?: number; y?: number; z?: number };
        if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) {
          this.x = v.x!;
          this.y = v.y!;
          this.z = clampZ(v.z!);
          this.restored = true;
        }
      }
    } catch {
      /* 저장본 없음 */
    }
  }

  attach(root: HTMLElement, world: HTMLElement): void {
    this.root = root;
    this.world = world;
    this.apply();
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }

  set(x: number, y: number, z = this.z): void {
    this.x = x;
    this.y = y;
    this.z = clampZ(z);
    this.apply();
    for (const fn of this.subs) fn();
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({ x: this.x, y: this.y, z: this.z }));
      } catch {
        /* noop */
      }
    }, 250);
  }

  apply(): void {
    if (this.world) this.world.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.z})`;
    if (this.root) {
      const s = 22 * this.z;
      this.root.style.backgroundSize = `${s}px ${s}px`;
      this.root.style.backgroundPosition = `${this.x}px ${this.y}px`;
    }
  }

  /** 루트 기준 화면 좌표(px)를 중심으로 줌 */
  zoomAt(px: number, py: number, z: number): void {
    const nz = clampZ(z);
    const wx = (px - this.x) / this.z;
    const wy = (py - this.y) / this.z;
    this.set(px - wx * nz, py - wy * nz, nz);
  }

  pan(dx: number, dy: number): void {
    this.set(this.x + dx, this.y + dy);
  }

  /** client 좌표 → 월드 좌표 */
  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.root?.getBoundingClientRect();
    const left = r?.left ?? 0;
    const top = r?.top ?? 0;
    return { x: (clientX - left - this.x) / this.z, y: (clientY - top - this.y) / this.z };
  }

  size(): { w: number; h: number } {
    return { w: this.root?.clientWidth ?? 1, h: this.root?.clientHeight ?? 1 };
  }

  /** 지금 화면에 보이는 월드 사각형 */
  visible(): Rect {
    const { w, h } = this.size();
    return { x: -this.x / this.z, y: -this.y / this.z, w: w / this.z, h: h / this.z };
  }

  /** 월드 점을 화면 중앙으로 */
  centerOn(wx: number, wy: number): void {
    const { w, h } = this.size();
    this.set(w / 2 - wx * this.z, h / 2 - wy * this.z);
  }

  fit(b: Rect | null, pad = 64, maxZ = 1): void {
    if (!b) return;
    const { w, h } = this.size();
    const z = clampZ(Math.min(maxZ, (w - pad * 2) / Math.max(1, b.w), (h - pad * 2 - 40) / Math.max(1, b.h)));
    this.set(w / 2 - (b.x + b.w / 2) * z, h / 2 - (b.y + b.h / 2) * z + 10, z);
  }

  /** 100% 로 — 화면 중앙 기준 */
  reset(): void {
    const { w, h } = this.size();
    this.zoomAt(w / 2, h / 2, 1);
  }
}
