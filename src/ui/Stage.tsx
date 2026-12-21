import { ArrowLeftRight, GripVertical, PanelLeftOpen, Pin, Sparkles, Split, Upload } from 'lucide-react';
import { brushDiameter, currentBrush, dragBrush, setActiveBrushKind, setBrushValue, type BrushTarget } from './brushSize';
import { useEffect, useRef, useState } from 'react';
import { engine } from '../engine/engine';
import { SAMPLES, SAMPLE_IMAGES, SAMPLE_VIDEOS, sampleThumb } from '../state/presets';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { inspire, loadSample, MEDIA_ACCEPT, pickFiles } from './actions';
import { Btn, cx, IconBtn } from './controls';

let orbitDragged = false;

/** 엔진이 소유한 단일 <canvas> 를 이 위치에 붙인다 (Studio 스테이지 / Flow 출력 노드 공용) */
export function CanvasHost({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.appendChild(engine.canvas);
    return () => {
      if (engine.canvas.parentElement === el) el.removeChild(engine.canvas);
    };
  }, []);
  const orbit = useStore(s => s.sources.mode === 'ascii3d' && (s.view === 'media' || s.view === 'studio' && s.tool === 'select'));
  useEffect(() => {
    if (!orbit) return;
    const canvas = engine.canvas;
    const pointers = new Map<number, { x: number; y: number; id: number; distance: number; moved: boolean }>();
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const adjust = (dx: number, dy: number, scale = 1) => {
      const s = useStore.getState().sources;
      const p = s.ascii3d;
      const turn = ((p.turn + dx * 270 / Math.max(1, canvas.clientWidth) + 540) % 360) - 180;
      const tilt = clamp(p.tilt - dy * 160 / Math.max(1, canvas.clientHeight), -60, 60);
      const zoom = clamp(p.zoom * scale, 0.5, 1.8);
      void engine.setSources({ ...s, ascii3d: { ...p, turn, tilt, zoom } });
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (!pointers.size) orbitDragged = false;
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, id: e.pointerId, distance: 0, moved: false });
    };
    const move = (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      prev.distance += Math.hypot(dx, dy);
      if (prev.distance > 4) prev.moved = true;
      const other = [...pointers.values()].find(v => v.id !== e.pointerId);
      if (other) {
        const distance = (x: number, y: number) => Math.hypot(other.x - x, other.y - y);
        adjust(0, 0, distance(e.clientX, e.clientY) / Math.max(1, distance(prev.x, prev.y)));
      } else adjust(dx, dy);
      prev.x = e.clientX;
      prev.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (pointers.get(e.pointerId)?.moved) orbitDragged = true;
      pointers.delete(e.pointerId);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      adjust(0, 0, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.001)));
    };
    const controller = new AbortController();
    const opts = { signal: controller.signal };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    canvas.addEventListener('pointerdown', down, opts);
    canvas.addEventListener('pointermove', move, opts);
    canvas.addEventListener('pointerup', up, opts);
    canvas.addEventListener('lostpointercapture', up, opts);
    canvas.addEventListener('wheel', wheel, { ...opts, passive: false });
    return () => {
      controller.abort();
      orbitDragged = false;
      canvas.style.touchAction = canvas.style.cursor = '';
    };
  }, [orbit]);
  return <div ref={ref} className={className} />;
}

