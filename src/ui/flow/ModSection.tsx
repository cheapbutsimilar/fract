// 카드 안 Modulation 섹션: 이 노드에 꽂힌 신호 와이어 목록 · 양(-1..1) · 해제 · 실시간 변조값.
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { engine } from '../../engine/engine';
import { MOD_SOURCES, modTargets, modValue, type ModTarget } from '../../engine/mods';
import { MASK_PARAMS, type MaskKey } from '../../fx/params';
import { locate } from '../../state/graph';
import { onFrame } from '../../state/runtime';
import { T } from '../../state/i18n';
import { useStore } from '../../state/store';
import type { Doc, ModWire, PipeNode } from '../../state/types';
import { Slider } from '../controls';
import { SIG_COLOR } from './constants';
import { ModInlet } from './Ports';

const SRC_LABEL = Object.fromEntries(MOD_SOURCES.map((m) => [m.src, m.label])) as Record<ModWire['src'], string>;

/** 와이어가 없을 때의 기준값 */
function baseValue(doc: Doc, nodeId: string, t: ModTarget): number {
  const n = locate(doc, nodeId)?.node;
  if (!n) return t.min;
  if (n.type === 'shader' && n.shader) return t.key === 'mix' ? n.shader.mix : (n.shader.p[t.key] ?? t.def ?? t.min);
  if (n.type === 'stretch') return (doc.stretch as unknown as Record<string, number>)[t.key] ?? t.min;
  if (n.type === 'hud') return (doc.hud as unknown as Record<string, number>)[t.key] ?? t.min;
  return t.min;
}

function LiveValue({ wire, target }: { wire: ModWire; target: ModTarget }) {
  const bar = useRef<HTMLElement>(null);
  const txt = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = NaN;
    return onFrame(() => {
      const doc = useStore.getState().doc;
      const base = baseValue(doc, wire.node, target);
      const v = modValue(doc.mods, wire.node, target.key, base, target.min, target.max, engine.signals);
      if (Math.abs(v - last) < 1e-4) return;
      last = v;
      const t = (v - target.min) / Math.max(1e-6, target.max - target.min);
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, Math.min(1, t)).toFixed(3)})`;
      if (txt.current) txt.current.textContent = Math.abs(target.max - target.min) >= 10 ? v.toFixed(0) : v.toFixed(2);
    });
  }, [wire.node, target]);
  return (
    <div className="flex items-center gap-2" title={T('실시간 변조값')}>
      <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/10">
        <i ref={bar} className="block h-full w-full origin-left" style={{ background: SIG_COLOR[wire.src], transform: 'scaleX(0)' }} />
      </div>
      <span ref={txt} className="w-9 text-right font-mono text-[9.5px] tabular-nums text-fg2" />
    </div>
  );
}

export function ModSection({ node }: { node: PipeNode }) {
  const allMods = useStore((s) => s.doc.mods);
  const targets = modTargets(node);
  if (!targets.length) return null;
  const mods = allMods.filter((m) => m.node === node.id);
  const a = useStore.getState();
  return (
    <div className="relative border-b border-line px-3 py-2.5" data-mod-drop={node.id}>
      <ModInlet node={node.id} />
      <div className="mb-1.5 flex items-center justify-between">
        <span className="kx-label">Modulation</span>
        <span className="font-mono text-[9.5px] text-fg3">{mods.length ? `${mods.length} WIRE` : ''}</span>
      </div>
      {!mods.length && <p className="text-[11px] leading-snug text-fg3">{T('Audio · LFO · TrackingHUD 신호 포트를 이 카드로 끌어 파라미터에 연결')}</p>}
      <div className="flex flex-col gap-2.5">
        {mods.map((m) => {
          const t = targets.find((x) => x.key === m.key);
          const label = t?.label ?? MASK_PARAMS[m.key as MaskKey]?.label ?? m.key;
          return (
            <div key={m.id} className="flex flex-col gap-1 rounded-md border border-line bg-s2/60 px-2 py-1.5" data-mod-row={m.id}>
              <div className="flex items-center gap-1.5">
                <i className="block h-2 w-2 shrink-0 rounded-full" style={{ background: SIG_COLOR[m.src] }} />
                <span className="flex-1 truncate font-mono text-[10px] text-fg">
                  {SRC_LABEL[m.src].toUpperCase()} → {label}{!t && ' · OFF'}
                </span>
                <button
                  type="button"
                  title={T('와이어 해제')}
                  aria-label={T('와이어 해제')}
                  onClick={() => a.modRemove(m.id)}
                  className="grid h-5 w-5 place-items-center rounded text-fg3 hover:bg-s3 hover:text-fg"
                >
                  <X size={11} />
                </button>
              </div>
              <Slider
                label="Amount"
                value={m.amount}
                min={-1}
                max={1}
                step={0.01}
                def={0.5}
                scale={100}
                display={`${m.amount >= 0 ? '+' : ''}${Math.round(m.amount * 100)}%`}
                onChange={(v) => a.modSet(m.id, v)}
              />
              {t && <LiveValue wire={m} target={t} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
