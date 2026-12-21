import { StillDuration } from './StillDuration';
import { Dices, Maximize, Pause, Play, Plus, Shuffle, Sparkles, Upload } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { fmtTime, inspire, MEDIA_ACCEPT, pickFiles } from './actions';
import { cx } from './controls';

function Item({
  icon,
  label,
  compact = '@max-[890px]:sr-only',
  onClick,
  active,
  disabled,
  title,
}: {
  icon: ReactNode;
  label: string;
  compact?: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={title ?? label}
      aria-pressed={active}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 @max-[480px]:px-2 text-[12.5px] transition-colors',
        active ? 'bg-fg text-app' : 'text-fg2 hover:bg-white/[0.07] hover:text-fg',
        disabled && 'pointer-events-none opacity-35',
      )}
    >
      {icon}
      <span className={compact}>{label}</span>
    </button>
  );
}

/** Audio / Motion 유도 — 은은하게 살아 움직이는 3줄 이퀄라이저. 패널이 닫혀 있을 때만 라임 도트가 아주 천천히 숨쉰다. */
function AudioPulse({ active }: { active: boolean }) {
  return (
    <span aria-hidden className="relative flex h-[13px] w-[14px] items-end justify-between">
      <i className="kx-eq-bar" />
      <i className="kx-eq-bar" style={{ animationDelay: '-0.7s' }} />
      <i className="kx-eq-bar" style={{ animationDelay: '-1.4s' }} />
      {!active && <i className="kx-eq-dot" />}
    </span>
  );
}

function Clock() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 4 !== 0 || !ref.current) return;
      ref.current.textContent = `${fmtTime(runtime.time)} / ${fmtTime(runtime.duration)}`;
    });
  }, []);
  return <span ref={ref} className="min-w-[19ch] shrink-0 px-2 text-center @max-[600px]:hidden whitespace-nowrap font-mono text-[10.5px] tabular-nums text-fg3" />;
}

/** 하단 플로팅 액션바 */
export function ActionBar() {
  const view = useStore((s) => s.view);
  const hasSource = useStore((s) => !!s.source);
  const playing = useStore((s) => s.playing);
  const timelineOpen = useStore((s) => s.timelineOpen);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const shuffle = useStore((s) => s.shuffle);
  const remix = useStore((s) => s.remix);

  return (
    <nav
      aria-label="Primary actions"
      className="kx-glass absolute bottom-4 left-1/2 z-30 flex w-max max-w-[calc(100%-16px)] -translate-x-1/2 overflow-x-auto items-center gap-1 @max-[480px]:gap-0 rounded-xl px-1.5 py-1"
    >
      <Item icon={<Upload size={14} />} label="Upload" title={t('이미지 · 영상 · 오디오 업로드')} onClick={() => pickFiles(MEDIA_ACCEPT)} />
      <span className="kx-cta shrink-0">
        <Item icon={<Sparkles size={14} />} label="Inspire" title={t('샘플과 룩을 함께 바꾸기 (I)')} onClick={() => void inspire()} />
      </span>
      <Item icon={<Shuffle size={14} />} label="Shuffle" title={t('현재 효과 설정 섞기 (Shift+S)')} disabled={!hasSource} onClick={shuffle} />
      <Item icon={<Dices size={15} />} label="Remix" title={t('효과 1~3개 조합하기 (Shift+R)')} disabled={!hasSource} onClick={remix} />
      {view === 'flow' && (
        <>
          <Item icon={<Plus size={14} />} label={t('노드')} title={t('메인 체인 끝에 노드 추가')} compact="@max-[970px]:sr-only" onClick={() => window.dispatchEvent(new Event('fract:insert-main'))} />
          <Item
            icon={<Maximize size={14} />}
            label="Fit"
            compact="@max-[970px]:sr-only"
            title={t('그래프 전체 보기')}
            onClick={() => window.dispatchEvent(new Event('fract:flow-fit'))}
          />
        </>
      )}
      <i className="mx-1 block h-5 w-px bg-white/10" />
      <button
        type="button"
        title={playing ? t('일시정지 (K)') : t('재생 (K)')}
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => ui({ playing: !playing })}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-fg2 hover:bg-white/[0.07] hover:text-fg"
      >
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <div className="flex shrink-0 items-center gap-2 pr-1">
        <Clock />
        <StillDuration />
      </div>
      <i className="mx-1 block h-5 w-px shrink-0 bg-white/10" />
      <Item
        icon={<AudioPulse active={timelineOpen} />}
        label="Audio / Motion"
        compact="@max-[690px]:sr-only"
        title={t('타임라인 · 24밴드 EQ 패널 (A)')}
        active={timelineOpen}
        onClick={() => ui({ timelineOpen: !timelineOpen })}
      />
    </nav>
  );
}
