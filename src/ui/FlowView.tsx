// Flow 노드 뷰: Source → [레이어 노드들] → Output. 노드를 드래그하거나 화살표로 순서를 바꾼다.
// 팬/줌은 ref + transform 으로만 처리한다(리렌더 없음).
import { AudioLines, ChevronDown, ChevronLeft, ChevronRight, GripVertical, X } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { engine } from '../engine/engine';
import { SHADER_DEFS } from '../state/shaderDefs';
import { useStore } from '../state/store';
import type { PipeNode } from '../state/types';
import { MEDIA_ACCEPT, pickFiles } from './actions';
import { Btn, cx, IconBtn, Switch } from './controls';
import { HudPanel, NODE_LABEL, ShaderPanel, StretchPanel, TypoPanel } from './panels';
import { CanvasHost } from './Stage';

const KIND_TAG: Record<PipeNode['type'], string> = { stretch: 'GRID', typo: 'TYPE', hud: 'TRACK', shader: 'SHADER' };

function Wire({ dim }: { dim?: boolean }) {
  return (
    <svg width="56" height="44" viewBox="0 0 56 44" className="mt-[2px] shrink-0" aria-hidden="true">
      <path d="M0 22 C 22 22, 34 22, 56 22" fill="none" stroke={dim ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.5)'} strokeWidth="1.25" />
      <rect x="-3" y="19" width="6" height="6" fill="#09090b" stroke="rgba(255,255,255,0.5)" />
      <rect x="53" y="19" width="6" height="6" fill="#09090b" stroke="rgba(255,255,255,0.5)" />
    </svg>
  );
}

function Card({
  tag,
  title,
  children,
  header,
  dim,
  width = 292,
}: {
  tag: string;
  title: string;
  children?: ReactNode;
  header?: ReactNode;
  dim?: boolean;
  width?: number;
}) {
  return (
    <div
      className={cx('shrink-0 overflow-hidden rounded-xl border bg-s1 transition-opacity', dim ? 'border-line opacity-60' : 'border-line2')}
      style={{ width }}
    >
      <div className="flex h-11 items-center gap-2 border-b border-line px-3">
        <span className="kx-label !text-fg2">{tag}</span>
        <span className="flex-1 truncate text-[12.5px] text-fg">{title}</span>
        {header}
      </div>
      {children}
    </div>
  );
}

function ModChip({ node }: { node: PipeNode }) {
  const r = useStore((s) => s.doc.reactive);
  const map = node.type === 'stretch' ? r.stretch : node.type === 'hud' ? r.hud : node.type === 'shader' ? r.glow : null;
  const target = node.type === 'stretch' ? 'STRENGTH' : node.type === 'hud' ? 'PULSE' : 'GLOW';
  if (!map || map.amount < 0.01 || !node.enabled) return <div className="h-[58px]" />;
  return (
    <div className="flex h-[58px] flex-col items-center">
      <i className="block h-6 w-px border-l border-dashed border-accent/60" />
      <span className="flex h-7 items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-2.5 font-mono text-[10px] text-accent">
        <AudioLines size={11} />
        {map.src.toUpperCase()} → {target} {Math.round(map.amount * 100)}%
      </span>
    </div>
  );
}

function LayerNode({ node, index, count }: { node: PipeNode; index: number; count: number }) {
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const a = useStore.getState();
  const title = node.type === 'shader' && node.shader ? SHADER_DEFS[node.shader.kind].label : NODE_LABEL[node.type];
  return (
    <div
      className="flex flex-col items-center"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-knetic-node')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const id = e.dataTransfer.getData('application/x-knetic-node');
        if (id && id !== node.id) a.moveNode(id, index);
      }}
    >
      <div className={cx('rounded-xl transition-shadow', over && 'shadow-[0_0_0_2px_#d7ff3e]')}>
        <Card
          tag={KIND_TAG[node.type]}
          title={title}
          dim={!node.enabled}
          header={
            <>
              <IconBtn title="앞으로 이동" disabled={index === 0} onClick={() => a.moveNode(node.id, index - 1)} className="h-6 w-6">
                <ChevronLeft size={13} />
              </IconBtn>
              <IconBtn title="뒤로 이동" disabled={index === count - 1} onClick={() => a.moveNode(node.id, index + 1)} className="h-6 w-6">
                <ChevronRight size={13} />
              </IconBtn>
              <Switch value={node.enabled} label={`${title} 켜기`} onChange={(v) => a.setNode(node.id, { enabled: v })} />
              {node.type === 'shader' && (
                <IconBtn title="노드 삭제" onClick={() => a.removeNode(node.id)} className="h-6 w-6">
                  <X size={13} />
                </IconBtn>
              )}
            </>
          }
        >
          <div
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-knetic-node', node.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            className="flex h-7 cursor-grab items-center gap-1.5 border-b border-line px-3 text-[11px] text-fg3 active:cursor-grabbing"
            title="드래그해서 순서 바꾸기"
          >
            <GripVertical size={12} />
            <span className="font-mono text-[10px]">
              STEP {index + 1} / {count}
            </span>
          </div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="flex h-9 w-full items-center justify-between px-3 text-[12px] text-fg2 hover:text-fg"
          >
            Options
            <ChevronDown size={13} className={cx('transition-transform', open && 'rotate-180')} />
          </button>
          {open && (
            <div className="kx-scroll max-h-[420px] border-t border-line" onWheel={(e) => e.stopPropagation()}>
              {node.type === 'stretch' && <StretchPanel />}
              {node.type === 'typo' && <TypoPanel />}
              {node.type === 'hud' && <HudPanel />}
              {node.type === 'shader' && <ShaderPanel nodeId={node.id} />}
            </div>
          )}
        </Card>
      </div>
      <ModChip node={node} />
    </div>
  );
}

