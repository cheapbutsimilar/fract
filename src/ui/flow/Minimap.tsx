// 미니맵: 노드 사각형 + 현재 뷰포트. 클릭/드래그로 이동한다. 2D 캔버스에 명령형으로 그린다.
import { useEffect, useRef } from 'react';
import { T } from '../../state/i18n';
import { useFlow } from './controller';
import { boundsOf } from './layout';

const W = 208;
const H = 136;

interface Map {
  ox: number;
  oy: number;
  s: number;
}

export function Minimap() {
  const ctl = useFlow();
  const ref = useRef<HTMLCanvasElement>(null);
  const map = useRef<Map>({ ox: 0, oy: 0, s: 1 });

  useEffect(() => {
    const draw = () => {
      const c = ref.current;
      const g = c?.getContext('2d');
      if (!c || !g) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== W * dpr) {
        c.width = W * dpr;
        c.height = H * dpr;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const rects = ctl.rects();
      const vis = ctl.vp.visible();
      const b = boundsOf([...rects, vis]);
      if (!b) return;
      const pad = 8;
      const s = Math.min((W - pad * 2) / b.w, (H - pad * 2) / b.h);
      const ox = pad + (W - pad * 2 - b.w * s) / 2 - b.x * s;
      const oy = pad + (H - pad * 2 - b.h * s) / 2 - b.y * s;
      map.current = { ox, oy, s };
      for (const r of rects) {
        g.fillStyle =
          r.kind === 'source' || r.kind === 'output'
            ? 'rgba(215,255,62,0.75)'
            : r.kind === 'branchOut'
              ? 'rgba(124,200,255,0.7)'
              : r.kind === 'audio' || r.kind === 'lfo'
                ? 'rgba(255,138,61,0.7)'
                : 'rgba(244,244,245,0.32)';
        g.fillRect(ox + r.x * s, oy + r.y * s, Math.max(2, r.w * s), Math.max(2, r.h * s));
      }
      g.strokeStyle = 'rgba(244,244,245,0.85)';
      g.lineWidth = 1;
      g.strokeRect(ox + vis.x * s + 0.5, oy + vis.y * s + 0.5, vis.w * s, vis.h * s);
      g.fillStyle = 'rgba(255,255,255,0.04)';
      g.fillRect(ox + vis.x * s, oy + vis.y * s, vis.w * s, vis.h * s);
    };
    ctl.onMinimap = draw;
    const unsub = ctl.vp.subscribe(draw);
    draw();
    return () => {
      ctl.onMinimap = null;
      unsub();
    };
  }, [ctl]);

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    // 드래그 동안에는 시작 시점의 매핑을 고정한다(뷰포트가 경계에 포함되어 움직이므로)
    const m = { ...map.current };
    const go = (cx: number, cy: number) => {
      const r = el.getBoundingClientRect();
      ctl.vp.centerOn(((cx - r.left) * W / r.width - m.ox) / m.s, ((cy - r.top) * H / r.height - m.oy) / m.s);
    };
    go(e.clientX, e.clientY);
    const move = (ev: PointerEvent) => go(ev.clientX, ev.clientY);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  return (
    <div data-flow-ui="" className="kx-glass absolute bottom-20 [@container(height<300px)]:hidden right-4 z-20 w-[22%] max-w-[210px] overflow-hidden rounded-lg">
      <canvas
        ref={ref}
        style={{ aspectRatio: W / H }}
        className="block w-full cursor-pointer"
        aria-label={T('미니맵 — 클릭하거나 끌어서 이동')}
        onPointerDown={onDown}
        data-flow-minimap=""
      />
    </div>
  );
}
