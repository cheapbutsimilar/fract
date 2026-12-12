// 하단 Audio / Motion 드로어: 타임라인 + 24밴드 EQ + 매핑.
// 플레이헤드·EQ·미터는 전부 ref + 엔진 프레임 콜백으로 그린다 → 60Hz 갱신이 React 트리를 건드리지 않는다.
import { ChevronDown, Music, Pause, Play, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { engine } from '../engine/engine';
import { BANDS, onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { AUDIO_ACCEPT, fmtTime, pickFiles } from './actions';
import { Btn, cx, IconBtn } from './controls';
import { LfoControls, MappingRows } from './panels';

const HEIGHT = 244;

function fitCanvas(c: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(c.clientWidth * dpr);
  const h = Math.round(c.clientHeight * dpr);
  if (!w || !h) return null;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const ctx = c.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** 스크럽 트랙: 파형(오디오) 또는 스텝 그리드 + 플레이헤드 */
function Track({ open }: { open: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const t = useT();
  const audio = useStore((s) => s.audio);
  const steps = useStore((s) => s.doc.reactive.steps);
  const loopSec = useStore((s) => s.doc.reactive.loopSec);
  const sourceId = useStore((s) => s.source?.id ?? 0);

  // 정적 배경(파형/그리드)은 입력이 바뀔 때만 다시 그린다
  useEffect(() => {
    if (!open) return;
    const draw = () => {
      const c = canvas.current;
      if (!c) return;
      const ctx = fitCanvas(c);
      if (!ctx) return;
      const w = c.clientWidth;
      const h = c.clientHeight;
      ctx.clearRect(0, 0, w, h);
      const peaks = engine.audio.peaks;
      const dur = engine.audio.buffer?.duration ?? (engine.video?.duration || loopSec);
      if (peaks) {
        ctx.fillStyle = 'rgba(244,244,245,0.5)';
        const n = peaks.length;
        for (let x = 0; x < w; x += 2) {
          const v = peaks[Math.min(n - 1, Math.floor((x / w) * n))];
          const bh = Math.max(1, v * (h - 8));
          ctx.fillRect(x, (h - bh) / 2, 1, bh);
        }
      } else {
        const loops = Math.max(1, dur / loopSec);
        const total = Math.min(512, Math.round(loops * steps));
        for (let i = 0; i <= total; i++) {
          const x = Math.round((i / total) * (w - 1)) + 0.5;
          const major = i % steps === 0;
          ctx.strokeStyle = major ? 'rgba(244,244,245,0.35)' : 'rgba(244,244,245,0.1)';
          ctx.beginPath();
          ctx.moveTo(x, major ? 4 : h * 0.35);
          ctx.lineTo(x, major ? h - 4 : h * 0.65);
          ctx.stroke();
        }
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    if (canvas.current) ro.observe(canvas.current);
    return () => ro.disconnect();
  }, [open, audio, steps, loopSec, sourceId]);

  useEffect(() => {
    if (!open) return;
    return onFrame(() => {
      const el = head.current;
      const w = wrap.current;
      if (!el || !w) return;
      el.style.transform = `translateX(${((runtime.time / (runtime.duration || 1)) * w.clientWidth).toFixed(2)}px)`;
    });
  }, [open]);

  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const seek = (clientX: number) => {
      const r = el.getBoundingClientRect();
      engine.seek(((clientX - r.left) / r.width) * runtime.duration);
    };
    seek(e.clientX);
    const move = (ev: PointerEvent) => seek(ev.clientX);
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <div
      ref={wrap}
      onPointerDown={scrub}
      className="relative h-12 cursor-ew-resize touch-none overflow-hidden rounded-lg border border-line bg-s2"
      role="slider"
      aria-label={t('타임라인 스크럽')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <div ref={head} className="pointer-events-none absolute inset-y-0 left-0 w-px bg-accent will-change-transform">
        <i className="absolute -left-[3px] top-0 block h-[7px] w-[7px] bg-accent" />
      </div>
    </div>
  );
}

/** 24밴드 EQ: 실시간 막대 + 드래그로 밴드별 게인 */
function Eq({ open }: { open: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const t = useT();
  useEffect(() => {
    if (!open) return;
    return onFrame(() => {
      const c = canvas.current;
      if (!c) return;
      const ctx = fitCanvas(c);
      if (!ctx) return;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const gains = useStore.getState().doc.reactive.bandGains;
      const gap = 3;
      const bw = (w - gap * (BANDS - 1)) / BANDS;
      const base = h - 14;
      ctx.clearRect(0, 0, w, h);
      ctx.font = "500 9px 'JetBrains Mono', monospace";
      ctx.textBaseline = 'alphabetic';
      for (let i = 0; i < BANDS; i++) {
        const x = i * (bw + gap);
        const v = Math.min(1, runtime.bands[i]);
        const zone = i < 6 ? 'bass' : i >= 16 ? 'treble' : 'mid';
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        ctx.fillRect(x, 0, bw, base);
        ctx.fillStyle = zone === 'mid' ? 'rgba(244,244,245,0.55)' : '#d7ff3e';
        const bh = Math.max(1, v * base);
        ctx.fillRect(x, base - bh, bw, bh);
        // 게인 마커 (0..2, 1 = 중앙)
        const gy = base - (gains[i] / 2) * base;
        ctx.fillStyle = '#f4f4f5';
        ctx.fillRect(x, Math.max(0, Math.min(base - 1.5, gy - 0.75)), bw, 1.5);
      }
      ctx.fillStyle = 'rgba(244,244,245,0.4)';
      ctx.fillText('BASS', 0, h - 2);
      ctx.fillText('MID', 6 * (bw + gap), h - 2);
      ctx.fillText('TREBLE', 16 * (bw + gap), h - 2);
    });
  }, [open]);

  const drag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    c.setPointerCapture(e.pointerId);
    const apply = (ev: { clientX: number; clientY: number }) => {
      const r = c.getBoundingClientRect();
      const i = Math.max(0, Math.min(BANDS - 1, Math.floor(((ev.clientX - r.left) / r.width) * BANDS)));
      const base = r.height - 14;
      const g = Math.max(0, Math.min(2, (1 - (ev.clientY - r.top) / base) * 2));
      useStore.getState().setBandGain(i, Math.round(g * 20) / 20);
    };
    apply(e);
    const move = (ev: PointerEvent) => apply(ev);
    const up = () => {
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
    };
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
  };

  return (
    <canvas
      ref={canvas}
      onPointerDown={drag}
      onDoubleClick={() => useStore.getState().setReactive({ bandGains: new Array(BANDS).fill(1) })}
      className="h-[104px] w-full cursor-ns-resize touch-none"
      role="img"
      aria-label={t('24밴드 EQ. 드래그해서 밴드별 게인을 조절, 더블클릭으로 초기화')}
    />
  );
}

function TimeText() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 3 !== 0 || !ref.current) return;
      ref.current.textContent = `${fmtTime(runtime.time)} / ${fmtTime(runtime.duration)}`;
    });
  }, []);
  return <span ref={ref} className="font-mono text-[11px] tabular-nums text-fg2" />;
}