function DropZone() {
  const t = useT();
  // 드롭존 샘플 레일: 대표 이미지 4장 + 영상 4편(포스터 썸네일)
  const rail = [...SAMPLE_IMAGES.slice(0, 4), ...SAMPLE_VIDEOS];
  return (
    <div className="absolute inset-0 grid grid-cols-1 place-items-center overflow-auto p-8 pb-20 @max-[450px]:px-2">
      <div className="flex w-full max-w-[460px] flex-col items-center rounded-2xl border border-dashed border-line2 px-8 py-12 text-center">
        <div className="kx-label mb-5">Drop image or video</div>
        <h2 className="text-[26px] font-semibold leading-tight tracking-tight">
          {t('픽셀을 늘리고, 추적하고,')}
          <br />
          {t('빛으로 다시 그립니다')}
        </h2>
        <p className="mt-3 text-[12.5px] leading-relaxed text-fg3">
          {t('PNG · JPG · MP4 · WebM 을 여기로 끌어다 놓으세요.')}
          <br />
          {t('게스트 파일은 이 기기에 저장되며 로그인 후 업로드는 계정에 동기화됩니다.')}
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Btn variant="accent" className="h-10 px-5 text-[13px]" onClick={() => void inspire()}>
            <Sparkles size={15} />
            Inspire Me
          </Btn>
          <Btn className="h-10 px-4 text-[13px]" onClick={() => pickFiles(MEDIA_ACCEPT)}>
            <Upload size={14} />
            {t('파일 선택')}
          </Btn>
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-2" aria-label={t('샘플 이미지')}>
          {rail.map((s) => (
            <button
              key={s.file}
              type="button"
              title={s.title}
              aria-label={t('샘플: {a}').replace('{a}', s.title)}
              onClick={() => void loadSample(SAMPLES.indexOf(s))}
              className="h-12 w-12 overflow-hidden rounded-lg border border-line opacity-70 transition hover:border-line2 hover:opacity-100"
            >
              <img src={sampleThumb(s.file)} alt="" draggable={false} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
        <p className="mt-3 font-mono text-[10px] tracking-wide text-fg3">34 ORIGINALS · 4 MOTION SAMPLES · AI-GENERATED</p>
      </div>
    </div>
  );
}

function CompareHandle() {
  const t = useT();
  const [split, setSplit] = useState(runtime.split);
  const update = (value: number) => {
    runtime.split = Math.max(0.02, Math.min(0.98, value));
    setSplit(runtime.split);
  };
  return (
    <div
      style={{ left: `${split * 100}%` }}
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuemin={2}
      aria-valuemax={98}
      aria-valuenow={Math.round(split * 100)}
      onKeyDown={e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        update(split + (e.key === 'ArrowRight' ? 0.01 : -0.01));
      }}
      onPointerDown={e => {
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const r = e.currentTarget.parentElement!.getBoundingClientRect();
        update((e.clientX - r.left) / r.width);
      }}
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-y-0 z-10 -ml-3 w-6 cursor-ew-resize touch-none"
      role="separator"
      aria-label={t('Before / After 분할선')}
    >
      <i className="absolute inset-y-0 left-1/2 block w-px -translate-x-1/2 bg-fg" />
      <span className="absolute left-1/2 top-1/2 grid h-8 w-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md bg-fg text-app">
        <GripVertical size={12} />
      </span>
      <span className="kx-label pointer-events-none absolute right-full top-3 mr-1 rounded bg-black/70 px-1.5 py-0.5 !text-fg">Before</span>
      <span className="kx-label pointer-events-none absolute left-full top-3 ml-1 rounded bg-black/70 px-1.5 py-0.5 !text-fg">After</span>
    </div>
  );
}

const BAR_INSET = 60;

function StageInfo() {
  const ref = useRef<HTMLSpanElement>(null);
  const source = useStore((s) => s.source);
  const leftOpen = useStore((s) => s.leftOpen);
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 15 !== 0 || !ref.current || !engine.renderer) return;
      ref.current.textContent = `RENDER ${engine.renderer.w}×${engine.renderer.h} · ${runtime.cellCount} CELLS · ${runtime.trackCount} TRACKS`;
    });
  }, []);
  if (!source) return null;
  return (
    <div className={cx('pointer-events-none absolute right-4 top-3 z-10 hidden truncate font-mono text-[10px] tracking-wide text-fg3 xl:block', leftOpen ? 'left-4' : 'left-14')}>
      <span>
        {source.name.toUpperCase()} · {source.w}×{source.h}
      </span>
      <span className="mx-2 opacity-40">/</span>
      <span ref={ref} />
    </div>
  );
}

