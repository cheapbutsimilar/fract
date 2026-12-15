import { MyLooks } from './MyLooks';
import { useLibrary } from '../state/library';
import { nextLookName, saveCurrentLook } from './lookSave';
import { NodePalette } from './flow/NodePalette';
import { PanelLeftClose, Search, X } from 'lucide-react';
import { memo, useMemo, useState } from 'react';
import { LOOK_CATS, LOOKS, type LookCat, type LookSpec } from '../state/presets';
import { SHADER_DEFS } from '../state/shaderDefs';
import { useStore, useT } from '../state/store';
import { cx, IconBtn } from './controls';
import { NODE_LABEL } from './panels';

type CatFilter = LookCat | 'all' | 'mine';

const CAT_COUNT = LOOKS.reduce<Record<string, number>>((m, l) => ((m[l.cat] = (m[l.cat] ?? 0) + 1), m), {});

const CATS: { id: CatFilter; label: string; n: number }[] = [
  { id: 'all', label: 'All', n: LOOKS.length },
  ...LOOK_CATS.map((c) => ({ id: c.id, label: c.label, n: CAT_COUNT[c.id] ?? 0 })),
];

/** 룩별 검색 문자열: 이름 · 태그 · 카테고리(영/한) · 들어 있는 이펙트 이름 */
const HAYSTACK: Record<string, string> = Object.fromEntries(
  LOOKS.map((l) => {
    const cat = LOOK_CATS.find((c) => c.id === l.cat);
    const fx = l.nodes.map((n) => (typeof n === 'string' ? NODE_LABEL[n] : SHADER_DEFS[n.shader].label));
    return [l.id, [l.name, ...l.tags, cat?.label ?? '', cat?.ko ?? '', ...fx].join(' ').toLowerCase()];
  }),
);

/** 공백으로 나눈 모든 단어가 들어 있어야 일치(AND) */
const matches = (l: LookSpec, terms: string[]) => terms.every((t) => HAYSTACK[l.id].includes(t));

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
  const flow = useStore((s) => s.view === 'flow');
  const [nodes, setNodes] = useState(flow);
  const open = useStore((s) => s.leftOpen);
  const lookId = useStore((s) => s.lookId);
  const thumbs = useStore((s) => s.thumbs);
  const ui = useStore((s) => s.ui);
  const t = useT();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CatFilter>('all');
  const [saving, setSaving] = useState(false);
  const notify = useStore((s) => s.notify);

  // 현재 화면을 바로 My Looks 에 넣는다 — 탭을 옮겨 이름을 치지 않아도 된다.
  const quickSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const id = await saveCurrentLook({ name: nextLookName() });
      if (id) {
        setQ('');
        setCat('mine');
        notify(t('My Looks에 저장했습니다'));
      }
    } catch {
      notify(t('미리보기를 캡처하지 못했습니다'));
    } finally {
      setSaving(false);
    }
  };

  const items = useLibrary(s => s.items);
  const mine = items.filter(i => i.kind === 'look');
  const saved = mine.filter(i => i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const list = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return LOOKS.filter((l) => (cat === 'all' || l.cat === cat) && matches(l, terms));
  }, [q, cat]);
  const filtered = q.trim() !== '' || cat !== 'all';

  return (
    <aside
      aria-label={nodes ? 'Nodes' : 'Looks'}
      aria-hidden={!open}
      inert={!open}
      className={cx(
        'shrink-0 overflow-hidden border-line bg-s1 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-35 max-lg:shadow-2xl transition-[width] duration-200 ease-[var(--ease-out-expo)]',
        open ? 'w-[292px] border-r' : 'w-0',
      )}
    >
      <div className="flex h-full w-[292px] flex-col overflow-y-auto">
        {flow && (
          <div className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-2">
            {['Nodes', 'Looks'].map((label) => (
              <button key={label} type="button" aria-pressed={nodes === (label === 'Nodes')}
                className="flex-1 rounded-md py-1.5 text-xs text-fg3 aria-pressed:bg-s3 aria-pressed:text-fg"
                onClick={() => setNodes(label === 'Nodes')}>{label}</button>
            ))}
            <IconBtn title={t('탐색기 접기')} onClick={() => ui({ leftOpen: false })}>
              <PanelLeftClose size={15} />
            </IconBtn>
          </div>
        )}
        {nodes ? <NodePalette /> : (
          <>
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
              <h2 className="flex items-baseline gap-2 truncate text-[13px] font-medium tracking-tight">
                Looks
                <span className="font-mono text-[10.5px] font-normal text-fg3" aria-live="polite" data-testid="look-count">
                  {cat === 'mine' ? saved.length : filtered ? `${list.length} / ${LOOKS.length}` : LOOKS.length}
                </span>
              </h2>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => void quickSave()}
                  disabled={saving}
                  title={t('지금 화면을 My Looks에 저장')}
                  className="flex h-6 items-center rounded-md border border-line px-1.5 text-[10.5px] font-medium text-fg2 transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
                >
                  {'+ '}
                  {t('룩 저장')}
                </button>
                {!flow && <IconBtn title={t('탐색기 접기')} onClick={() => ui({ leftOpen: false })}>
                  <PanelLeftClose size={15} strokeWidth={1.6} />
                </IconBtn>}
              </div>
            </header>
            <div className="px-4 pb-3">
              <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-s2 px-2.5 focus-within:border-line2">
                <Search size={13} className="text-fg3" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Escape' && setQ('')}
                  placeholder={t('이름 · 이펙트 · 태그 (예: ascii, 글리치)')}
                  aria-label={t('룩 검색')}
                  className="w-full bg-transparent text-[12px] text-fg outline-none placeholder:text-fg3 select-text"
                />
                {q && (
                  <button type="button" aria-label={t('검색어 지우기')} onClick={() => setQ('')} className="text-fg3 hover:text-fg">
                    <X size={12} />
                  </button>
                )}
              </label>
              <div className="mt-3 flex flex-wrap gap-1" role="tablist" aria-label="Look category">
                {[CATS[0], { id: 'mine' as const, label: 'My Looks', n: mine.length }, ...CATS.slice(1)].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={cat === c.id}
                    onClick={() => { setCat(c.id); if (c.id === 'mine') setQ(''); }}
                    className={cx(
                      'flex h-6 items-center gap-1 rounded-full border px-[7px] text-[10.5px] transition-colors',
                      cat === c.id ? 'border-fg/80 bg-fg text-app' : 'border-line text-fg3 hover:border-line2 hover:text-fg2',
                    )}
                  >
                    {c.label}
                    <span className={cx('font-mono text-[9.5px]', cat === c.id ? 'text-app/60' : 'text-fg3/70')}>{c.n}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="kx-scroll min-h-32 flex-1 px-4 pb-6">
              {cat === 'mine' && <MyLooks items={saved} />}
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-3.5">
                {list.map((l) => (
                  <LookCard key={l.id} look={l} thumb={thumbs[l.id]} active={l.id === lookId} />
                ))}
              </div>
              {cat !== 'mine' && !list.length && (
                <div className="py-10 text-center text-[12px] text-fg3">
                  <p>{t('일치하는 룩이 없습니다')}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setQ('');
                      setCat('all');
                    }}
                    className="mt-2 text-[11.5px] text-fg2 underline-offset-2 hover:text-fg hover:underline"
                  >
                    {t('필터 초기화')}
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