function SourceBadge() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last: boolean | null = null;
    return onFrame(() => {
      if (runtime.liveAudio === last || !ref.current) return;
      last = runtime.liveAudio;
      ref.current.textContent = last ? 'FFT · LIVE AUDIO' : 'LFO · SYNTH RHYTHM';
    });
  }, []);
  return <span ref={ref} className="kx-label" />;
}

export function Timeline() {
  const open = useStore((s) => s.timelineOpen);
  const playing = useStore((s) => s.playing);
  const audio = useStore((s) => s.audio);
  const t = useT();
  const ui = useStore((s) => s.ui);
  return (
    <section
      aria-label="Audio / Motion"
      aria-hidden={!open}
      className="shrink-0 overflow-hidden border-line bg-s1 transition-[height] duration-[240ms] ease-[var(--ease-out-expo)]"
      style={{ height: open ? HEIGHT : 0, borderTopWidth: open ? 1 : 0 }}
    >
      <div className="flex" style={{ height: HEIGHT }}>
        {/* 트랜스포트 + 리듬 */}
        <div className="flex w-[248px] shrink-0 flex-col gap-3 border-r border-line p-4">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => ui({ playing: !playing })}
              className="grid h-8 w-8 place-items-center rounded-lg bg-fg text-app hover:brightness-90"
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <TimeText />
          </div>
          <LfoControls />
        </div>

        {/* 타임라인 + EQ */}
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4">
          <div className="flex h-5 items-center justify-between">
            <SourceBadge />
            <div className="flex items-center gap-2">
              {audio ? (
                <span className="flex items-center gap-1.5 text-[11.5px] text-fg2">
                  <Music size={12} />
                  <span className="max-w-[220px] truncate">{audio.name}</span>
                  <button type="button" aria-label={t('오디오 제거')} className="text-fg3 hover:text-fg" onClick={() => engine.clearAudio()}>
                    <X size={12} />
                  </button>
                </span>
              ) : (
                <Btn className="h-6 px-2 text-[11px]" onClick={() => pickFiles(AUDIO_ACCEPT)}>
                  <Music size={12} /> {t('MP3 / WAV 불러오기')}
                </Btn>
              )}
            </div>
          </div>
          <Track open={open} />
          <Eq open={open} />
        </div>

        {/* 매핑 */}
        <div className={cx('kx-scroll w-[264px] shrink-0 border-l border-line p-4')}>
          <div className="mb-3 flex items-center justify-between">
            <span className="kx-label">Reactive Mapping</span>
            <IconBtn title={t('패널 닫기')} onClick={() => ui({ timelineOpen: false })} className="-mr-1.5 -mt-1 h-6 w-6">
              <ChevronDown size={14} />
            </IconBtn>
          </div>
          <MappingRows />
        </div>
      </div>
    </section>
  );
}
