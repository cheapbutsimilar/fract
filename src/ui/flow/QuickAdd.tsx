// 퀵 노드 추가 팝업: 커서 위치에 검색창 + 카테고리별 결과, 방향키/Enter 로 선택.
import { Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NewNodeSpec } from '../../state/graph';
import { useT } from '../../state/store';
import { cx } from '../controls';
import { searchCatalog, type CatalogEntry } from './nodeCatalog';

export function QuickAdd({
  x,
  y,
  title,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  title?: string;
  onPick: (spec: NewNodeSpec) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const t = useT();
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  const groups = useMemo(() => searchCatalog(q), [q]);
  const flat = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
      ready: true,
    });
  }, [x, y]);

  // 보이게 된 뒤에 검색창 포커스
  useEffect(() => {
    if (pos.ready) input.current?.focus({ preventScroll: true });
  }, [pos.ready]);

  useEffect(() => setActive(0), [q]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-qa-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[data-flow-menu]')) return;
      close.current();
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, []);

  const choose = (e: CatalogEntry | undefined) => {
    if (!e) return;
    onClose();
    onPick(e.spec);
  };

  let idx = -1;
  return (
    <div
      ref={box}
      data-flow-menu=""
      role="dialog"
      aria-label={t('노드 빠르게 추가')}
      className="kx-glass kx-pop fixed z-[85] flex w-[300px] flex-col rounded-xl p-1.5"
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
    >
      <label className="flex h-10 shrink-0 items-center gap-2.5 rounded-lg border border-line2 bg-s2 px-3 focus-within:border-accent/40">
        <Search size={14} className="shrink-0 text-fg3" />
        <input
          ref={input}
          value={q}
          placeholder={title ?? t('노드 검색 (ascii, glow, dither…)')}
          aria-label={t('노드 검색')}
          spellCheck={false}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(flat.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(flat[active]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          className="min-w-0 flex-1 bg-transparent px-0.5 text-[12.5px] leading-5 text-fg outline-none! shadow-none! placeholder:text-fg3"
        />
      </label>
      <div ref={list} className="kx-scroll mt-1 max-h-[min(340px,calc(100dvh-112px))]" role="listbox" aria-label={t('노드 목록')}>
        {!flat.length && <div className="px-3 py-4 text-center text-[12px] text-fg3">{t('일치하는 노드가 없습니다')}</div>}
        {groups.map((g) => (
          <div key={g.id} className="pb-1">
            <div className="kx-label px-3 pb-1.5 pt-2.5">{g.label}</div>
            {g.entries.map((e) => {
              idx++;
              const i = idx;
              return (
                <button
                  key={e.key}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  data-qa-idx={i}
                  data-qa-key={e.key}
                  onPointerEnter={() => setActive(i)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => event.detail === 0 ? choose(e) : setActive(i)}
                  onDoubleClick={() => choose(e)}
                  className={cx('flex w-full flex-col rounded-md px-2.5 py-1.5 text-left', i === active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]')}
                >
                  <span className="text-[12.5px] text-fg">{e.label}</span>
                  {e.blurb && <span className="truncate text-[11px] text-fg3">{e.blurb}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 pb-1 pt-2 font-mono text-[9.5px] text-fg3">
        <span>{t('↑↓ 이동 · ENTER 추가 · ESC 닫기')}</span>
        <span>{flat.length}</span>
      </div>
    </div>
  );
}