function SourceNode() {
  const source = useStore((s) => s.source);
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    const c = source ? engine.snapshot(480) : null;
    setThumb(c ? c.toDataURL('image/jpeg', 0.82) : null);
  }, [source]);
  return (
    <div className="flex flex-col items-center">
      <Card tag="SOURCE" title={source ? source.name : '비어 있음'} width={260}>
        <div className="relative grid aspect-[4/3] place-items-center bg-black">
          {thumb ? (
            <img src={thumb} alt="" draggable={false} className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <span className="text-[11.5px] text-fg3">소스 없음</span>
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2.5">
          <span className="font-mono text-[10px] text-fg3">
            {source ? `${source.kind.toUpperCase()} · ${source.w}×${source.h}` : 'PNG · JPG · MP4 · WEBM'}
          </span>
          <Btn className="h-6 px-2 text-[11px]" onClick={() => pickFiles(MEDIA_ACCEPT)}>
            교체
          </Btn>
        </div>
      </Card>
      <div className="h-[58px]" />
    </div>
  );
}

function OutputNode() {
  const source = useStore((s) => s.source);
  return (
    <div className="flex flex-col items-center">
      <Card tag="OUTPUT" title="Live Preview" width={380}>
        <div className="grid min-h-[200px] place-items-center bg-black [&_canvas]:!h-auto [&_canvas]:!w-full">
          {source ? <CanvasHost className="w-full" /> : <span className="text-[11.5px] text-fg3">소스를 불러오면 여기에 결과가 보입니다</span>}
        </div>
        <div className="px-3 py-2.5 font-mono text-[10px] text-fg3">60 FPS · WEBGL2 · 상단 Export 에서 PNG / JPG / SVG / MP4</div>
      </Card>
      <div className="h-[58px]" />
    </div>
  );
}

export function FlowView() {
  const pipeline = useStore((s) => s.doc.pipeline);
  const world = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 48, y: 72, z: 1 });

  const apply = () => {
    const v = view.current;
    if (world.current) world.current.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
  };
  // 마운트 시(그리고 Fit 요청 시) 그래프 전체가 보이도록 맞춘다.
  useEffect(() => {
    const fit = () => {
      const w = world.current;
      const host = w?.parentElement;
      if (!w || !host) return;
      const z = Math.max(0.4, Math.min(1, (host.clientWidth - 72) / w.scrollWidth));
      view.current = { x: 36, y: 64, z };
      apply();
    };
    fit();
    window.addEventListener('knetic:flow-fit', fit);
    return () => window.removeEventListener('knetic:flow-fit', fit);
  }, [pipeline.length]);

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const v = view.current;
    if (e.ctrlKey || e.metaKey) {
      const r = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const z = Math.max(0.35, Math.min(1.6, v.z * Math.exp(-e.deltaY * 0.0022)));
      v.x = px - ((px - v.x) / v.z) * z;
      v.y = py - ((py - v.y) / v.z) * z;
      v.z = z;
    } else {
      v.x -= e.deltaX;
      v.y -= e.deltaY;
    }
    apply();
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.flowBg) return;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const v = view.current;
    const sx = e.clientX - v.x;
    const sy = e.clientY - v.y;
    const move = (ev: PointerEvent) => {
      v.x = ev.clientX - sx;
      v.y = ev.clientY - sy;
      apply();
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <div className="kx-dots absolute inset-0 cursor-grab overflow-hidden bg-app active:cursor-grabbing" onWheel={onWheel} onPointerDown={onDown}>
      <div ref={world} data-flow-bg="1" className="absolute left-0 top-0 flex w-max origin-top-left cursor-default items-start">
        <SourceNode />
        <Wire />
        {pipeline.map((n, i) => (
          <Fragment key={n.id}>
            <LayerNode node={n} index={i} count={pipeline.length} />
            <Wire dim={!n.enabled} />
          </Fragment>
        ))}
        <OutputNode />
      </div>
      <div className="pointer-events-none absolute left-4 top-3 font-mono text-[10px] tracking-wide text-fg3">
        FLOW · 노드를 드래그하거나 ◀ ▶ 로 레이어 순서를 바꿉니다 · 휠로 이동, Ctrl + 휠로 줌
      </div>
    </div>
  );
}
