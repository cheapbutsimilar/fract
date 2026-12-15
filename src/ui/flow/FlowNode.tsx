// 이펙트(파이프) 노드 카드: 미니 프리뷰 · (HUD) 신호 출력 · Modulation · Options(기본 펼침).
import { ChevronDown, Brush } from 'lucide-react';
import { memo, useState } from 'react';
import { MOD_SOURCES } from '../../engine/mods';
import { SHADER_DEFS } from '../../state/shaderDefs';
import { useLibrary } from '../../state/library';
import { useStore, useT } from '../../state/store';
import type { PipeNode } from '../../state/types';
import { cx, Switch } from '../controls';
import { Badge, category } from './Category';
import { HudPanel, NODE_LABEL, StretchPanel, TypoPanel } from '../panels';
import { MiniPreview } from './MiniPreview';
import { openMaskStudio } from './MaskStudio';
import { ModSection } from './ModSection';
import { NodeFrame } from './NodeFrame';
import { ImagePort, SignalPort } from './Ports';
import { ShaderOptions } from './ShaderOptions';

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
  const [before, setBefore] = useState(false);
  const [open, setOpen] = useState(true);
  const setNode = useStore((s) => s.setNode);
  const t = useT();
  const mediaId = node.shader?.kind === 'overlay' ? node.shader.mediaId : undefined;
  const name = useLibrary(s => mediaId && s.items.find(i => i.id === mediaId)?.name);
  const sequence = node.shader?.sequence;
  const title = sequence ? 'Sequence · ' + sequence.clips.length : name || t(nodeTitle(node));
  return (
    <NodeFrame
      id={node.id}
      kind="pipe"
      x={x}
      y={y}
      selected={selected}
      dim={!node.enabled}
      tag={<Badge name={mediaId || sequence ? 'Source' : category({ type: node.type, kind: node.shader?.kind })} />}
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
      <div className="relative cursor-grab active:cursor-grabbing" onDoubleClick={() => node.type === 'shader' && openMaskStudio(node.id)}>
        <MiniPreview dim={loose || !node.enabled} k={before ? `before:${node.id}` : node.id} />
        {node.type === 'shader' && (
          <button
            type="button"
            data-draw-mask={node.id}
            title={t('마스크 그리기 — 이 노드에 Shape / Brush 패스를 바로 그립니다')}
            onClick={(e) => {
              e.stopPropagation();
              openMaskStudio(node.id);
            }}
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-[10px] text-white transition-colors hover:bg-black hover:text-accent"
          >
            <Brush size={11} strokeWidth={2} />
            {t('마스크')}
          </button>
        )}
        <button type="button" aria-pressed={before} title={t('이 노드 적용 전후 비교')}
          onClick={() => setBefore(!before)}
          className={cx('absolute bottom-2 right-2 rounded-md px-2 py-1 font-mono text-[10px]', before ? 'bg-accent text-app' : 'bg-black/75 text-white hover:bg-black')}>
          {before ? t('적용 전') : t('적용 후')}
        </button>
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
