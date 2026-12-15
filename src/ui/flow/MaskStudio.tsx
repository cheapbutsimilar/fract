// Flow 안에서 바로 마스크를 그리는 전용 편집 모달.
//
// 왜 모달인가: Flow 카드의 작은 프리뷰에서는 패스를 정밀하게 그릴 수 없고, Studio 로 나가면
// 그래프 맥락(어느 노드인지)이 끊긴다. 그래서 노드 카드에서 한 번 누르면 그 노드가 선택된 채
// 노드 결과의 라이브 프리뷰(고해상도 허브) 위에 Shape / Brush / Pen 패스를 바로 그릴 수 있는
// 플로팅 편집기를 띄운다. 그리는 즉시 스토어에 반영되므로 메인 캔버스와 미니 프리뷰도 함께 갱신된다.
import { Brush as BrushIcon, Eraser, PenLine, Shapes, Square, Circle, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { attachFocusPreview } from '../../engine/preview';
import { drawStrokes } from '../../engine/masks';
import { MASK, MASK_LABELS, maskValue, type MaskKey } from '../../fx/params';
import { brushDiameter, currentBrush, dragBrush, stepBrush, setActiveBrushKind, type BrushTarget } from '../brushSize';
import * as G from '../../state/graph';
import { SHADER_DEFS } from '../../state/shaderDefs';
import { useStore, useT } from '../../state/store';
import type { PipeNode } from '../../state/types';
import { Btn, cx, IconBtn, Select, Slider, Toggle } from '../controls';

/** 그리기 도구 — Shape(도형) / Brush(붓) / Pen(림라이트 패스) */
type Tool = 'shape' | 'brush' | 'pen';

const num = (v: number) => Math.max(0, Math.min(1, v));

/** 마스크 편집을 열 노드 id 를 스토어에서 읽어 모달을 띄운다 (Studio·Flow 공용) */
export function MaskStudio() {
  const nodeId = useStore((s) => s.maskEdit);
  if (!nodeId) return null;
  return <MaskEditor key={nodeId} nodeId={nodeId} />;
}

export function openMaskStudio(nodeId: string): void {
  useStore.getState().ui({ maskEdit: nodeId });
}

function MaskEditor({ nodeId }: { nodeId: string }) {
  const node = useStore((s) => G.locate(s.doc, nodeId)?.node ?? null);
  const source = useStore((s) => s.source);
  const close = () => useStore.getState().ui({ maskEdit: null });
  if (!node?.shader) {
    return null;
  }
  const shader = node.shader;
  const mode = shader.p.fxMask ?? MASK.off;
  const shapeKind = shader.p.fxShape ?? 0;
  const isRim = shader.kind === 'rim';

  return (
    <Shell onClose={close}>
      <Body node={node} mode={mode} shapeKind={shapeKind} isRim={isRim} source={source} onClose={close} />
    </Shell>
  );
}

function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      data-flow-ui=""
      aria-label="Mask Editor"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing || (e.key !== '[' && e.key !== ']')) return;
        if ((e.target as HTMLElement).matches('select, textarea, input:not([type=range])')) return;
        e.preventDefault();
        stepBrush(e.key === ']' ? 1 : -1);
      }}
      className="m-auto w-[min(1120px,94vw)] rounded-2xl border border-line bg-s1 p-0 text-fg shadow-[0_40px_120px_-40px_#000] backdrop:bg-black/80 backdrop:backdrop-blur-sm"
    >
      {children}
    </dialog>,
    document.body,
  );
}

