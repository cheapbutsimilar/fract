// Flow 상단 툴바: 노드 추가 · 새 브랜치 · 자동 정렬 · Fit · 100% · 줌 표시 · 조작 힌트
import { GitBranch, PanelLeftOpen, LayoutGrid, Maximize, Plus, Scan } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useStore, useT } from '../../state/store';
import { useFlow } from './controller';

function Tb({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-7 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-md px-2 text-[11.5px] text-fg2 transition-colors hover:bg-white/[0.07] hover:text-fg"
    >
      {children}
    </button>
  );
}

export const PREVIEW_MODES = ['Graph Only', 'Split View', 'Backdrop'] as const;
export type PreviewMode = typeof PREVIEW_MODES[number];
/** Flow 탭에 처음 들어올 때의 프리뷰 모드 */
export const DEFAULT_PREVIEW_MODE: PreviewMode = 'Backdrop';

export function Toolbar({
  mode, onCycle, opacity, onOpacity,
  onAdd,
  onBranch,
  onArrange,
  onFit,
  onReset,
}: {
  mode: PreviewMode;
  onCycle: () => void;
  opacity: number;
  onOpacity: (value: number) => void;
  onAdd: () => void;
  onBranch: () => void;
  onArrange: () => void;
  onFit: () => void;
  onReset: () => void;
}) {
  const ctl = useFlow();
  const t = useT();
  const leftOpen = useStore((s) => s.leftOpen);
  const zoom = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const upd = () => {
      if (zoom.current) zoom.current.textContent = `${Math.round(ctl.vp.z * 100)}%`;
    };
    upd();
    return ctl.vp.subscribe(upd);
  }, [ctl]);
  return (
    <div data-flow-ui="" className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex flex-wrap items-start justify-between gap-2">
      <div className="kx-glass pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-lg p-1">
        {!leftOpen && <Tb title={t('탐색기 펼치기')} onClick={() => useStore.getState().ui({ leftOpen: true })}>
          <PanelLeftOpen size={14} />
        </Tb>}
        <span className="kx-label px-2 !text-fg @max-[540px]:hidden">Flow</span>
        <i className="mx-0.5 block h-4 w-px bg-white/10 @max-[540px]:hidden" />
        <Tb title={t('미연결 노드 추가')} onClick={onAdd}>
          <Plus size={13} /> <span className="@max-[820px]:sr-only">{t('미연결 노드 추가')}</span>
        </Tb>
        <Tb title={t('같은 소스에서 갈라지는 비교용 브랜치')} onClick={onBranch}>
          <GitBranch size={13} /> <span className="@max-[820px]:sr-only">{t('브랜치')}</span>
        </Tb>
        <Tb title={t('자동 정렬') + ' (R)'} onClick={onArrange}>
          <LayoutGrid size={13} /> <span className="@max-[820px]:sr-only">{t('자동 정렬')} <kbd className="text-fg3">R</kbd></span>
        </Tb>
        <i className="mx-0.5 block h-4 w-px bg-white/10 @max-[540px]:hidden" />
        <Tb title={t('화면에 맞추기 (F)')} onClick={onFit}>
          <Maximize size={13} />
        </Tb>
        <Tb title={t('100% 줌 리셋 (0)')} onClick={onReset}>
          <Scan size={13} />
        </Tb>
        <span ref={zoom} className="w-11 text-center font-mono text-[10.5px] tabular-nums text-fg3" data-flow-zoom="" />
      </div>
      <div className="kx-glass pointer-events-auto flex h-9 shrink-0 items-center gap-2 rounded-full px-3">
        {mode === 'Backdrop' && (
          <input type="range" aria-label="Backdrop opacity" min={0.05} max={1} step={0.01}
            value={opacity} onChange={(e) => onOpacity(e.target.valueAsNumber)} className="w-20 accent-accent" />
        )}
        <button type="button" onClick={onCycle} title="Output preview (Tab)"
          className="flex h-full items-center gap-2 text-xs text-fg hover:text-accent">
          {mode} <kbd className="font-mono text-[10px] text-fg3">Tab</kbd>
        </button>
      </div>
    </div>
  );
}
