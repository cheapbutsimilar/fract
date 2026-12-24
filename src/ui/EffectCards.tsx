import { Search, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type DragEventHandler } from 'react';
import { useStore, useT } from '../state/store';
import type { PipeNode } from '../state/types';
import { cx } from './controls';
import { catalog, NODE_MIME, searchCatalog } from './flow/nodeCatalog';

interface CardProps {
  label: string;
  image?: string;
  active?: boolean;
  compact?: boolean;
  detail?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  onDragStart?: DragEventHandler<HTMLButtonElement>;
}

export function EffectCard({ label, image, active, compact, detail, onClick, onDoubleClick, onDragStart }: CardProps) {
  return (
    <button type="button" className="effect-card" data-compact={compact || undefined}
      title={detail && !compact ? label + ' · ' + detail : label} aria-label={label} aria-pressed={active}
      draggable={!!onDragStart} onDragStart={onDragStart} onClick={onClick} onDoubleClick={onDoubleClick}>
      {image && <img src={image} alt="" draggable={false} loading="lazy" />}
      {!compact && <span>{label}</span>}
    </button>
  );
}

export function CardSearch({ value, label, placeholder = label, onChange }: {
  value: string; label: string; placeholder?: string; onChange: (q: string) => void;
}) {
  const t = useT();
  return (
    <label className="flex h-8 shrink-0 items-center gap-2 rounded-lg border border-line bg-s2 px-2.5 focus-within:border-line2">
      <Search size={14} className="shrink-0 text-fg3" />
      <input value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => e.key === 'Escape' && onChange('')}
        placeholder={placeholder} aria-label={label}
        className="min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-fg3 select-text" />
      {value && <button type="button" aria-label={t('검색어 지우기')} onClick={() => onChange('')} className="text-fg3 hover:text-fg">
        <X size={12} />
      </button>}
    </label>
  );
}

export function selectedShader(nodes: PipeNode[], id: string | null) {
  return nodes.find(n => n.shader && n.id === id) ?? nodes.find(n => n.shader && n.enabled) ?? nodes.find(n => n.shader);
}

export function EffectBrowser({ node, compact, palette, inspector }: {
  node?: PipeNode; compact?: boolean; palette?: boolean; inspector?: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const t = useT();
  // Keep the active effect visible when opening a stack or changing rail width.
  useLayoutEffect(() => {
    const box = grid.current;
    const selected = box?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!box || !selected) return;
    box.scrollTop = Math.max(0, selected.offsetTop - 4);
  }, [node?.id, compact]);
  const groups = catalog().filter(g => palette || g.id !== 'layers');
  const entries = searchCatalog(query)
    .filter(g => (palette || g.id !== 'layers') && (category === 'all' || category === g.id))
    .flatMap(g => g.entries);

  return (
    <>
      {!compact && <div className={cx('flex flex-col gap-2', !inspector && 'px-4 pb-2')}>
        <CardSearch value={query} label={t('효과 검색')} onChange={setQuery} />
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Effect category">
          {[{ id: 'all', label: 'All' }, ...groups].map(g => (
            <button type="button" key={g.id} role="tab" aria-selected={category === g.id}
              title={g.label} onClick={() => setCategory(g.id)}
              className="h-6 rounded-full border border-line px-2 text-[10.5px] text-fg2 hover:border-line2 hover:text-fg aria-selected:bg-fg aria-selected:text-app">
              {g.label.split(' · ')[0]}
            </button>
          ))}
        </div>
      </div>}
      <div ref={grid} className={cx('kx-scroll relative', inspector ? 'max-h-[201px]' : 'min-h-32 flex-1 pb-5', !compact && !inspector && 'px-4')}
        key={category + ':' + query}>
        <div className={cx('grid gap-2 py-1', compact ? 'justify-center' : 'grid-cols-2')}>
          {entries.map(({ key, label, blurb, spec }) => (
            <EffectCard key={key} label={label} detail={blurb} image={'./effects/' + (spec.kind ?? spec.type) + '.webp'}
              compact={compact} active={palette ? undefined : node?.enabled && spec.kind === node.shader?.kind}
              onDragStart={palette ? e => {
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData(NODE_MIME, key);
              } : undefined}
              onDoubleClick={palette ? () => window.dispatchEvent(new CustomEvent('fract:add-node', { detail: key })) : undefined}
              onClick={palette ? undefined : () => {
                if (!spec.kind) return;
                const s = useStore.getState();
                if (node) s.setShaderKind(node.id, spec.kind);
                else s.addShader(spec.kind);
                if (!inspector && s.tab) s.ui({ tab: 'shader' });
              }} />
          ))}
        </div>
        {!entries.length && !compact && (
          <div className="py-6 text-center text-xs text-fg2">
            {t('일치하는 효과가 없습니다')}
            <button type="button" className="mt-2 block w-full text-accent" onClick={() => { setQuery(''); setCategory('all'); }}>
              {t('필터 초기화')}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