export function CellMenu() {
  const menu = useStore((s) => s.cellMenu);
  const stretch = useStore((s) => s.doc.stretch);
  const ui = useStore((s) => s.ui);
  const cellAction = useStore((s) => s.cellAction);
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ui({ cellMenu: null });
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && ui({ cellMenu: null });
    const t = window.setTimeout(() => window.addEventListener('pointerdown', down), 0);
    window.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, [menu, ui]);
  if (!menu) return null;
  const pinned = stretch.pinned.includes(menu.path);
  const flipped = stretch.flipped.includes(menu.path);
  const x = Math.min(window.innerWidth - 212, menu.x + 10);
  const y = Math.min(window.innerHeight - 168, menu.y + 10);
  const act = (a: 'pin' | 'flip' | 'split') => {
    cellAction(menu.path, a);
    ui({ cellMenu: null });
  };
  const item = 'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12px] text-fg2 hover:bg-s3 hover:text-fg';
  return (
    <div ref={ref} role="menu" aria-label={t('셀 편집')} className="kx-pop kx-glass fixed z-[60] w-[200px] rounded-xl p-1.5" style={{ left: x, top: y }}>
      <div className="flex items-center justify-between px-2.5 pb-1.5 pt-1">
        <span className="kx-label">Cell {menu.path}</span>
        <span className="font-mono text-[10px] text-fg3">{menu.dir === 0 ? 'PIN' : menu.dir === 1 ? 'H' : 'V'}</span>
      </div>
      <button type="button" role="menuitem" className={item} onClick={() => act('pin')}>
        <Pin size={13} className={pinned ? 'text-accent' : undefined} />
        {pinned ? t('원본 고정 해제') : t('원본 고정')}
      </button>
      <button type="button" role="menuitem" className={cx(item, pinned && 'pointer-events-none opacity-40')} onClick={() => act('flip')}>
        <ArrowLeftRight size={13} className={flipped ? 'text-accent' : undefined} />
        {t('스트레치 방향 반전 (H↔V)')}
      </button>
      <button type="button" role="menuitem" className={item} onClick={() => act('split')}>
        <Split size={13} />
        {t('추가 분할')}
      </button>
    </div>
  );
}

/** 펜 모드일 때 캔버스 위에 붙는 두께 슬라이더 — 키보드 없이도 조절할 수 있게 */
function PenSizePill() {
  const t = useT();
  const width = useStore((s) => s.doc.pen.width);
  return (
    <div
      data-brush-slider=""
      className="kx-glass absolute bottom-[72px] left-4 z-20 flex w-[200px] items-center gap-2 rounded-full px-3 py-1.5"
    >
      <span className="whitespace-nowrap font-mono text-[10px] tracking-wide text-fg3">{t('펜 두께')}</span>
      <input
        type="range"
        aria-label={t('펜 두께')}
        min={1}
        max={30}
        step={0.5}
        value={width}
        onChange={(e) => setBrushValue(currentBrush(), e.target.valueAsNumber)}
        className="kx-range min-w-0 flex-1"
      />
      <span className="w-6 text-right font-mono text-[10px] text-fg2">{width}</span>
    </div>
  );
}