function Body({
  node,
  mode,
  shapeKind,
  isRim,
  source,
  onClose,
}: {
  node: PipeNode;
  mode: number;
  shapeKind: number;
  isRim: boolean;
  source: { w: number; h: number; kind: 'image' | 'video' } | null;
  onClose: () => void;
}) {
  const t = useT();
  const canvas = useRef<HTMLCanvasElement>(null);
  /** 고해상도 라이브 프리뷰를 받는 오프스크린 캔버스 (DOM 밖) */
  const feed = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<Tool>(shapeKind === 2 ? 'brush' : 'shape');
  const shape = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const stroke = useRef<number[] | null>(null);
  const [tick, setTick] = useState(0);
  const penCount = useStore((s) => s.doc.pen.strokes.length);
  const penWidth = useStore((s) => s.doc.pen.width);
  /** Alt+우클릭 좌우 드래그 브러시 크기 조절 */
  const resize = useRef<{ start: number; x0: number; target: BrushTarget } | null>(null);
  /** 브러시 원 가이드(캔버스 좌표) */
  const cursor = useRef<{ x: number; y: number; d: number; label: string } | null>(null);

  // 이 모달의 도구가 어떤 브러시를 쓰는지 전역에 알린다(`[` `]` 키가 올바른 값을 고르도록)
  useEffect(() => {
    setActiveBrushKind(tool === 'pen' ? 'pen' : 'mask');
    return () => setActiveBrushKind(null);
  }, [tool]);

  const aspect = source ? source.w / Math.max(1, source.h) : 16 / 9;
  const CW = 960;
  const CH = Math.max(2, Math.round(CW / Math.max(0.25, Math.min(4, aspect))));

  const shader = node.shader!;
  const n = node.id;
  const set = (key: MaskKey | string, v: number) => useStore.getState().setShaderParam(n, key, v);
  const patchShader = (changes: Partial<typeof shader>) =>
    useStore.getState().mutate(
      (d) => G.updateNode(d, n, (x) => (x.shader ? { ...x, shader: { ...x.shader, ...changes } } : x)),
      { fresh: true },
    );

  /** 도구를 고르면 그 도구가 바로 그려지도록 마스크 모드를 맞춘다 */
  const chooseTool = (next: Tool) => {
    setTool(next);
    if (next === 'pen') return;
    if (mode !== MASK.shape) set('fxMask', MASK.shape);
    if (next === 'brush' && shapeKind !== 2) set('fxShape', 2);
    if (next === 'shape' && shapeKind === 2) set('fxShape', 0);
  };

  // 처음 열 때 마스크가 꺼져 있으면 도형 마스크로 켠다 — 패스를 그을 대상이 있어야 한다.
  useEffect(() => {
    if (mode === MASK.off) useStore.getState().setShaderParam(n, 'fxMask', MASK.shape);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  // 라이브 프리뷰 연결 (노드 결과 → 오프스크린 캔버스)
  useEffect(() => {
    const off = document.createElement('canvas');
    off.width = CW;
    off.height = CH;
    feed.current = off;
    return attachFocusPreview(n, off);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, CW, CH]);

  // 화면 캔버스: 라이브 프리뷰 + 가이드를 매 프레임 합성
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;
      last = now;
      const c = canvas.current;
      const f = feed.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      if (f) ctx.drawImage(f, 0, 0, c.width, c.height);
      const s = useStore.getState();
      const cur = G.locate(s.doc, n)?.node?.shader;
      if (!cur) return;
      drawGuides(ctx, c.width, c.height, cur, tool, stroke.current, shape.current, s.doc.pen.strokes);
      const g = cursor.current;
      if (g) {
        ctx.save();
        ctx.strokeStyle = 'rgba(215,255,62,0.95)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(g.x, g.y, Math.max(2, g.d / 2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.font = '600 13px ui-monospace, monospace';
        const label = g.label;
        const w = ctx.measureText(label).width + 12;
        ctx.fillRect(g.x - w / 2, g.y + g.d / 2 + 6, w, 20);
        ctx.fillStyle = '#d7ff3e';
        ctx.fillText(label, g.x - w / 2 + 6, g.y + g.d / 2 + 20);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, tool, tick]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [num((e.clientX - r.left) / r.width), num((e.clientY - r.top) / r.height)];
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Alt + 우클릭 드래그: 이 도구의 브러시 크기 조절
    if (e.button === 2 && e.altKey) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const target: BrushTarget =
        tool === 'pen'
          ? { ...currentBrush(), kind: 'pen', nodeId: undefined, value: useStore.getState().doc.pen.width, min: 1, max: 30, step: 1, label: '펜 두께' }
          : { ...currentBrush(), kind: 'mask', nodeId: n, value: shader.p.fxBrush ?? 0.1, min: 0.01, max: 0.5, step: 0.005, label: '브러시 크기' };
      resize.current = { start: target.value, x0: e.clientX, target };
      placeCursor(e, target.value, target);
      return;
    }
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    chooseTool(tool);
    if (tool === 'shape') {
      shape.current = { x0: x, y0: y, x1: x, y1: y };
      setTick((v) => v + 1);
      return;
    }
    stroke.current = [x, y];
  };

  const placeCursor = (e: React.PointerEvent<HTMLCanvasElement>, size: number, target: BrushTarget) => {
    const r = e.currentTarget.getBoundingClientRect();
    const d = brushDiameter({ ...target, value: size }, CH);
    cursor.current = {
      x: ((e.clientX - r.left) / r.width) * CW,
      y: ((e.clientY - r.top) / r.height) * CH,
      d,
      label: `${target.kind === 'pen' ? '펜' : '브러시'} ${size.toFixed(target.kind === 'mask' ? 2 : 0)}`,
    };
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rz = resize.current;
    if (rz) {
      const v = dragBrush(rz.target, rz.start, e.clientX - rz.x0);
      placeCursor(e, v, rz.target);
      return;
    }
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const [x, y] = point(e);
    if (tool === 'shape') {
      const s = shape.current;
      if (!s) return;
      s.x1 = x;
      s.y1 = y;
      const cx = (s.x0 + s.x1) / 2;
      const cy = (s.y0 + s.y1) / 2;
      // 마스크 셰이더는 uv 기준(위가 y=1)이라 화면 y 를 뒤집어 넣는다
      set('fxX', num(cx));
      set('fxY', num(1 - cy));
      set('fxW', Math.max(0.01, Math.abs(s.x1 - s.x0)));
      set('fxH', Math.max(0.01, Math.abs(s.y1 - s.y0)));
      return;
    }
    const s = stroke.current;
    if (!s) return;
    const lx = s[s.length - 2];
    const ly = s[s.length - 1];
    if (Math.hypot(x - lx, y - ly) > 0.002) s.push(x, y);
    setTick((v) => v + 1);
  };

  const onUp = () => {
    if (resize.current) {
      resize.current = null;
      cursor.current = null;
      return;
    }
    if (shape.current) {
      const s = shape.current;
      shape.current = null;
      const w = Math.abs(s.x1 - s.x0);
      const h = Math.abs(s.y1 - s.y0);
      // 클릭만 한 경우(드래그 없음)에는 기본 크기를 남긴다
      if (w < 0.01 || h < 0.01) {
        set('fxW', 0.6);
        set('fxH', 0.6);
      }
      setTick((v) => v + 1);
      return;
    }
    const s = stroke.current;
    if (!s) return;
    stroke.current = null;
    if (s.length < 4) {
      setTick((v) => v + 1);
      return;
    }
    if (tool === 'pen') useStore.getState().addStroke(s);
    else patchShader({ brush: [...(findShader(n)?.brush ?? []), s] });
    setTick((v) => v + 1);
  };

  const clear = () => {
    if (tool === 'pen') useStore.getState().clearStrokes();
    else patchShader({ brush: [] });
    setTick((v) => v + 1);
  };

  return (
    <div className="flex max-h-[92dvh] flex-col overflow-y-auto">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="min-w-0">
          <div className="kx-label">Mask Editor</div>
          <h2 className="truncate text-[14px] font-medium tracking-tight">
            {t(SHADER_DEFS[shader.kind].label)} · {node.id.slice(0, 10)}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className={cx('rounded-full border px-2 py-0.5 font-mono text-[10px]', mode === MASK.off ? 'border-line text-fg3' : 'border-accent/50 text-accent')}>
            {MASK_LABELS[mode] ?? 'Off'}
          </span>
          <IconBtn title={t('닫기')} onClick={onClose} className="border border-line">
            <X size={15} />
          </IconBtn>
        </div>
      </header>

      <div className="flex flex-col md:min-h-0 md:flex-1 md:flex-row">
        <div className="min-w-0 bg-black md:flex-1 md:overflow-y-auto">
          <div className="flex flex-wrap items-center gap-1 border-b border-line bg-s1 px-3 py-2">
            <ToolBtn active={tool === 'shape'} onClick={() => chooseTool('shape')} title={t('도형으로 마스크 영역 그리기')}>
              <Shapes size={13} /> {t('Shape')}
            </ToolBtn>
            <ToolBtn active={tool === 'brush'} onClick={() => chooseTool('brush')} title={t('붓으로 칠하기')}>
              <BrushIcon size={13} /> {t('Brush')}
            </ToolBtn>
            {isRim && (
              <ToolBtn active={tool === 'pen'} onClick={() => chooseTool('pen')} title={t('림라이트 패스 그리기')}>
                <PenLine size={13} /> {t('Pen')}
              </ToolBtn>
            )}
            <i className="mx-1 block h-4 w-px bg-line2" />
            {tool === 'shape' && (
              <>
                <ToolBtn active={shapeKind !== 1} onClick={() => set('fxShape', 0)} title={t('타원')}>
                  <Circle size={12} /> {t('타원')}
                </ToolBtn>
                <ToolBtn active={shapeKind === 1} onClick={() => set('fxShape', 1)} title={t('사각형')}>
                  <Square size={12} /> {t('사각형')}
                </ToolBtn>
              </>
            )}
            {tool === 'brush' && (
              <span className="flex min-w-[180px] flex-1 items-center gap-2 px-1">
                <Slider label={t('브러시 크기')} value={maskValue(shader.p, 'fxBrush')} min={0.01} max={0.5} def={0.1} onChange={(v) => set('fxBrush', v)} />
              </span>
            )}
            {tool === 'pen' && (
              <span className="flex min-w-[180px] flex-1 items-center gap-2 px-1">
                <Slider
                  label={t('펜 두께')}
                  value={penWidth}
                  min={1}
                  max={30}
                  step={0.5}
                  def={6}
                  onChange={(v) => useStore.getState().mutate((d) => ({ ...d, pen: { ...d.pen, width: v } }))}
                />
              </span>
            )}
            <IconBtn title={tool === 'pen' ? t('패스 모두 지우기') : t('브러시 지우기')} onClick={clear} className="border border-line">
              <Eraser size={13} />
            </IconBtn>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center p-3">
            <canvas
              ref={canvas}
              width={CW}
              height={CH}
              data-mask-canvas=""
              style={{ maxWidth: '100%', maxHeight: '62vh', width: 'auto', height: 'auto' }}
              className="touch-none rounded-lg border border-line/60 cursor-crosshair"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onContextMenu={(e) => {
                if (e.altKey) e.preventDefault();
              }}
            />
            <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 font-mono text-[10px] tracking-wide text-white/70">
              {tool === 'shape' ? t('드래그해서 마스크 영역을 그리세요') : tool === 'brush' ? t('칠하면 그 영역에만 이펙트가 보입니다') : t('캔버스를 드래그하면 림라이트가 따라갑니다')}
            </div>
          </div>
        </div>

        <aside className="w-full shrink-0 overflow-y-auto border-t border-line bg-s1 px-4 py-3.5 md:w-[268px] md:border-l md:border-t-0">
          <div className="mb-3 flex flex-col gap-2.5">
            <Select
              label="Mask Mode"
              value={mode}
              options={MASK_LABELS.map((label, value) => ({ label, value }))
                .filter((o) => source?.kind === 'image' || o.value !== MASK.subject || mode === MASK.subject)}
              onChange={(v) => set('fxMask', v)}
            />
            <Slider label={t('패더')} value={maskValue(shader.p, 'fxFeather')} min={0} max={1} def={0.1} onChange={(v) => set('fxFeather', v)} />
            <Toggle label={t('마스크 반전')} value={maskValue(shader.p, 'fxInvert') > 0.5} onChange={(v) => set('fxInvert', v ? 1 : 0)} />
            <p className="text-[11px] leading-relaxed text-fg3">
              {t('그린 패스는 이 노드에만 적용됩니다. 완료를 누르면 Flow 로 돌아갑니다.')}
            </p>
            <div className="flex items-center justify-between font-mono text-[10.5px] text-fg3">
              <span>{t('브러시 패스 {n}개').replace('{n}', String(shader.brush?.length ?? 0))}</span>
              <span>{t('펜 패스 {n}개').replace('{n}', String(penCount))}</span>
            </div>
          </div>
          <Btn variant="accent" className="h-9 w-full text-[13px]" onClick={onClose}>
            {t('완료')}
          </Btn>
        </aside>
      </div>

    </div>
  );
}

