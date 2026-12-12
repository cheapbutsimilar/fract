import { AudioLines, Maximize, Pause, Play, Plus, Shuffle, Sparkles, Upload } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT } from '../state/store';
import { fmtTime, inspire, MEDIA_ACCEPT, pickFiles } from './actions';
import { cx } from './controls';

function Item({
  icon,
  label,
  onClick,
  active,
  disabled,
  title,
}: {
  icon: ReactNode;
  label: string;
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
      title={title ?? label}
      aria-pressed={active}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-[12.5px] transition-colors',
        active ? 'bg-fg text-app' : 'text-fg2 hover:bg-white/[0.07] hover:text-fg',
        disabled && 'pointer-events-none opacity-35',
      )}
    >
      {icon}
      {label}
    </button>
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
  return <span ref={ref} className="w-[118px] shrink-0 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-fg3" />;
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
  const addShader = useStore((s) => s.addShader);
  return (
    <nav
      aria-label="Primary actions"
      className="kx-glass absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-xl p-1"
    >
      <Item icon={<Upload size={14} />} label="Upload" title={t('이미지 · 영상 · 오디오 업로드')} onClick={() => pickFiles(MEDIA_ACCEPT)} />
      <span className="kx-cta shrink-0">
        <Item icon={<Sparkles size={14} />} label="Inspire" title={t('샘플과 룩을 함께 바꾸기 (I)')} onClick={() => void inspire()} />
      </span>
      <Item icon={<Shuffle size={14} />} label="Shuffle" title={t('룩 · 시드 섞기 (S)')} disabled={!hasSource} onClick={shuffle} />
      {view === 'flow' && (
        <>
          <Item icon={<Plus size={14} />} label="Add node" title={t('셰이더 노드 추가')} onClick={() => addShader()} />
          <Item
            icon={<Maximize size={14} />}
            label="Fit"
            title={t('그래프 전체 보기')}
            onClick={() => window.dispatchEvent(new Event('fract:flow-fit'))}
          />
        </>
      )}
      <i className="mx-1 block h-5 w-px bg-white/10" />
      <button
        type="button"
        title={playing ? t('일시정지 (Space)') : t('재생 (Space)')}
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => ui({ playing: !playing })}
        className="grid h-9 w-9 place-items-center rounded-lg text-fg2 hover:bg-white/[0.07] hover:text-fg"
      >
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <Clock />
      <Item
        icon={<AudioLines size={14} />}
        label="Audio / Motion"
        title={t('타임라인 · 24밴드 EQ 패널 (A)')}
        active={timelineOpen}
        onClick={() => ui({ timelineOpen: !timelineOpen })}
      />
    </nav>
  );
}
