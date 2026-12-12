// 이펙트(파이프) 노드 카드: 미니 프리뷰 · (HUD) 신호 출력 · Modulation · Options(기본 펼침).
import { ChevronDown } from 'lucide-react';
import { memo, useState } from 'react';
import { MOD_SOURCES } from '../../engine/mods';
import { SHADER_DEFS } from '../../state/shaderDefs';
import { useStore, useT } from '../../state/store';
import type { PipeNode } from '../../state/types';
import { cx, Switch } from '../controls';
import { HudPanel, NODE_LABEL, StretchPanel, TypoPanel } from '../panels';
import { MiniPreview } from './MiniPreview';
import { ModSection } from './ModSection';
import { NodeFrame } from './NodeFrame';
import { ImagePort, SignalPort } from './Ports';
import { ShaderOptions } from './ShaderOptions';

const KIND_TAG: Record<PipeNode['type'], string> = { stretch: 'GRID', typo: 'TYPE', hud: 'TRACK', shader: 'FX' };

const nodeTitle = (n: PipeNode): string => (n.type === 'shader' && n.shader ? SHADER_DEFS[n.shader.kind].label : NODE_LABEL[n.type]);

const TRACK_SIGS = MOD_SOURCES.filter((m) => m.from === 'track');

export const PipeCard = memo(function PipeCard({
  node,
  x,
  y,
  selected,
  chip,
  chipColor,
  loose,
}: {
  node: PipeNode;
  x: number;
  y: number;
  selected: boolean;
  chip: string;
  chipColor?: string;
  loose: boolean;
}) {
  // Flow 에 들어오면 모든 노드의 Options 가 펼쳐진 상태로 시작한다(노드별로 접을 수 있음)
  const [open, setOpen] = useState(true);
  const setNode = useStore((s) => s.setNode);
  const t = useT();
  const title = nodeTitle(node);
  return (
    <NodeFrame
      id={node.id}
      kind="pipe"
      x={x}
      y={y}
      selected={selected}
      dim={!node.enabled}
      tag={KIND_TAG[node.type]}
      title={title}
      chip={chip}
      chipColor={chipColor}
      headerRight={
        <Switch
          value={node.enabled}
          label={node.enabled ? t('{a} 바이패스').replace('{a}', title) : t('{a} 활성화').replace('{a}', title)}
          onChange={(v) => setNode(node.id, { enabled: v })}
        />
      }
      ports={
        <>
          <ImagePort node={node.id} side="in" />
          <ImagePort node={node.id} side="out" />
        </>
      }
    >
      <div className="relative cursor-grab active:cursor-grabbing">
        <MiniPreview k={node.id} dim={!node.enabled || loose} />
        <span className="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] tracking-wide text-white/60 [text-shadow:0_1px_2px_#000]">
          {loose ? 'NOT CONNECTED' : node.enabled ? 'LIVE' : 'BYPASS'}
        </span>
      </div>
      {node.type === 'hud' && (
        <div className="border-b border-line py-1.5">
          <div className="kx-label px-3 pb-1">Signal Out</div>
          {TRACK_SIGS.map((s) => (
            <SignalPort key={s.src} node={node.id} src={s.src} label={s.label} />
          ))}
        </div>
      )}
      <ModSection node={node} />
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
        <div className="kx-scroll max-h-[380px] border-t border-line" data-flow-scroll="">
          {node.type === 'stretch' && <StretchPanel />}
          {node.type === 'typo' && <TypoPanel />}
          {node.type === 'hud' && <HudPanel />}
          {node.type === 'shader' && <ShaderOptions node={node} />}
        </div>
      )}
    </NodeFrame>
  );
});
