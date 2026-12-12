// 노드별 실시간 미니 프리뷰: 저해상도 2D 캔버스를 previewHub 에 등록한다.
// key = 파이프 노드 id(그 노드까지의 결과) | 'source' | 'out:<branchId>'
import { useEffect, useRef } from 'react';
import { previewHub } from '../../engine/preview';
import { T } from '../../state/i18n';
import { useStore } from '../../state/store';
import { cx } from '../controls';

/** 미니 프리뷰 내부 해상도 폭(px) — 표시 크기와 무관하게 가볍게 유지 */
const PREVIEW_W = 240;

export function MiniPreview({ k, className, dim }: { k: string; className?: string; dim?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const aspect = useStore((s) => (s.source ? s.source.w / Math.max(1, s.source.h) : 16 / 9));
  const hasSource = useStore((s) => !!s.source);
  const h = Math.max(40, Math.round(PREVIEW_W / Math.max(0.25, Math.min(4, aspect))));

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    return previewHub.attach(k, c);
  }, [k]);

  return (
    <div
      className={cx('relative w-full overflow-hidden bg-black', className)}
      style={{ aspectRatio: `${PREVIEW_W} / ${h}`, maxHeight: 200 }}
    >
      <canvas
        ref={ref}
        width={PREVIEW_W}
        height={h}
        data-preview={k}
        className={cx('absolute inset-0 h-full w-full object-contain transition-opacity', dim && 'opacity-40')}
      />
      {!hasSource && <span className="absolute inset-0 grid place-items-center text-[11px] text-fg3">{T('소스 없음')}</span>}
    </div>
  );
}
