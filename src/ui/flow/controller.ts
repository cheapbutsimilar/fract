// Flow 캔버스 컨트롤러: 뷰포트·카드 DOM 레지스트리·와이어/미니맵 다시 그리기 예약.
// React 트리 밖의 명령형 상태를 한곳에 모아 카드(memo)들이 안정된 참조 하나만 받도록 한다.
import { createContext, useContext } from 'react';
import type { VKind } from './constants';
import { estimateSize, type Size } from './layout';
import { Viewport, type Rect } from './viewport';

export interface Pt {
  x: number;
  y: number;
}

interface Entry {
  el: HTMLElement;
  kind: VKind;
}

export class FlowController {
  vp = new Viewport();
  private els = new Map<string, Entry>();
  private ro: ResizeObserver | null = null;
  private raf = 0;
  /** 와이어 레이어가 등록 */
  onWires: (() => void) | null = null;
  /** 미니맵이 등록 */
  onMinimap: (() => void) | null = null;
  /** 와이어 드래그 미리보기 경로 (Wires 가 등록) */
  setPreview: (d: string | null, color?: string, dashed?: boolean) => void = () => undefined;

  // ── FlowCanvas 가 연결하는 UI 콜백 ──
  select: (id: string | null) => void = () => undefined;
  openNodeMenu: (id: string, clientX: number, clientY: number) => void = () => undefined;

  constructor() {
    if (typeof ResizeObserver !== 'undefined') this.ro = new ResizeObserver(() => this.schedule());
  }

  /** 카드 루트 등록 (ref 콜백) */
  register(id: string, kind: VKind, el: HTMLElement | null): void {
    const prev = this.els.get(id);
    if (prev && prev.el !== el) this.ro?.unobserve(prev.el);
    if (el) {
      this.els.set(id, { el, kind });
      this.ro?.observe(el);
    } else this.els.delete(id);
    this.schedule();
  }

  element(id: string): HTMLElement | null {
    return this.els.get(id)?.el ?? null;
  }

  /** 측정된 카드 크기 (변환 전 레이아웃 크기) — 없으면 추정값 */
  sizeOf = (id: string, kind: VKind): Size => {
    const e = this.els.get(id);
    if (e && e.el.offsetWidth) return { w: e.el.offsetWidth, h: e.el.offsetHeight };
    return estimateSize(id, kind);
  };

  /** 카드 월드 사각형 (드래그 중 transform 반영) */
  rects(): (Rect & { id: string; kind: VKind })[] {
    const out: (Rect & { id: string; kind: VKind })[] = [];
    for (const [id, e] of this.els) {
      const p = readPos(e.el);
      out.push({ id, kind: e.kind, x: p.x, y: p.y, w: e.el.offsetWidth, h: e.el.offsetHeight });
    }
    return out;
  }

  /** 와이어·미니맵을 다음 프레임에 한 번 다시 그린다 */
  schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.onWires?.();
      this.onMinimap?.();
    });
  }

  /** data-anchor 요소들의 월드 중심 좌표 */
  anchors(): Map<string, Pt> {
    const map = new Map<string, Pt>();
    const root = this.vp.root;
    if (!root) return map;
    const rr = root.getBoundingClientRect();
    const { x, y, z } = this.vp;
    root.querySelectorAll<HTMLElement>('[data-anchor]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      map.set(el.dataset.anchor!, { x: (r.left + r.width / 2 - rr.left - x) / z, y: (r.top + r.height / 2 - rr.top - y) / z });
    });
    return map;
  }

  anchor(key: string): Pt | null {
    const root = this.vp.root;
    const el = root?.querySelector<HTMLElement>(`[data-anchor="${key}"]`);
    if (!root || !el) return null;
    const rr = root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: (r.left + r.width / 2 - rr.left - this.vp.x) / this.vp.z, y: (r.top + r.height / 2 - rr.top - this.vp.y) / this.vp.z };
  }

  dispose(): void {
    this.ro?.disconnect();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}

/** 카드 요소의 현재 월드 좌표 (data-x / data-y — 드래그 중에도 갱신) */
export function readPos(el: HTMLElement): Pt {
  return { x: Number(el.dataset.x) || 0, y: Number(el.dataset.y) || 0 };
}

export function writePos(el: HTMLElement, p: Pt): void {
  el.dataset.x = String(p.x);
  el.dataset.y = String(p.y);
  el.style.transform = `translate(${p.x}px, ${p.y}px)`;
}

export const FlowCtx = createContext<FlowController | null>(null);

export function useFlow(): FlowController {
  const c = useContext(FlowCtx);
  if (!c) throw new Error('FlowCtx 없음');
  return c;
}

/** 베지어 와이어 경로 */
export function wirePath(a: Pt, b: Pt): string {
  const dx = Math.max(48, Math.abs(b.x - a.x) * 0.5);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} C${(a.x + dx).toFixed(1)} ${a.y.toFixed(1)} ${(b.x - dx).toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}
