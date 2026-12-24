// 전용 컨텍스트 메뉴 (브라우저 기본 메뉴 대체): 하위 메뉴 · 화면 안쪽 고정 · 방향키/Enter/Esc.
import { ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { T } from '../../state/i18n';
import { cx } from '../controls';

export interface MenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
  doubleClick?: boolean;
  disabled?: boolean;
  /** 앞에 구분선 */
  sep?: boolean;
  onSelect?: () => void;
  items?: MenuItem[];
}

interface ListProps {
  x: number;
  y: number;
  /** 오른쪽이 넘치면 이 x 에서 왼쪽으로 펼친다 (하위 메뉴) */
  flipX?: number;
  title?: string;
  items: MenuItem[];
  /** 메뉴 전체 닫기 */
  onDone: () => void;
  /** 이 (하위) 메뉴만 닫기 */
  onBack?: () => void;
  depth: number;
  /** 열릴 때 키보드 포커스를 가져간다 (마우스로 연 하위 메뉴는 false) */
  autoFocus: boolean;
}

const enabledIdx = (items: MenuItem[], from: number, dir: 1 | -1): number => {
  const n = items.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + dir * k + n * 2) % n;
    if (!items[i].disabled) return i;
  }
  return from;
};

function MenuList({ x, y, flipX, title, items, onDone, onBack, depth, autoFocus }: ListProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ i: number; x: number; y: number; flipX: number; focus: boolean } | null>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);

  // 화면 밖으로 나가지 않게 위치 보정
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = x;
    if (left + w > window.innerWidth - 8) left = flipX !== undefined ? flipX - w : window.innerWidth - w - 8;
    left = Math.max(8, left);
    const top = Math.max(8, Math.min(y, window.innerHeight - h - 8));
    setPos({ left, top, ready: true });
  }, [x, y, flipX]);

  // 보이게 된 뒤에 포커스 (visibility:hidden 상태에서는 focus 가 무시된다)
  useEffect(() => {
    if (!pos.ready || !autoFocus) return;
    ref.current?.focus({ preventScroll: true });
    if (depth > 0) setActive((a) => (a < 0 ? enabledIdx(items, -1, 1) : a));
  }, [pos.ready, autoFocus]);

  const openSub = (i: number, focus: boolean) => {
    const r = rows.current[i]?.getBoundingClientRect();
    if (!r) return;
    setSub({ i, x: r.right + 2, y: r.top - 5, flipX: r.left - 2, focus });
  };

  const pick = (i: number) => {
    const it = items[i];
    if (!it || it.disabled) return;
    if (it.items) {
      openSub(i, true);
      return;
    }
    onDone();
    it.onSelect?.();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    e.stopPropagation();
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => enabledIdx(items, a < 0 ? -1 : a, 1));
        setSub(null);
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => enabledIdx(items, a < 0 ? 0 : a, -1));
        setSub(null);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (active >= 0 && items[active]?.items) openSub(active, true);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        onBack?.();
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (active >= 0) pick(active);
        break;
      case 'Escape':
        e.preventDefault();
        if (onBack) onBack();
        else onDone();
        break;
      case 'Tab':
        e.preventDefault();
        break;
    }
  };

  const subItem = sub ? items[sub.i] : null;
  return (
    <>
      <div
        ref={ref}
        role="menu"
        tabIndex={-1}
        data-flow-menu=""
        aria-label={title ?? T('메뉴')}
        onKeyDown={onKey}
        className="kx-glass kx-pop fixed z-[80] min-w-[208px] max-w-[280px] rounded-lg p-1 outline-none"
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden', zIndex: 80 + depth, outline: 'none' }}
      >
        {title && <div className="kx-label px-2.5 pb-1 pt-1.5">{title}</div>}
        <div className="kx-scroll max-h-[min(70vh,520px)]">
          {items.map((it, i) => (
            <div key={it.key}>
              {it.sep && i > 0 && <i className="mx-1.5 my-1 block h-px bg-white/[0.08]" />}
              <button
                ref={(el) => {
                  rows.current[i] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-haspopup={it.items ? 'menu' : undefined}
                aria-expanded={it.items ? sub?.i === i : undefined}
                aria-disabled={it.disabled}
                data-menu-key={it.key}
                onPointerEnter={() => {
                  setActive(i);
                  if (it.items && !it.disabled) openSub(i, false);
                  else setSub(null);
                }}
                onMouseDown={it.doubleClick ? (e) => e.preventDefault() : undefined}
                onClick={(e) => { if (!it.doubleClick || !e.detail) pick(i); }}
                onDoubleClick={it.doubleClick ? () => pick(i) : undefined}
                className={cx(
                  'flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[12.5px] outline-none',
                  it.disabled ? 'text-fg3/60' : it.danger ? 'text-danger' : 'text-fg',
                  i === active && !it.disabled && 'bg-white/[0.08]',
                )}
              >
                <span className="grid w-4 shrink-0 place-items-center text-fg2">{it.icon}</span>
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint && <span className="font-mono text-[10px] text-fg3">{it.hint}</span>}
                {it.items && <ChevronRight size={13} className="text-fg3" />}
              </button>
            </div>
          ))}
        </div>
      </div>
      {sub && subItem?.items && (
        <MenuList
          key={subItem.key}
          x={sub.x}
          y={sub.y}
          flipX={sub.flipX}
          items={subItem.items}
          autoFocus={sub.focus}
          onDone={onDone}
          onBack={() => {
            setSub(null);
            ref.current?.focus({ preventScroll: true });
          }}
          depth={depth + 1}
        />
      )}
    </>
  );
}

/** 최상위 메뉴: 바깥 클릭·Esc 로 닫힌다 */
export function Menu({ x, y, title, items, onClose }: { x: number; y: number; title?: string; items: MenuItem[]; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[data-flow-menu]')) return;
      close.current();
    };
    const blur = () => close.current();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, []);
  return <MenuList x={x} y={y} title={title} items={items} onDone={onClose} depth={0} autoFocus />;
}
