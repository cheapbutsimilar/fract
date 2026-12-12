import { ArrowLeftRight, GripVertical, PanelLeftOpen, Pin, Sparkles, Split, Upload } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { engine } from '../engine/engine';
import { SAMPLES } from '../state/presets';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { inspire, loadSample, MEDIA_ACCEPT, pickFiles } from './actions';
import { Btn, cx, IconBtn } from './controls';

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
  return <div ref={ref} className={className} />;
}

function DropZone() {
  const t = useT();
  return (
    <div className="absolute inset-0 grid place-items-center p-8">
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
          {t('파일은 브라우저 밖으로 나가지 않습니다.')}
        </p>
        <div className="mt-7 flex items-center gap-2.5">
          <Btn variant="accent" className="h-10 px-5 text-[13px]" onClick={() => void inspire()}>
            <Sparkles size={15} />
            Inspire Me
          </Btn>
          <Btn className="h-10 px-4 text-[13px]" onClick={() => pickFiles(MEDIA_ACCEPT)}>
            <Upload size={14} />
            {t('파일 선택')}
          </Btn>
        </div>
        <div className="mt-8 flex gap-2" aria-label={t('샘플 이미지')}>
          {SAMPLES.slice(0, 6).map((s, i) => (
            <button
              key={s.file}
              type="button"
              title={s.title}
              aria-label={t('샘플: {a}').replace('{a}', s.title)}
              onClick={() => void loadSample(i)}
              className="h-12 w-12 overflow-hidden rounded-lg border border-line opacity-70 transition hover:border-line2 hover:opacity-100"
            >
              <img src={`./samples/thumbs/${s.file}`} alt="" draggable={false} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
        <p className="mt-3 font-mono text-[10px] tracking-wide text-fg3">34 FRACT ORIGINALS · AI-GENERATED</p>
      </div>
    </div>
  );
}

function CompareHandle() {
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  useEffect(() => {
    if (ref.current) ref.current.style.left = `${runtime.split * 100}%`;
  }, []);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    e.stopPropagation();
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      // 60Hz 드래그: React 상태 없이 runtime + DOM 스타일만 갱신
      runtime.split = Math.max(0.02, Math.min(0.98, (ev.clientX - r.left) / r.width));
      el.style.left = `${runtime.split * 100}%`;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  return (
    <div
      ref={ref}
      onPointerDown={drag}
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
    <div className={cx('pointer-events-none absolute top-3 z-10 hidden font-mono text-[10px] tracking-wide text-fg3 xl:block', leftOpen ? 'left-4' : 'left-14')}>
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

export function Stage() {
  const source = useStore((s) => s.source);
  const compare = useStore((s) => s.compare);
  const bypass = useStore((s) => s.bypass);
  const tool = useStore((s) => s.tool);
  const leftOpen = useStore((s) => s.leftOpen);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const scrollRef = useRef<HTMLDivElement>(null);
  const strokeRef = useRef<number[] | null>(null);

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
    if (tool !== 'pen' || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = norm(e);
    strokeRef.current = [x, y];
    runtime.liveStroke = strokeRef.current;
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = strokeRef.current;
    if (!s) return;
    const [x, y] = norm(e);
    const lx = s[s.length - 2];
    const ly = s[s.length - 1];
    if (Math.hypot(x - lx, y - ly) > 0.003) s.push(Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y)));
  };
  const onUp = () => {
    const s = strokeRef.current;
    if (!s) return;
    strokeRef.current = null;
    runtime.liveStroke = null;
    useStore.getState().addStroke(s);
  };
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'select') return;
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
        >
          <CanvasHost />
          {compare && !bypass && <CompareHandle />}
        </div>
      </div>
      {!source && <DropZone />}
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
        <div className="kx-glass pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full px-3.5 py-1.5 text-[11.5px] text-fg2">
          {t('펜 모드 · 드래그해서 림라이트 패스를 그리세요')}
        </div>
      )}
      <StageInfo />
    </div>
  );
}
