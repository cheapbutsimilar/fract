// 하단 Audio / Motion 드로어: 타임라인 + 24밴드 EQ + 매핑.
// 플레이헤드·EQ·미터·프레임 표시는 전부 ref + 엔진 프레임 콜백으로 그린다 → 60Hz 갱신이 React 트리를 건드리지 않는다.
import { ChevronDown, Music, Pause, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { markerAt, moveMarker, putMarker } from '../state/markers';
import { useLibrary } from '../state/library';
import { buildLook, LOOKS } from '../state/presets';
import { engine } from '../engine/engine';
import { resolveFps } from '../engine/export';
import { BANDS, onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { AUDIO_ACCEPT, fmtTime, pickFiles } from './actions';
import { Btn, cx, IconBtn } from './controls';
import { LfoControls, MappingRows } from './panels';
import {
  clampHeight,
  clampLeft,
  clampRight,
  saveTimelineLayout,
  TL_HEIGHT_DEFAULT,
  TL_HEIGHT_MAX,
  TL_HEIGHT_MIN,
  TL_LEFT_DEFAULT,
  TL_LEFT_MAX,
  TL_LEFT_MIN,
  TL_RIGHT_DEFAULT,
  TL_RIGHT_MAX,
  TL_RIGHT_MIN,
  panelHeight,
  readTimelineLayout,
} from './timelineLayout';

function Markers() {
  const t = useT();
  const markers = useStore((s) => s.doc.markers);
  const enabled = useStore((s) => s.doc.markersEnabled);
  const source = useStore((s) => s.source);
  const seconds = useStore((s) => s.stillSeconds);
  const duration = source && source.kind !== 'image' ? source.duration : seconds;
  const items = useLibrary((s) => s.items);
  const mine = items.filter((i) => i.kind === 'look');
  const [choice, setChoice] = useState('');
  const [time, setTime] = useState('');
  const { mutate, notify } = useStore.getState();
  const [active, setActive] = useState<number>();
  const select = useRef<HTMLSelectElement>(null);
  // 휠로 오갈 수 있는 룩 순서 — 화면의 옵션(기본 그래프 → My Looks → 내장 룩)과 같다
  const order = ['', ...mine.map((i) => i.id), ...LOOKS.map((l) => l.id)];
  const orderRef = useRef(order);
  orderRef.current = order;
  const choiceRef = useRef(choice);
  choiceRef.current = choice;
  // select 의 wheel 은 React 의 passive 리스너로 preventDefault 가 막힌다 — 네이티브로 붙인다
  useEffect(() => {
    const el = select.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const list = orderRef.current;
      const at = list.indexOf(choiceRef.current);
      const next = list[Math.max(0, Math.min(list.length - 1, (at < 0 ? 0 : at) + (e.deltaY > 0 ? 1 : -1)))];
      if (next !== undefined && next !== choiceRef.current) setChoice(next);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    if (!enabled || !markers.length) return;
    let previous: number | undefined = -1;
    return onFrame(() => {
      const next = markerAt(markers, runtime.time)?.at;
      if (previous !== next) {
        previous = next;
        setActive(next);
      }
    });
  }, [enabled, markers]);

  function add() {
    const at = Math.round((time === '' ? runtime.time : Number(time)) * 1000) / 1000;
    if (at < 0 || at >= duration || !Number.isFinite(at)) return notify(t('타임라인 범위 안의 시간을 입력하세요'));
    const { doc, lookId } = useStore.getState();
    const custom = mine.find((i) => i.id === choice);
    const spec = LOOKS.find((i) => i.id === choice);
    const label =
      custom?.name ??
      spec?.name ??
      mine.find((i) => i.id === lookId)?.name ??
      LOOKS.find((i) => i.id === lookId)?.name ??
      t('기본 그래프');
    const look = custom?.doc ?? (spec ? buildLook(spec) : doc);
    mutate((d) => putMarker(d, at, label, look), { fresh: true });
    setTime('');
  }

  return (
    <div className="flex h-10 shrink-0 items-center gap-2 overflow-x-auto border-b border-line px-4 text-[11px]">
      <span className="kx-label shrink-0">Look Markers</span>
      <select
        ref={select}
        aria-label={t('마커 룩')}
        title={t('휠 올리기 / 내리기로 이전·다음 룩')}
        value={choice}
        onChange={(e) => setChoice(e.target.value)}
        className="h-6 w-32 shrink-0 rounded border border-line2 bg-s2 px-1"
      >
        <option value="">{t('기본 그래프')}</option>
        {!!mine.length && (
          <optgroup label="My Looks">
            {mine.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Looks">
          {LOOKS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </optgroup>
      </select>
      <input
        type="number"
        min="0"
        step="0.001"
        max={duration}
        placeholder={t('현재 위치')}
        aria-label={t('마커 시간 (초)')}
        value={time}
        onChange={(e) => setTime(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
        className="h-6 w-[82px] shrink-0 rounded border border-line2 bg-s2 pl-2 font-mono select-text"
      />
      <Btn className="shrink-0" onClick={add}>
        + {t('마커')}
      </Btn>
      {!!markers.length && (
        <button
          className="shrink-0 rounded border border-line2 px-2 py-1 text-fg2 aria-pressed:text-accent"
          aria-pressed={enabled}
          onClick={() => mutate((d) => ({ ...d, markersEnabled: !enabled }), { fresh: true })}
        >
          {enabled ? t('마커 켜짐') : t('기본 그래프')}
        </button>
      )}
      {markers.map((m, i) => {
        const end = Math.min(duration, markers[i + 1]?.at ?? duration);
        return (
          <div
            key={m.at}
            aria-current={enabled && active === m.at ? 'time' : undefined}
            className="flex shrink-0 items-center gap-1 rounded bg-s3 px-2 py-1 aria-[current=time]:text-accent"
          >
            <button
              disabled={m.at >= duration}
              className="max-w-52 truncate hover:text-accent disabled:opacity-50"
              onClick={() => {
                engine.seek(m.at);
                setTime(String(m.at));
              }}
            >
              {m.at}–{end > m.at ? Number(end.toFixed(3)) : '…'}s · {m.name}
            </button>
            <button
              aria-label={t('마커 삭제') + ' ' + m.at}
              onClick={() => {
                mutate((d) => ({ ...d, markers: d.markers.filter((x) => x.at !== m.at) }), { fresh: true });
                setTime('');
              }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 상단 바 가운데의 현재 / 끝 프레임 — Export FPS 기준으로 매 프레임 갱신 */
function FrameReadout() {
  const ref = useRef<HTMLSpanElement>(null);
  const fpsChoice = useStore((s) => s.exp.fps);
  const srcFps = useStore((s) => s.srcFps);
  const fps = resolveFps(fpsChoice, srcFps);
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 2 !== 0 || !ref.current) return;
      const total = Math.max(0, Math.round(runtime.duration * fps));
      const cur = Math.max(0, Math.min(total, Math.round(runtime.time * fps)));
      ref.current.textContent = `${cur} / ${total}`;
    });
  }, [fps]);
  return (
    <span className="flex items-center gap-2">
      <span className="kx-label">Frame</span>
      <span ref={ref} data-fract-frames className="min-w-[8ch] text-center font-mono text-[11px] tabular-nums text-fg2">
        0 / 0
      </span>
    </span>
  );
}

/** 마커 전용 트랙 — 스크러버와 분리해 마커만 그리고, 좌우로 끌어 위치를 옮긴다 */
function MarkerTrack() {
  const t = useT();
  const markers = useStore((s) => s.doc.markers);
  const enabled = useStore((s) => s.doc.markersEnabled);
  const source = useStore((s) => s.source);
  const seconds = useStore((s) => s.stillSeconds);
  const duration = Math.max(0.001, source && source.kind !== 'image' ? source.duration : seconds);
  const lane = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; at: number } | null>(null);
  const dragRef = useRef<{ from: number; at: number; moved: boolean } | null>(null);
  const { mutate } = useStore.getState();
  const maxAt = Math.max(0, duration - 0.001);

  const start = (e: React.PointerEvent<HTMLElement>, at: number) => {
    if (!enabled || e.button !== 0) return;
    e.preventDefault();
    // 스크럽·다른 마커로 번지지 않게 여기서 끊는다
    e.stopPropagation();
    const el = e.currentTarget;
    const box = lane.current?.getBoundingClientRect();
    if (!box) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 이미 해제된 포인터 */
    }
    dragRef.current = { from: at, at, moved: false };
    setDrag({ from: at, at });
    engine.seek(at);
    const toTime = (clientX: number) => {
      const raw = ((clientX - box.left) / Math.max(1, box.width)) * duration;
      return Math.max(0, Math.min(maxAt, Math.round(raw * 1000) / 1000));
    };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const next = toTime(ev.clientX);
      d.moved = d.moved || Math.abs(next - d.from) > 0.0005;
      d.at = next;
      setDrag({ from: d.from, at: next });
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d || !d.moved || Math.abs(d.at - d.from) <= 0.0005) return;
      mutate((doc) => moveMarker(doc, d.from, d.at, maxAt), { fresh: true });
      engine.seek(d.at);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  return (
    <div
      ref={lane}
      data-marker-track
      role="group"
      aria-label={t('마커 트랙')}
      title={t('마커를 끌어서 위치 이동')}
      className="relative h-[20px] shrink-0 overflow-hidden rounded-md border border-line bg-s2"
    >
      <i className="pointer-events-none absolute inset-x-0 top-1/2 block h-px -translate-y-1/2 bg-white/[0.05]" />
      {enabled &&
        markers.map((m) => {
          if (m.at >= duration) return null;
          const moving = drag?.from === m.at;
          const at = moving ? drag!.at : m.at;
          return (
            <div key={m.at} className="absolute inset-y-0 z-[1]" style={{ left: `${(100 * at) / duration}%` }}>
              <div
                data-marker-at={m.at}
                role="button"
                tabIndex={-1}
                aria-label={`${t('마커 이동')} ${m.name} ${moving ? at.toFixed(3) : m.at}s`}
                className="absolute inset-y-0 left-0 w-2 -translate-x-1/2 cursor-ew-resize touch-none"
                onPointerDown={(e) => start(e, m.at)}
              >
                <i className={cx('pointer-events-none absolute inset-y-0 left-1/2 block w-px -translate-x-1/2', moving ? 'bg-accent' : 'bg-accent/55')} />
                <i className="pointer-events-none absolute left-1/2 top-[2px] block h-[6px] w-[6px] -translate-x-1/2 rounded-[1px] bg-accent" />
              </div>
              <span
                className={cx(
                  'absolute left-[5px] top-[1px] max-w-24 cursor-ew-resize truncate rounded px-1 font-mono text-[9.5px] leading-[15px]',
                  moving ? 'bg-accent text-accent-ink' : 'bg-app/90 text-accent',
                )}
                onPointerDown={(e) => start(e, m.at)}
              >
                {moving ? `${at.toFixed(3)}s` : m.name}
              </span>
            </div>
          );
        })}
    </div>
  );
}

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
  const still = useStore((s) => (s.source?.kind === 'image' ? s.stillSeconds : s.source?.kind === 'procedural' ? s.source.duration : null));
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
      const dur = still ?? (engine.video?.duration || audio?.duration || loopSec);
      if (peaks) {
        ctx.fillStyle = 'rgba(244,244,245,0.5)';
        const n = peaks.length;
        for (let x = 0; x < w; x += 2) {
          const v = peaks[Math.min(n - 1, Math.floor(((((x / w) * dur) / (audio?.duration || dur)) % 1) * n))];
          const bh = Math.max(1, v * (h - 8));
          ctx.fillRect(x, (h - bh) / 2, 1, bh);
        }
      } else {
        const total = (dur / loopSec) * steps;
        const stride = Math.max(1, Math.ceil(total / 512));
        for (let i = 0; i <= total; i += stride) {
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
  }, [open, audio, steps, loopSec, sourceId, still]);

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
      className="relative min-h-12 flex-1 cursor-ew-resize touch-none overflow-hidden rounded-lg border border-line bg-s2"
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
      className="h-[104px] w-full shrink-0 cursor-ns-resize touch-none"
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

/** 좌·우 열을 넓혀도 이만큼은 가운데(파형)에 남긴다 */
const CENTER_MIN = 260;

export function Timeline() {
  const open = useStore((s) => s.timelineOpen);
  const playing = useStore((s) => s.playing);
  const audio = useStore((s) => s.audio);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const [layout, setLayout] = useState(readTimelineLayout);
  const [resizing, setResizing] = useState(false);
  const section = useRef<HTMLElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const leftCol = useRef<HTMLDivElement>(null);
  const rightCol = useRef<HTMLDivElement>(null);
  const leftHandle = useRef<HTMLDivElement>(null);
  const rightHandle = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const commit = (patch: Partial<typeof layout>) => {
    const next = { ...layoutRef.current, ...patch };
    layoutRef.current = next;
    setLayout(next);
    saveTimelineLayout(patch);
  };

  /** 드래그 시작 공통 — 포인터 잡기, 포커스 유지, 스크럽·캔버스로 번지지 않게 */
  const beginDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 이미 해제된 포인터 */
    }
    el.focus({ preventScroll: true });
    setResizing(true);
    return el;
  };

  const dragHeight = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = beginDrag(e);
    if (!el) return;
    const startY = e.clientY;
    const base = layoutRef.current.height;
    let v = base;
    const place = () => {
      if (section.current) section.current.style.height = `${panelHeight(v)}px`;
      if (row.current) row.current.style.height = `${v}px`;
    };
    const move = (ev: PointerEvent) => {
      v = clampHeight(base + (startY - ev.clientY));
      place();
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setResizing(false);
      commit({ height: v });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  /** 열을 넓힐 수 있는 한계 — 가운데(파형) 열이 찌그러지지 않는 선 */
  const roomFor = (side: 'left' | 'right'): number => {
    const host = row.current;
    const lo = side === 'left' ? TL_LEFT_MIN : TL_RIGHT_MIN;
    const hi = side === 'left' ? TL_LEFT_MAX : TL_RIGHT_MAX;
    if (!host) return hi;
    const room = host.getBoundingClientRect().width - layoutRef.current[side === 'left' ? 'right' : 'left'] - CENTER_MIN;
    return Math.max(lo, Math.min(hi, room));
  };

  const dragColumn = (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
    const el = beginDrag(e);
    if (!el) return;
    const host = row.current;
    if (!host) {
      setResizing(false);
      return;
    }
    const box = host.getBoundingClientRect();
    const base = layoutRef.current[side];
    const room = roomFor(side);
    let v = base;
    const place = (px: number) => {
      if (side === 'left') {
        if (leftCol.current) leftCol.current.style.width = `${px}px`;
        if (leftHandle.current) leftHandle.current.style.left = `${px - 6}px`;
      } else {
        if (rightCol.current) rightCol.current.style.width = `${px}px`;
        if (rightHandle.current) rightHandle.current.style.right = `${px - 6}px`;
      }
    };
    const move = (ev: PointerEvent) => {
      const raw = side === 'left' ? clampLeft(ev.clientX - box.left) : clampRight(box.right - ev.clientX);
      v = Math.min(raw, room);
      place(v);
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setResizing(false);
      if (side === 'left') commit({ left: v });
      else commit({ right: v });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  const keyResize = (side: 'height' | 'left' | 'right', e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 8;
    const dir = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    const home = e.key === 'Home';
    if (!home && !dir) return;
    const cur = layoutRef.current;
    // 위/아래 핸들은 위로 끌수록 커진다 — 방향키도 같은 방향으로
    const delta = side === 'height' ? -dir * step : dir * step;
    if (side === 'height') commit({ height: home ? TL_HEIGHT_DEFAULT : clampHeight(cur.height + delta) });
    else if (side === 'left') commit({ left: home ? TL_LEFT_DEFAULT : Math.min(clampLeft(cur.left + delta), roomFor('left')) });
    else commit({ right: home ? TL_RIGHT_DEFAULT : Math.min(clampRight(cur.right + delta), roomFor('right')) });
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <section
      ref={section}
      aria-label="Audio / Motion"
      aria-hidden={!open}
      inert={!open}
      className={cx(
        '@container relative flex max-h-[max(150px,calc(100%-180px))] shrink-0 flex-col overflow-hidden border-line bg-s1',
        resizing ? 'transition-none' : 'transition-[height] duration-[240ms] ease-[var(--ease-out-expo)]',
      )}
      style={{ height: open ? panelHeight(layout.height) : 0, borderTopWidth: open ? 1 : 0 }}
    >
      {open && (
        <div
          data-timeline-resize="height"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('오디오 패널 높이')}
          aria-valuemin={TL_HEIGHT_MIN}
          aria-valuemax={TL_HEIGHT_MAX}
          aria-valuenow={Math.round(layout.height)}
          title={t('드래그로 높이 조절 · 더블클릭 기본값')}
          tabIndex={0}
          onPointerDown={dragHeight}
          onKeyDown={(e) => keyResize('height', e)}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            commit({ height: TL_HEIGHT_DEFAULT });
          }}
          className="group absolute inset-x-0 top-0 z-20 h-[6px] cursor-row-resize touch-none"
        >
          <i
            className={cx(
              'pointer-events-none absolute inset-x-0 top-1/2 block h-px -translate-y-1/2 transition-colors duration-150',
              resizing ? 'bg-accent/70' : 'bg-line group-hover:bg-accent/50',
            )}
          />
        </div>
      )}
      {open && (
        <div className="grid h-7 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-line px-3">
          <span className="kx-label truncate @max-[360px]:invisible">Audio / Motion</span>
          <FrameReadout />
          <span className="flex justify-end">
            <IconBtn title={t('패널 닫기')} onClick={() => ui({ timelineOpen: false })} className="h-6 w-6">
              <ChevronDown size={13} />
            </IconBtn>
          </span>
        </div>
      )}
      {open && <Markers />}
      <div ref={row} data-timeline-body className="@container relative flex min-h-0 overflow-x-auto overflow-y-hidden @max-[640px]:flex-col @max-[640px]:overflow-y-auto" style={{ height: layout.height }}>
        {/* 트랜스포트 + 리듬 */}
        <div
          ref={leftCol}
          data-timeline-col="left"
          style={{ width: layout.left }}
          className="kx-scroll flex shrink-0 flex-col gap-3 overflow-y-auto border-r border-line p-4 @max-[640px]:order-2 @max-[640px]:w-full!"
        >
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

        {/* 마커 트랙 + 타임라인 + EQ */}
        <div className="flex min-w-[240px] flex-1 @max-[700px]:min-w-[186px] @max-[640px]:flex-none flex-col gap-2.5 overflow-y-auto p-4">
          <div className="flex h-5 shrink-0 items-center justify-between">
            <span className="@max-[860px]:hidden">
              <SourceBadge />
            </span>
            <div className="flex min-w-0 items-center gap-2">
              {audio ? (
                <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-fg2">
                  <Music size={12} />
                  <span className="max-w-[220px] truncate">{audio.name}</span>
                  <button
                    type="button"
                    aria-label={t('오디오 제거')}
                    className="text-fg3 hover:text-fg"
                    onClick={() => engine.clearAudio()}
                  >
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
          <MarkerTrack />
          <Track open={open} />
          <Eq open={open} />
        </div>

        {/* 매핑 */}
        <div
          ref={rightCol}
          data-timeline-col="right"
          style={{ width: layout.right }}
          className="kx-scroll shrink-0 overflow-y-auto border-l border-line px-4 py-3 @max-[640px]:order-3 @max-[640px]:w-full!"
        >
          <div className="mb-2 flex items-center justify-between pr-2">
            <span className="kx-label">Reactive Mapping</span>
          </div>
          <MappingRows />
        </div>

        {/* 좌우 경계선: 얇은 히트 영역. hover·drag 에만 은은하게 밝아지고 커서는 col-resize */}
        <div
          ref={leftHandle}
          data-timeline-resize="left"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('재생 영역 폭')}
          aria-valuemin={TL_LEFT_MIN}
          aria-valuemax={TL_LEFT_MAX}
          aria-valuenow={Math.round(layout.left)}
          title={t('드래그로 좌측 폭 조절 · 더블클릭 기본값')}
          tabIndex={0}
          style={{ left: layout.left - 6 }}
          onPointerDown={(e) => dragColumn('left', e)}
          onKeyDown={(e) => keyResize('left', e)}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            commit({ left: TL_LEFT_DEFAULT });
          }}
          className="group absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none @max-[700px]:hidden"
        >
          <i
            className={cx(
              'pointer-events-none absolute inset-y-0 left-1/2 block w-px -translate-x-1/2 transition-colors duration-150',
              resizing ? 'bg-accent/60' : 'bg-transparent group-hover:bg-accent/50',
            )}
          />
        </div>
        <div
          ref={rightHandle}
          data-timeline-resize="right"
          role="separator"
          aria-orientation="vertical"
          aria-label={t('리액티브 매핑 영역 폭')}
          aria-valuemin={TL_RIGHT_MIN}
          aria-valuemax={TL_RIGHT_MAX}
          aria-valuenow={Math.round(layout.right)}
          title={t('드래그로 우측 폭 조절 · 더블클릭 기본값')}
          tabIndex={0}
          style={{ right: layout.right - 6 }}
          onPointerDown={(e) => dragColumn('right', e)}
          onKeyDown={(e) => keyResize('right', e)}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            commit({ right: TL_RIGHT_DEFAULT });
          }}
          className="group absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none @max-[700px]:hidden"
        >
          <i
            className={cx(
              'pointer-events-none absolute inset-y-0 left-1/2 block w-px -translate-x-1/2 transition-colors duration-150',
              resizing ? 'bg-accent/60' : 'bg-transparent group-hover:bg-accent/50',
            )}
          />
        </div>
      </div>
    </section>
  );
}
