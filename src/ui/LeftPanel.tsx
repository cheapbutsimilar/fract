import { MyLooks } from './MyLooks';
import { useLibrary } from '../state/library';
import { nextLookName, saveCurrentLook } from './lookSave';
import { NodePalette } from './flow/NodePalette';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LOOK_CATS, LOOKS, type LookCat, type LookSpec } from '../state/presets';
import { SHADER_DEFS } from '../state/shaderDefs';
import { useStore, useT } from '../state/store';
import { cx, IconBtn } from './controls';
import { NODE_LABEL } from './flow/nodeCatalog';
import { CardSearch, EffectBrowser, EffectCard, selectedShader } from './EffectCards';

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

export function LeftPanel() {
  const flow = useStore((s) => s.view === 'flow');
  const [nodes, setNodes] = useState(true);
  const studioEffects = useStore(s => s.studioEffects);
  const effects = flow ? nodes : studioEffects;
  const compact = useStore(s => s.railCompact);
  const toggle = useStore(s => s.toggleRail);
  const node = useStore(s => selectedShader(s.doc.pipeline, s.shaderSel));
  const applyLook = useStore(s => s.applyLook);
  const panel = flow ? 'Nodes' : 'Effects';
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
      aria-label={effects ? panel : 'Looks'}
      aria-hidden={!open}
      inert={!open}
      className={cx(
        'shrink-0 overflow-hidden border-line bg-s1 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-35 max-lg:shadow-2xl motion-safe:transition-[width] duration-200 ease-[var(--ease-out-expo)]',
        !open ? 'w-0' : compact ? 'w-[72px] border-r' : 'w-[292px] border-r',
      )}
    >
      <div className={cx('flex h-full flex-col overflow-y-auto', !compact && 'w-[291px]')}>
        <header className={cx('flex shrink-0 items-center gap-1 py-3', compact ? 'flex-col' : 'px-3')}>
          {!compact && <>
            {(flow ? [panel, 'Looks'] : ['Looks', panel]).map(label => (
              <button key={label} type="button" aria-pressed={effects === (label === panel)}
                aria-label={label} className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium text-fg2 hover:text-fg aria-pressed:bg-s3 aria-pressed:text-fg"
                onClick={() => flow ? setNodes(label === panel) : ui({ studioEffects: label === panel })}>
                {label}
                {!flow && label === 'Looks' && (
                  <span className="font-mono text-[10px] text-fg2" aria-live="polite" data-testid="look-count">
                    {cat === 'mine' ? saved.length : filtered ? list.length : LOOKS.length}
                  </span>
                )}
              </button>
            ))}
            {!effects && <button type="button" onClick={() => void quickSave()} disabled={saving}
              title={t('지금 화면을 My Looks에 저장')}
              className="flex h-7 items-center rounded-md border border-line px-1.5 text-[10.5px] font-medium text-fg2 transition-colors hover:border-accent hover:text-accent disabled:opacity-50">
              {'+ '}{t('룩 저장')}
            </button>}
          </>}
          <IconBtn title={t(compact ? '탐색기 펼치기' : '탐색기 너비 전환') + ' (\\)'} onClick={toggle}>
            {compact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </IconBtn>
          <IconBtn className="lg:hidden" title={t('닫기')} onClick={() => ui({ leftOpen: false })}>
            <X size={15} />
          </IconBtn>
        </header>
        {effects ? flow ? <NodePalette compact={compact} /> : <EffectBrowser compact={compact} node={node} /> : (
          <>
            {!compact && <div className="px-4 pb-2">
              <CardSearch value={q} label={t('룩 검색')} placeholder={t('이름 · 이펙트 · 태그 (예: ascii, 글리치)')} onChange={setQ} />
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
                      cat === c.id ? 'border-fg/80 bg-fg text-app' : 'border-line text-fg2 hover:border-line2 hover:text-fg',
                    )}
                  >
                    {c.label}
                    <span className={cx('font-mono text-[9.5px]', cat === c.id ? 'text-app/60' : 'text-fg3')}>{c.n}</span>
                  </button>
                ))}
              </div>
            </div>}
            <div className={cx('kx-scroll min-h-32 flex-1 pb-6', !compact && 'px-4')} key={cat + ':' + q}>
              {cat === 'mine' && <MyLooks items={saved} compact={compact} />}
              <div className={cx('grid gap-2 py-1', compact ? 'justify-center' : 'grid-cols-2')}>
                {list.map(l => (
                  <EffectCard key={l.id} label={l.name} detail={l.tags.join(' · ')} image={thumbs[l.id]}
                    compact={compact} active={l.id === lookId} onClick={() => applyLook(l.id)} />
                ))}
              </div>
              {!compact && cat !== 'mine' && !list.length && (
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
