// Flow 상단 툴바: 노드 추가 · 새 분기 · 자동 정렬 · Fit · 100% · 줌 표시 · 조작 힌트
import { GitBranch, LayoutGrid, Maximize, Plus, Scan } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../../state/store';
import { useFlow } from './controller';

function Tb({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] text-fg2 transition-colors hover:bg-white/[0.07] hover:text-fg"
    >
      {children}
    </button>
  );
}

export function Toolbar({
  onAdd,
  onBranch,
  onArrange,
  onFit,
  onReset,
}: {
  onAdd: () => void;
  onBranch: () => void;
  onArrange: () => void;
  onFit: () => void;
  onReset: () => void;
}) {
  const ctl = useFlow();
  const t = useT();
  const zoom = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const upd = () => {
      if (zoom.current) zoom.current.textContent = `${Math.round(ctl.vp.z * 100)}%`;
    };
    upd();
    return ctl.vp.subscribe(upd);
  }, [ctl]);
  return (
    <div data-flow-ui="" className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex items-start justify-between gap-3">
      <div className="kx-glass pointer-events-auto flex items-center gap-0.5 rounded-lg p-1">
        <span className="kx-label px-2 !text-fg">Flow</span>
        <i className="mx-0.5 block h-4 w-px bg-white/10" />
        <Tb title={t('노드 빠르게 추가 (빈 곳 더블클릭)')} onClick={onAdd}>
          <Plus size={13} /> {t('노드')}
        </Tb>
        <Tb title={t('같은 소스에서 갈라지는 비교용 분기')} onClick={onBranch}>
          <GitBranch size={13} /> {t('분기')}
        </Tb>
        <Tb title={t('자동 정렬')} onClick={onArrange}>
          <LayoutGrid size={13} /> {t('정렬')}
        </Tb>
        <i className="mx-0.5 block h-4 w-px bg-white/10" />
        <Tb title={t('화면에 맞추기 (F)')} onClick={onFit}>
          <Maximize size={13} />
        </Tb>
        <Tb title={t('100% 줌 리셋 (0)')} onClick={onReset}>
          <Scan size={13} />
        </Tb>
        <span ref={zoom} className="w-11 text-center font-mono text-[10.5px] tabular-nums text-fg3" data-flow-zoom="" />
      </div>
      <div className="kx-glass pointer-events-none hidden rounded-lg px-3 py-1.5 text-right font-mono text-[10px] leading-relaxed text-fg3 xl:block">
        {t('우클릭 메뉴 · 빈 곳 더블클릭 빠른 추가 · 포트를 끌어 연결')}
        <br />
        {t('Space / 휠 클릭 드래그 이동 · 휠 줌 · Del 삭제 · Ctrl D 복제')}
      </div>
    </div>
  );
}
