// FRACT 인트로 / 랜딩 — 툴이 무엇인지 60fps WebGL2로 "보여 주는" 짧은 인터랙티브 화면.
// 쿼드트리 키네틱 픽셀 + 합성 오디오 펄스 + 트래킹 HUD + Flow 노드 힌트, 그리고 ENTER.
import { ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../../state/store';
import { setEnterHandler } from './enter';
import { IntroGL } from './introGl';
import { createSim, pickZone, stepSim } from './introSim';
import { NodeHint } from './NodeHint';
import { rasterizeWordmark, type WordmarkMask } from './wordmark';
import './intro.css';

const PILLARS = [
  { n: '01', title: '키네틱 픽셀', sub: 'Real-time 60fps · WebGL2', desc: '쿼드트리 분할과 그리드 스트레치를 매 프레임 다시 계산합니다.' },
  { n: '02', title: '오디오 리액티브', sub: 'Bass · Treble · FFT', desc: '저음과 고음이 픽셀과 파라미터를 직접 흔듭니다.' },
  { n: '03', title: '모션 트래킹', sub: 'TrackingHUD', desc: '움직임을 따라붙는 브래킷과 라벨로 HUD를 입힙니다.' },
  { n: '04', title: 'Flow 2.0 노드 합성', sub: 'Branch · Mod wire · Live preview', desc: '분기와 모듈레이션 와이어로 이펙트를 자유롭게 엮습니다.' },
];

/** 퇴장 연출 길이(ms) */
const EXIT_MS = 520;
const EXIT_MS_CALM = 160;

type GlMode = 'pending' | 'on' | 'off';

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

function useReducedMotion() {
  const [calm, setCalm] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setCalm(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return calm;
}

function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 5h7v7H5zM5 14h7v13H5zM14 5h13v5H14zM14 12h5v15h-5zM21 12h6v6h-6zM21 20h6v7h-6z" fill="#d7ff3e" />
    </svg>
  );
}

