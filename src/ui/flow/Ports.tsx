// 포트: 이미지 입력/출력(카드 헤더 좌우), 신호 출력(Audio·TrackingHUD), 모듈레이션 입력.
// 포인터 처리는 FlowCanvas 가 data-port 속성으로 일괄 판정한다.
import { useEffect, useRef } from 'react';
import { engine } from '../../engine/engine';
import { onFrame } from '../../state/runtime';
import { T } from '../../state/i18n';
import type { ModSource } from '../../state/types';
import { cx } from '../controls';
import { SIG_COLOR } from './constants';
import { anchorIn, anchorMod, anchorOut, anchorSig } from './graphModel';

/** 이미지 포트 — side: in = 왼쪽 가장자리, out = 오른쪽 가장자리 */
export function ImagePort({ node, side, title }: { node: string; side: 'in' | 'out'; title?: string }) {
  return (
    <span
      data-port={side}
      data-port-node={node}
      data-anchor={side === 'in' ? anchorIn(node) : anchorOut(node)}
      title={title ?? (side === 'in' ? T('이미지 입력 — 출력 포트를 여기로 끌어 연결') : T('이미지 출력 — 끌어서 다른 노드 입력에 연결'))}
      className={cx(
        'group/port absolute top-[22px] z-10 grid h-5 w-5 -translate-y-1/2 cursor-crosshair place-items-center',
        side === 'in' ? '-left-[10px]' : '-right-[10px]',
      )}
    >
      <i className="pointer-events-none block h-[10px] w-[10px] rounded-[3px] border border-white/60 bg-app transition-colors group-hover/port:border-accent group-hover/port:bg-accent" />
    </span>
  );
}

/** 신호 출력 포트 + 실시간 미터 (DOM ref 로만 갱신) */
export function SignalPort({ node, src, label }: { node: string; src: ModSource; label: string }) {
  const bar = useRef<HTMLElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = -1;
    return onFrame(() => {
      const v = Math.max(0, Math.min(1, engine.signals[src] ?? 0));
      if (Math.abs(v - last) < 0.004) return;
      last = v;
      if (bar.current) bar.current.style.transform = `scaleX(${v.toFixed(3)})`;
      if (num.current) num.current.textContent = v.toFixed(2);
    });
  }, [src]);
  const color = SIG_COLOR[src];
  return (
    <div className="relative flex h-7 items-center gap-2 pl-3 pr-5">
      <span className="w-[54px] shrink-0 font-mono text-[10px] uppercase tracking-wide text-fg2">{label}</span>
      <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/10">
        <i ref={bar} className="block h-full w-full origin-left" style={{ background: color, transform: 'scaleX(0)' }} />
      </div>
      <span ref={num} className="w-7 text-right font-mono text-[9.5px] tabular-nums text-fg3">
        0.00
      </span>
      <span
        data-port="sig"
        data-port-node={node}
        data-sig={src}
        data-anchor={anchorSig(node, src)}
        title={T('{a} 신호 — 다른 노드 카드로 끌어 파라미터에 연결').replace('{a}', label)}
        className="group/port absolute -right-[10px] top-1/2 z-10 grid h-5 w-5 -translate-y-1/2 cursor-crosshair place-items-center"
      >
        <i
          className="pointer-events-none block h-[10px] w-[10px] rounded-full border-2 bg-app transition-transform group-hover/port:scale-125"
          style={{ borderColor: color }}
        />
      </span>
    </div>
  );
}

/** 모듈레이션 입력 표시점 (카드 왼쪽 가장자리) */
export function ModInlet({ node }: { node: string }) {
  return (
    <span
      data-anchor={anchorMod(node)}
      className="pointer-events-none absolute -left-[5px] top-[14px] block h-[10px] w-[10px] rounded-full border-2 border-white/40 bg-app"
    />
  );
}
