import { useT } from '../../state/store';
import { EffectBrowser } from '../EffectCards';
import { Badge } from './Category';

export function NodePalette({ compact }: { compact: boolean }) {
  const t = useT();
  return (
    <>
      {!compact && <div className="px-4 pb-2">
        <p className="text-[11px] text-fg3">{t('더블클릭 또는 빈 곳에 드롭하면 미연결 노드가 됩니다. 와이어에 놓거나 +를 눌러 연결하세요.')}</p>
        <button type="button" className="mt-2 flex w-full items-center gap-2 rounded-lg p-2 text-xs text-fg hover:bg-s2"
          onClick={() => window.dispatchEvent(new CustomEvent('fract:add-node', { detail: 'lfo' }))}>
          <Badge name="Signal" compact /> LFO / Signal <span className="ml-auto text-fg3">Focus</span>
        </button>
      </div>}
      <EffectBrowser compact={compact} palette />
    </>
  );
}