function findShader(id: string) {
  return G.locate(useStore.getState().doc, id)?.node?.shader ?? null;
}

function ToolBtn({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11.5px] transition-colors',
        active ? 'border-accent/60 bg-accent/12 text-fg' : 'border-line text-fg3 hover:border-line2 hover:text-fg2',
      )}
    >
      {children}
    </button>
  );
}

/** 캔버스 위에 마스크 가이드를 그린다 — 결과는 이미 라이브 프리뷰에 반영되어 있고, 여기선 경계만 보여 준다 */
function drawGuides(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  shader: NonNullable<PipeNode['shader']>,
  tool: Tool,
  live: number[] | null,
  box: { x0: number; y0: number; x1: number; y1: number } | null,
  penStrokes: number[][],
): void {
  const mode = shader.p.fxMask ?? 0;
  const lime = 'rgba(215,255,62,0.95)';
  const soft = 'rgba(215,255,62,0.35)';
  ctx.save();
  if (mode === MASK.shape && (shader.p.fxShape ?? 0) < 2) {
    const shape = shader.p.fxShape ?? 0;
    const cx = maskValue(shader.p, 'fxX');
    const cy = 1 - maskValue(shader.p, 'fxY');
    const w = maskValue(shader.p, 'fxW');
    const h = maskValue(shader.p, 'fxH');
    const x = (cx - w / 2) * W;
    const y = (cy - h / 2) * H;
    const rw = w * W;
    const rh = h * H;
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (shape < 0.5) ctx.ellipse(x + rw / 2, y + rh / 2, Math.max(1, rw / 2), Math.max(1, rh / 2), 0, 0, Math.PI * 2);
    else ctx.rect(x, y, rw, rh);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fill('evenodd');
    ctx.beginPath();
    if (shape < 0.5) ctx.ellipse(x + rw / 2, y + rh / 2, Math.max(1, rw / 2), Math.max(1, rh / 2), 0, 0, Math.PI * 2);
    else ctx.rect(x, y, rw, rh);
    ctx.setLineDash([7, 6]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = lime;
    ctx.stroke();
  }
  if (mode === MASK.shape && (shader.p.fxShape ?? 0) === 2) {
    ctx.strokeStyle = soft;
    drawStrokes(ctx, shader.brush ?? [], maskValue(shader.p, 'fxBrush'));
    if (live) {
      ctx.strokeStyle = lime;
      drawStrokes(ctx, [live], maskValue(shader.p, 'fxBrush'));
    }
  }
  if (tool === 'pen') {
    ctx.strokeStyle = 'rgba(90,209,255,0.55)';
    const width = useStore.getState().doc.pen.width * 0.5 / 1080;
    drawStrokes(ctx, penStrokes, width);
    if (live) {
      ctx.strokeStyle = 'rgba(90,209,255,0.95)';
      drawStrokes(ctx, [live], width);
    }
  }
  if (box) {
    ctx.strokeStyle = lime;
    ctx.setLineDash([7, 6]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.rect(Math.min(box.x0, box.x1) * W, Math.min(box.y0, box.y1) * H, Math.abs(box.x1 - box.x0) * W, Math.abs(box.y1 - box.y0) * H);
    ctx.stroke();
  }
  ctx.restore();
}
