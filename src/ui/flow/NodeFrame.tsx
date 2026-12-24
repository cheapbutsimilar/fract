// 카드 공통 프레임: 월드 좌표에 놓이는 래퍼 + 헤더. 카드는 어디를 잡아도 움직이고(FlowCanvas 가 판정),
// 좌표는 transform 으로만 바뀐다.
import { MoreHorizontal } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { T } from '../../state/i18n';
import { cx } from '../controls';
import { CARD_W, type VKind } from './constants';
import { useFlow } from './controller';

export function NodeFrame({
  id,
  kind,
  x,
  y,
  selected,
  dim,
  tag,
  title,
  chip,
  chipColor,
  headerRight,
  ports,
  children,
}: {
  id: string;
  kind: VKind;
  x: number;
  y: number;
  selected?: boolean;
  dim?: boolean;
  tag: ReactNode;
  title: ReactNode;
  chip?: string;
  chipColor?: string;
  headerRight?: ReactNode;
  /** 헤더 높이 기준으로 놓이는 포트들 */
  ports?: ReactNode;
  children?: ReactNode;
}) {
  const ctl = useFlow();
  const ref = useCallback((el: HTMLDivElement | null) => ctl.register(id, kind, el), [ctl, id, kind]);
  return (
    <div
      ref={ref}
      data-node-id={id}
      data-node-kind={kind}
      data-selected={selected || undefined}
      data-x={x}
      data-y={y}
      className="absolute left-0 top-0"
      style={{ transform: `translate(${x}px, ${y}px)`, width: CARD_W[kind], zIndex: selected ? 4 : undefined }}
    >
      <div
        className={cx(
          'relative rounded-xl border bg-s1 shadow-[0_10px_30px_rgba(0,0,0,0.45)] transition-[box-shadow,border-color]',
          selected ? 'border-accent/80 shadow-[0_0_0_1px_#d7ff3e,0_10px_30px_rgba(0,0,0,0.45)]' : 'border-line2',
        )}
      >
        <div
          data-drag-handle=""
          className={cx(
            'flex h-11 cursor-grab items-center gap-1.5 rounded-t-xl border-b border-line px-2 active:cursor-grabbing',
            selected ? 'bg-s2' : 'bg-s1',
          )}
        >
          {tag}
          <span title={typeof title === 'string' ? title : undefined} className={cx('min-w-0 flex-1 truncate text-[12.5px]', dim ? 'text-fg3 line-through decoration-white/30' : 'text-fg')}>{title}</span>
          {chip && (
            <span
              className="shrink-0 rounded-[4px] border px-1.5 py-[1px] font-mono text-[9px] tracking-wide"
              style={{ borderColor: chipColor ?? 'rgba(255,255,255,0.13)', color: chipColor ?? 'rgba(244,244,245,0.5)' }}
            >
              {chip}
            </span>
          )}
          {headerRight}
          <button
            type="button"
            title={T('노드 메뉴')}
            aria-label={T('노드 메뉴')}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              ctl.openNodeMenu(id, r.left, r.bottom + 4);
            }}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-fg3 hover:bg-s3 hover:text-fg"
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
        <div className={cx('rounded-b-xl', dim && 'opacity-60')}>{children}</div>
        {ports}
      </div>
    </div>
  );
}