export function Intro() {
  const enterStudio = useStore((s) => s.enterStudio);
  const calm = useReducedMotion();
  const [mode, setMode] = useState<GlMode>('pending');
  const [leaving, setLeaving] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wordRef = useRef<HTMLHeadingElement>(null);
  const safeRef = useRef<HTMLElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLElement>(null);
  const graphRef = useRef<HTMLDivElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const meterRef = useRef<SVGRectElement>(null);
  const trkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const calmRef = useRef(calm);
  calmRef.current = calm;
  const leaveAt = useRef(0);

  // ENTER. — 퇴장 연출 후 스튜디오로 (중복 호출 무시)
  const enter = useCallback(() => {
    if (leaveAt.current) return;
    leaveAt.current = performance.now();
    setLeaving(true);
    window.setTimeout(enterStudio, calmRef.current ? EXIT_MS_CALM : EXIT_MS);
  }, [enterStudio]);

  useEffect(() => setEnterHandler(enter), [enter]);

  // 렌더 루프 — 자체 WebGL2 컨텍스트, 언마운트 시 rAF 중단 + 컨텍스트 반납
  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    let r = IntroGL.create(canvas);
    if (!r) {
      setMode('off');
      return;
    }
    setMode('on');

    const sim = createSim();
    let ptr: { x: number; y: number } | null = null;
    let ptrOn = 0;
    let mask: WordmarkMask | null = null;
    let safe: DOMRect | null = null;
    let headBottom = 60;
    let footTop = root.clientHeight;
    let graph: DOMRect | null = null;
    let raf = 0;
    let alive = true;
    let lost = false;
    let rasterSeq = 0;
    const born = performance.now();
    let last = born;
    let frames = 0;
    let fpsT = born;
    let n = 0;
    let slow = 0;

    // 레이아웃 의존 값(마스크·가독성 영역) 갱신
    const measure = () => {
      safe = safeRef.current?.getBoundingClientRect() ?? null;
      graph = graphRef.current?.getBoundingClientRect() ?? null;
      headBottom = headRef.current?.getBoundingClientRect().bottom ?? 60;
      footTop = Math.min(root.clientHeight, footRef.current?.getBoundingClientRect().top ?? root.clientHeight);
      const w = wordRef.current;
      if (mask && w) {
        const b = w.getBoundingClientRect();
        mask.left = b.left - mask.pad;
        mask.top = b.top - mask.pad;
      }
    };
    const raster = async () => {
      const w = wordRef.current;
      const gl = r;
      if (!w || !gl) return;
      const seq = ++rasterSeq;
      const m = await rasterizeWordmark(w, gl.k);
      if (!alive || seq !== rasterSeq) return;
      mask = m;
      gl.setWordmark(m);
      // 마스크를 못 만들면 DOM 텍스트를 보이게 되돌린다
      w.style.color = m ? 'transparent' : '';
    };
    const resize = () => {
      if (!r) return;
      r.resize(root.clientWidth, root.clientHeight);
      measure();
      void raster();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(root);
    if (safeRef.current) ro.observe(safeRef.current);
    root.addEventListener('scroll', measure, { passive: true });

    const move = (e: PointerEvent) => {
      ptr = { x: e.clientX, y: e.clientY };
    };
    const leave = () => {
      ptr = null;
    };
    // 터치는 손을 떼면 커서가 사라진 것으로 본다
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') ptr = null;
    };
    const down = (e: PointerEvent) => {
      ptr = { x: e.clientX, y: e.clientY };
      sim.hit = 1;
      sim.hitX = e.clientX;
      sim.hitY = e.clientY;
    };
    root.addEventListener('pointermove', move, { passive: true });
    root.addEventListener('pointerdown', down, { passive: true });
    root.addEventListener('pointerleave', leave);
    root.addEventListener('pointerup', up, { passive: true });
    root.addEventListener('pointercancel', leave);

    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
    };
    const onRestored = () => {
      if (!r || !r.init()) {
        setMode('off');
        return;
      }
      lost = false;
      resize();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const isCalm = calmRef.current;
      const vp = { w: root.clientWidth, h: root.clientHeight };
      stepSim(sim, dt, vp, pickZone(vp, safe, headBottom, footTop, graph), ptr, isCalm);
      ptrOn += ((ptr ? 1 : 0) - ptrOn) * (1 - Math.exp(-dt * 6));
      const fadeIn = Math.min(1, (now - born) / (isCalm ? 300 : 1100));
      const exit = leaveAt.current ? Math.min(1, (now - leaveAt.current) / (isCalm ? EXIT_MS_CALM : EXIT_MS)) : 0;
      // 등장 애니메이션 중에는 매 프레임, 이후엔 가끔 레이아웃을 다시 잰다
      if (now - born < 1600 || n % 30 === 0) measure();
      if (r && !lost) r.render({ sim, ptr, ptrOn, fadeIn, exit, calm: isCalm, safe });

      // DOM HUD: 트래킹 브래킷 (위치는 매 프레임, 텍스트는 가끔)
      n++;
      sim.blobs.forEach((b, i) => {
        const el = trkRefs.current[i];
        if (!el) return;
        const s = b.r * 2.1;
        el.style.transform = `translate3d(${(b.x - s / 2).toFixed(1)}px, ${(b.y - s / 2).toFixed(1)}px, 0)`;
        el.style.width = el.style.height = `${s.toFixed(1)}px`;
        if (n % 8 === 0) {
          const meta = el.querySelector('em');
          const lbl = el.querySelector('span');
          if (lbl) lbl.textContent = `${i === 0 && ptr ? 'TRK·01 CURSOR' : `TRK·0${i + 1}`}  ${Math.round(b.conf * 100)}%`;
          if (meta) meta.textContent = `X ${(b.x / Math.max(1, vp.w)).toFixed(2)}  Y ${(b.y / Math.max(1, vp.h)).toFixed(2)}`;
        }
      });
      const meter = meterRef.current;
      if (meter) meter.style.transform = `scaleX(${(0.18 + sim.bass * 0.82).toFixed(3)})`;

      frames++;
      if (now - fpsT >= 500) {
        const fps = (frames * 1000) / (now - fpsT);
        frames = 0;
        fpsT = now;
        if (fpsRef.current) fpsRef.current.textContent = `${Math.round(fps)} FPS`;
        // 적응형 해상도: 1초 이상 45fps 미만이면 렌더 배율을 단계적으로 낮춘다
        slow = fps < 45 && now - born > 1500 ? slow + 1 : 0;
        if (slow >= 2 && r && r.quality > 0.5) {
          slow = 0;
          r.quality = Math.max(0.5, r.quality * 0.8);
          resize();
        }
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      root.removeEventListener('scroll', measure);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointerleave', leave);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', leave);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      r?.dispose();
      r = null;
    };
  }, []);

  return (
    <div
      ref={rootRef}
      data-leaving={leaving}
      className="kx-intro fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden break-keep bg-app text-fg"
      role="dialog"
      aria-modal="true"
      aria-label="FRACT 소개"
    >
      <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 h-full w-full" />
      {mode === 'off' && <div aria-hidden="true" className="kx-intro-fallback fixed inset-0" />}
      {mode === 'on' && (
        <div aria-hidden="true" className="kx-intro-hud pointer-events-none fixed inset-0 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              ref={(el) => {
                trkRefs.current[i] = el;
              }}
              className="kx-intro-trk"
              style={{ transform: 'translate3d(-999px,-999px,0)' }}
            >
              <i />
              <i />
              <i />
              <i />
              <b />
              <span>TRK·0{i + 1}</span>
              <em />
            </div>
          ))}
        </div>
      )}

      <div className="kx-intro-ui relative flex min-h-full flex-col px-6 pb-7 pt-5 sm:px-10 lg:px-16 xl:px-20">
        <header ref={headRef} className="kx-intro-in flex h-9 items-center justify-between" style={delay(0)}>
          <div className="flex items-center gap-2.5">
            <Mark />
            <span className="text-[13.5px] font-semibold tracking-tight">FRACT</span>
            <span className="rounded-[5px] border border-line2 px-1.5 py-px font-mono text-[9.5px] tracking-[0.08em] text-fg2">2.0</span>
          </div>
          <div className="flex items-center gap-4 font-mono text-[10.5px] tracking-[0.06em] text-fg3">
            <span className="hidden sm:inline">WEBGL2 · SYNTH AUDIO · NO MIC</span>
            <span className="flex items-center gap-2 text-fg2">
              <i className="kx-intro-live block h-1.5 w-1.5 rounded-full bg-accent" />
              <span ref={fpsRef} className="tabular-nums">
                {mode === 'off' ? 'STATIC' : '— FPS'}
              </span>
            </span>
          </div>
        </header>

        <div className="flex flex-1 items-end pb-9 pt-10 sm:items-center sm:py-12">
          <div className="flex w-full items-center justify-between gap-12">
            <section ref={safeRef} className="kx-intro-copy min-w-0 max-w-[900px] flex-1">
              <p className="kx-intro-in kx-label mb-5 flex items-center gap-2.5 !text-fg2" style={delay(80)}>
                <i className="block h-1 w-1 bg-accent" />
                Real-time kinetic pixel studio
              </p>
              <h1 ref={wordRef} className="kx-intro-wordmark kx-intro-in select-none" style={{ ...delay(120), color: mode === 'on' ? 'transparent' : undefined }}>
                FRACT
              </h1>
              <p className="kx-intro-in mt-6 text-[clamp(19px,2.1vw,27px)] font-semibold leading-[1.3] tracking-[-0.02em] text-fg sm:mt-8" style={delay(220)}>
                소리와 움직임에 반응하는 픽셀을,
                <br className="sm:hidden" /> 실시간으로 조각합니다.
              </p>
              <p className="kx-intro-in mt-3 max-w-[540px] text-[13.5px] leading-[1.6] text-fg2 sm:text-[14.5px]" style={delay(280)}>
                A 60fps WebGL2 studio for kinetic pixels — audio-reactive, motion-tracked and node-composited, live in your browser.
              </p>
              <div className="kx-intro-in mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 sm:mt-10" style={delay(360)}>
                <button
                  type="button"
                  autoFocus
                  onClick={enter}
                  className="kx-intro-enter group inline-flex h-14 items-center gap-3 rounded-full bg-accent pl-7 pr-5 text-[16px] font-bold tracking-[0.02em] text-accent-ink"
                  aria-label="ENTER. — 스튜디오로 들어가기"
                >
                  ENTER.
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-ink/90 text-accent transition-transform duration-300 group-hover:translate-x-0.5">
                    <ArrowRight size={16} strokeWidth={2.2} />
                  </span>
                </button>
                <div className="flex flex-col gap-1.5 text-[12px] leading-[1.4] text-fg3">
                  <span className="hidden items-center gap-2 sm:flex">
                    <kbd className="rounded-[5px] border border-line2 px-1.5 py-px font-mono text-[10px] tracking-[0.04em] text-fg2">↵ Enter</kbd>
                    키로 바로 입장
                  </span>
                  <span>움직이고 눌러 보세요 — 픽셀이 반응합니다</span>
                </div>
              </div>
            </section>
            <div ref={graphRef} className="hidden shrink-0 self-end xl:block">
              <NodeHint meterRef={meterRef} className="kx-intro-in kx-glass rounded-2xl px-6 pb-5 pt-5" />
            </div>
          </div>
        </div>

        <footer ref={footRef} className="kx-intro-in grid grid-cols-2 gap-x-5 gap-y-5 lg:grid-cols-4 lg:gap-x-8" style={delay(460)}>
          {PILLARS.map((p) => (
            <div key={p.n} className="border-t border-line2 pt-3.5">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-[10px] tracking-[0.1em] text-accent">{p.n}</span>
                <h2 className="text-[13.5px] font-semibold tracking-[-0.01em] text-fg sm:text-[14px]">{p.title}</h2>
              </div>
              <p className="mt-1.5 font-mono text-[9.5px] uppercase leading-[1.5] tracking-[0.1em] text-fg3">{p.sub}</p>
              <p className="mt-2 hidden max-w-[300px] text-[12.5px] leading-[1.55] text-fg2 sm:block">{p.desc}</p>
            </div>
          ))}
        </footer>
      </div>
    </div>
  );
}
