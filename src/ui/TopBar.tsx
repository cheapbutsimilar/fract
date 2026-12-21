import { Images, Download, HelpCircle, MonitorPlay, Power, Redo2, SquareSplitHorizontal, Undo2, Workflow, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT, type View } from '../state/store';
import { LibraryControls } from './LibraryControls';
import { BrandLogo } from './Brand';
import { cx, IconBtn } from './controls';
import { ExportPopover } from './ExportPopover';
import { ConsoleModeIcon, useMcpStatus } from './ConsoleView';

const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

interface ModeSpec {
  id: View;
  label: string;
  icon: ReactNode;
  title: string;
  shortcut: string;
}

/** 상단 모드 탭 — 로고 옆에서 지금 어디에 있는지 한눈에 보이도록 아이콘·라벨·액티브 포인트를 함께 둔다 */
function ModeTabs() {
  const view = useStore((s) => s.view);
  const ui = useStore((s) => s.ui);
  const t = useT();
  const mcp = useMcpStatus();
  const modes: ModeSpec[] = [
    { id: 'studio', label: 'Studio', icon: <MonitorPlay size={15} strokeWidth={1.8} />, title: t('Studio — 캔버스에서 직접 편집'), shortcut: '1' },
    { id: 'flow', label: 'Flow', icon: <Workflow size={15} strokeWidth={1.8} />, title: t('Flow — 노드 그래프로 조립'), shortcut: '2' },
    { id: 'media', label: t('미디어'), icon: <Images size={15} />, title: t('미디어 라이브러리'), shortcut: '4' },
    { id: 'console', label: 'MCP', icon: <ConsoleModeIcon size={15} />, title: t('MCP — 로컬 fract-mcp 연결과 호출 로그'), shortcut: '3' },
  ];
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line bg-s1/80 p-1" role="tablist" aria-label="Workspace">
      {modes.map((m) => {
        const active = view === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-mode={m.id}
            aria-keyshortcuts={m.shortcut}
            title={`${m.title} · ${m.shortcut}`}
            onClick={() => ui({ view: m.id })}
            className={cx(
              'group relative inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-2 rounded-lg px-3.5 max-[900px]:gap-1 max-[900px]:px-2 max-[440px]:px-1.5 max-[375px]:text-[11px] text-[12.5px] font-medium tracking-[-0.01em] transition-[background-color,color,box-shadow] duration-150',
              active
                ? 'bg-s3 text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_0_0_1px_rgba(215,255,62,0.3),0_10px_22px_-14px_rgba(215,255,62,0.6)]'
                : 'text-fg3 hover:bg-s2 hover:text-fg2',
            )}
          >
            <span className={cx('transition-colors max-[420px]:hidden', active ? 'text-accent' : 'text-fg3 group-hover:text-fg2')}>{m.icon}</span>
            <span>{m.label}</span>
            {m.id === 'console' && mcp === 'connected' && (
              <i aria-hidden className="ml-0.5 block h-[5px] w-[5px] rounded-full bg-[#5ee08a] shadow-[0_0_6px_#5ee08a]" />
            )}
            <span
              aria-hidden
              className={cx(
                'pointer-events-none absolute inset-x-2.5 -bottom-[3px] h-[2px] rounded-full bg-accent transition-opacity duration-150',
                active ? 'opacity-90' : 'opacity-0',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

function Logo() {
  const showIntro = useStore((s) => s.showIntro);
  const t = useT();
  return (
    <button
      type="button"
      onClick={showIntro}
      title={t('인트로 다시 보기')}
      aria-label={t('FRACT — 인트로 다시 보기')}
      className="-mx-1.5 flex shrink-0 items-center max-sm:[&_img]:!h-5 rounded-md px-1.5 py-1 transition-colors hover:bg-s2"
    >
      <BrandLogo height={26} className="-my-0.5" />
    </button>
  );
}

function Fps() {
  const ref = useRef<HTMLSpanElement>(null);
  const t = useT();
  useEffect(() => {
    let n = 0;
    return onFrame(() => {
      if (++n % 20 !== 0 || !ref.current) return;
      ref.current.textContent = `${Math.round(runtime.fps)} FPS · ${runtime.frameMs.toFixed(1)} ms`;
    });
  }, []);
  return (
    <span ref={ref} className="hidden font-mono text-[10.5px] tabular-nums text-fg3 xl:inline" title={t('렌더 루프 프레임레이트 / 프레임당 CPU 시간')}>
      — FPS
    </span>
  );
}

/** EN / KO 언어 토글 — 선택은 localStorage 에 남는다 */
function LangToggle() {
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  const t = useT();
  return (
    <div className="flex rounded-lg border border-line p-0.5" role="group" aria-label={t('언어 · Language')}>
      {(['en', 'ko'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          data-lang={l}
          onClick={() => setLang(l)}
          className={cx(
            'h-[22px] rounded-[5px] px-2 font-mono text-[10.5px] uppercase tracking-[0.04em] transition-colors',
            lang === l ? 'bg-s3 text-fg' : 'text-fg3 hover:text-fg2',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function TopBar() {
  const view = useStore((s) => s.view);
  const zoom = useStore((s) => s.zoom);
  const compare = useStore((s) => s.compare);
  const bypass = useStore((s) => s.bypass);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const sourceId = useStore((s) => s.source?.id);
  const exportOpen = useStore((s) => s.exportOpen);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const closeExport = useCallback(() => ui({ exportOpen: false }), [ui]);
  const helpOpen = useStore((s) => s.helpOpen);

  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 1e-6);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + dir))];
    ui({ zoom: next });
  };

  return (
    <header className="relative z-40 flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 border-b border-line bg-app px-3.5 max-sm:px-2 max-lg:pb-1">
      <div className="flex h-[47px] flex-1 items-center gap-5 max-[780px]:justify-between max-[780px]:gap-1 max-[780px]:basis-full">
        <div className="max-[370px]:hidden"><Logo /></div>
        <ModeTabs />
      </div>

      <div className="flex items-center gap-1 max-[1220px]:order-last max-[1220px]:basis-full max-[1220px]:justify-center max-sm:gap-0">
        <IconBtn title={t('축소')} onClick={() => step(-1)} disabled={view !== 'studio'}>
          <ZoomOut size={15} strokeWidth={1.7} />
        </IconBtn>
        <button
          type="button"
          title={t('화면 맞춤으로')}
          disabled={view !== 'studio'}
          onClick={() => ui({ zoom: 1 })}
          className="h-7 w-[52px] rounded-md font-mono text-[11px] tabular-nums text-fg2 hover:bg-s2 hover:text-fg"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn title={t('확대')} onClick={() => step(1)} disabled={view !== 'studio'}>
          <ZoomIn size={15} strokeWidth={1.7} />
        </IconBtn>
        <i className="mx-2 block h-4 w-px bg-line2" />
        <IconBtn title={t('분할 비교 · Space를 누르면 원본 보기')} active={compare} disabled={!sourceId || view === 'media' || view === 'console'} onClick={() => ui({ compare: !compare, bypass: false })}>
          <SquareSplitHorizontal size={15} strokeWidth={1.7} className={compare ? 'text-accent' : undefined} />
        </IconBtn>
        <button
          type="button"
          data-bypass-btn=""
          aria-pressed={bypass}
          title={t('전체 효과 켜기/끄기 (B)')}
          onClick={() => ui({ bypass: !bypass })}
          className={cx(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition-colors',
            bypass ? 'bg-danger/15 text-danger hover:bg-danger/25' : 'text-fg2 hover:bg-s2 hover:text-fg',
          )}
        >
          <Power size={13} strokeWidth={2} />
          <span className="font-mono tracking-[0.04em]">{bypass ? 'OFF' : 'ON'}</span>
        </button>
        <i className="mx-2 block h-4 w-px bg-line2" />
        <IconBtn title={t('실행 취소 (Ctrl+Z)')} onClick={undo} disabled={!canUndo}>
          <Undo2 size={15} strokeWidth={1.7} />
        </IconBtn>
        <IconBtn title={t('다시 실행 (Ctrl+Shift+Z)')} onClick={redo} disabled={!canRedo}>
          <Redo2 size={15} strokeWidth={1.7} />
        </IconBtn>
      </div>

      <div className="flex flex-1 items-center justify-end gap-2 max-[780px]:basis-full max-[780px]:justify-between max-[780px]:py-1">
        <Fps />
        <IconBtn
          title={t('단축키 안내 ( ? )')}
          active={helpOpen}
          onClick={() => ui({ helpOpen: !helpOpen })}
          className="border border-line"
        >
          <HelpCircle size={15} strokeWidth={1.7} />
        </IconBtn>
        <LangToggle />
        <LibraryControls />
        <button
          type="button"
          data-export-btn
          aria-haspopup="dialog"
          aria-expanded={exportOpen}
          onClick={() => ui({ exportOpen: !exportOpen })}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[12.5px] font-medium text-accent-ink transition hover:brightness-110"
        >
          <Download size={14} strokeWidth={2} />
          Export
        </button>
      </div>
      {exportOpen && <ExportPopover key={sourceId} onClose={closeExport} />}
    </header>
  );
}
