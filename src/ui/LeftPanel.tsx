import { PanelLeftClose, Search } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { LOOKS, type LookCat, type LookSpec } from '../state/presets';
import { useStore } from '../state/store';
import { cx, IconBtn } from './controls';

const CATS: { id: LookCat | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'stretch', label: 'Stretch' },
  { id: 'track', label: 'Track' },
  { id: 'shader', label: 'Shader' },
  { id: 'combo', label: 'Combo' },
];

// 썸네일은 엔진이 소스당 한 번만 만든 정적 dataURL 이다. 여기서는 <img> 만 그린다(라이브 렌더·스피너 없음).
const LookCard = memo(function LookCard({ look, thumb, active }: { look: LookSpec; thumb?: string; active: boolean }) {
  const applyLook = useStore((s) => s.applyLook);
  return (
    <button
      type="button"
      onClick={() => applyLook(look.id)}
      aria-pressed={active}
      className="group block text-left"
      title={look.tags.join(' · ')}
    >
      <div
        className={cx(
          'relative aspect-[4/3] overflow-hidden rounded-lg border bg-s2 transition-colors',
          active ? 'border-accent' : 'border-line group-hover:border-line2',
        )}
      >
        {thumb ? (
          <img src={thumb} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="h-full w-full bg-[linear-gradient(135deg,#17171b,#0e0e11)]" />
        )}
        {active && <i className="absolute left-1.5 top-1.5 block h-1.5 w-1.5 rounded-full bg-accent" />}
      </div>
      <div className={cx('mt-1.5 truncate text-[11.5px]', active ? 'text-fg' : 'text-fg2 group-hover:text-fg')}>{look.name}</div>
    </button>
  );
});

export function LeftPanel() {
  const open = useStore((s) => s.leftOpen);
  const lookId = useStore((s) => s.lookId);
  const thumbs = useStore((s) => s.thumbs);
  const ui = useStore((s) => s.ui);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<LookCat | 'all'>('all');

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return LOOKS.filter(
      (l) => (cat === 'all' || l.cat === cat) && (!k || l.name.toLowerCase().includes(k) || l.tags.some((t) => t.includes(k))),
    );
  }, [q, cat]);

  return (
    <aside
      aria-label="Looks"
      aria-hidden={!open}
      className={cx(
        'shrink-0 overflow-hidden border-line bg-s1 transition-[width] duration-200 ease-[var(--ease-out-expo)]',
        open ? 'w-[292px] border-r' : 'w-0',
      )}
    >
      <div className="flex h-full w-[292px] flex-col">
        <header className="flex h-11 shrink-0 items-center justify-between px-4">
          <h2 className="text-[13px] font-medium tracking-tight">Looks</h2>
          <IconBtn title="탐색기 접기" onClick={() => ui({ leftOpen: false })}>
            <PanelLeftClose size={15} strokeWidth={1.6} />
          </IconBtn>
        </header>
        <div className="px-4 pb-3">
          <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-s2 px-2.5 focus-within:border-line2">
            <Search size={13} className="text-fg3" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="이름 또는 태그 검색"
              aria-label="룩 검색"
              className="w-full bg-transparent text-[12px] text-fg outline-none placeholder:text-fg3 select-text"
            />
          </label>
          <div className="mt-3 flex gap-3.5" role="tablist" aria-label="Look category">
            {CATS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={cat === c.id}
                onClick={() => setCat(c.id)}
                className={cx(
                  'border-b pb-1.5 text-[11.5px] transition-colors',
                  cat === c.id ? 'border-fg text-fg' : 'border-transparent text-fg3 hover:text-fg2',
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="kx-scroll min-h-0 flex-1 px-4 pb-6">
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-3.5">
            {list.map((l) => (
              <LookCard key={l.id} look={l} thumb={thumbs[l.id]} active={l.id === lookId} />
            ))}
          </div>
          {!list.length && <p className="py-10 text-center text-[12px] text-fg3">일치하는 룩이 없습니다</p>}
        </div>
      </div>
    </aside>
  );
}