export function Stage() {
  const source = useStore((s) => s.source);
  const compare = useStore((s) => s.compare);
  const holding = useStore((s) => s.holdingOriginal);
  const bypass = useStore((s) => s.bypass);
  const tool = useStore((s) => s.tool);
  const leftOpen = useStore((s) => s.leftOpen);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const scrollRef = useRef<HTMLDivElement>(null);
  const strokeRef = useRef<number[] | null>(null);
  /** Alt+우클릭 좌우 드래그 브러시 크기 조절 */
  const resizeRef = useRef<{ start: number; x0: number; target: BrushTarget } | null>(null);
  const [brushCursor, setBrushCursor] = useState<{ x: number; y: number; d: number; label: string } | null>(null);

  useEffect(() => {
    setActiveBrushKind(tool === 'pen' ? 'pen' : null);
    setBrushCursor(null);
    return () => {
      setActiveBrushKind(null);
      runtime.liveStroke = null;
      strokeRef.current = null;
      resizeRef.current = null;
    };
  }, [tool]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // 하단 플로팅 액션바(BAR_INSET)만큼은 캔버스가 차지하지 않게 한다.
    const sync = () => engine.setViewport(el.clientWidth, el.clientHeight - BAR_INSET);
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    sync();
    return () => ro.disconnect();
  }, []);

  const norm = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = engine.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (holding) return;
    // Alt + 우클릭 드래그: 브러시 크기 실시간 조절
    if (e.button === 2 && e.altKey) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const target = currentBrush();
      resizeRef.current = { start: target.value, x0: e.clientX, target };
      const d = brushDiameter(target, engine.canvas.getBoundingClientRect().height);
      setBrushCursor({ x: e.clientX, y: e.clientY, d, label: `${target.label} ${target.value.toFixed(target.kind === 'mask' ? 2 : 0)}` });
      return;
    }
    if (tool !== 'pen' || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = norm(e);
    strokeRef.current = [x, y];
    runtime.liveStroke = strokeRef.current;
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const resize = resizeRef.current;
    if (resize) {
      const v = dragBrush(resize.target, resize.start, e.clientX - resize.x0);
      const d = brushDiameter({ ...resize.target, value: v }, engine.canvas.getBoundingClientRect().height);
      setBrushCursor({ x: e.clientX, y: e.clientY, d, label: `${resize.target.label} ${v.toFixed(resize.target.kind === 'mask' ? 2 : 0)}` });
      return;
    }
    const s = strokeRef.current;
    if (!s) return;
    const [x, y] = norm(e);
    const lx = s[s.length - 2];
    const ly = s[s.length - 1];
    if (Math.hypot(x - lx, y - ly) > 0.003) s.push(Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y)));
  };
  const onUp = () => {
    if (resizeRef.current) {
      resizeRef.current = null;
      setBrushCursor(null);
      return;
    }
    const s = strokeRef.current;
    if (!s) return;
    strokeRef.current = null;
    runtime.liveStroke = null;
    useStore.getState().addStroke(s);
  };
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (orbitDragged) { orbitDragged = false; return; }
    if (holding || tool !== 'select') return;
    const st = useStore.getState();
    if (!st.doc.pipeline.some((n) => n.type === 'stretch' && n.enabled)) return;
    const [x, y] = norm(e);
    const cell = engine.hitCell(x, y);
    if (cell) ui({ cellMenu: { x: e.clientX, y: e.clientY, path: cell.path, dir: cell.dir } });
  };

  return (
    <div className="absolute inset-0 bg-app">
      {!leftOpen && (
        <IconBtn title={t('탐색기 펼치기')} onClick={() => ui({ leftOpen: true })} className="absolute left-3 top-3 z-20 border border-line bg-s1">
          <PanelLeftOpen size={15} strokeWidth={1.6} />
        </IconBtn>
      )}
      <div ref={scrollRef} className="absolute inset-0 flex overflow-auto [scrollbar-width:none]" style={{ paddingBottom: BAR_INSET }}>
        <div
          className={cx('relative m-auto shrink-0', !source && 'hidden', tool === 'pen' ? 'cursor-crosshair touch-none' : 'cursor-default')}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onClick={onClick}
          onContextMenu={(e) => {
            if (e.altKey) e.preventDefault();
          }}
        >
          <CanvasHost />
          {compare && !bypass && !holding && <CompareHandle />}
        </div>
      </div>
      {!source && <DropZone />}
      {holding && !bypass && source && (
        <span className="kx-label pointer-events-none absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-md bg-black/75 px-2.5 py-1.5 !text-white">Before</span>
      )}
      {bypass && source && (
        <div
          data-bypass-badge=""
          className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border border-danger/40 bg-black/70 px-3 py-1 font-mono text-[10.5px] tracking-[0.08em] text-danger"
        >
          {t('효과 OFF · 원본 표시 중')}
        </div>
      )}
      {engine.error && (
        <div className="absolute inset-x-0 top-4 mx-auto w-fit rounded-lg border border-danger/50 bg-s1 px-4 py-2 text-[12px] text-danger">
          {engine.error}
        </div>
      )}
      {tool === 'pen' && source && (
        <>
          <div
            hidden={bypass || holding}
            className="kx-glass pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full px-3.5 @max-[500px]:hidden py-1.5 text-[11.5px] text-fg2">
            {t('펜 모드 · 드래그해서 림라이트 패스를 그리세요')}
          </div>
          <PenSizePill />
        </>
      )}
      {brushCursor && (
        <div
          aria-hidden
          data-brush-cursor=""
          className="pointer-events-none fixed z-[70] -translate-x-1/2 -translate-y-1/2 rounded-full border border-accent/90 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
          style={{ left: brushCursor.x, top: brushCursor.y, width: brushCursor.d, height: brushCursor.d }}
        >
          <span className="absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-accent">
            {brushCursor.label}
          </span>
        </div>
      )}
      {tool !== 'pen' && !bypass && !holding && !compare && <StageInfo />}
    </div>
  );
}
