import { Download, Power, Redo2, SquareSplitHorizontal, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { onFrame, runtime } from '../state/runtime';
import { useStore, useT, type View } from '../state/store';
import { BrandLogo } from './Brand';
import { cx, IconBtn } from './controls';
import { ExportPopover } from './ExportPopover';

const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

function Logo() {
  const showIntro = useStore((s) => s.showIntro);
  const t = useT();
  return (
    <button
      type="button"
      onClick={showIntro}
      title={t('인트로 다시 보기')}
      aria-label={t('FRACT — 인트로 다시 보기')}
      className="-mx-1.5 flex items-center rounded-md px-1.5 py-1 transition-colors hover:bg-s2"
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
    <span ref={ref} className="hidden font-mono text-[10.5px] tabular-nums text-fg3 lg:inline" title={t('렌더 루프 프레임레이트 / 프레임당 CPU 시간')}>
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
  const exportOpen = useStore((s) => s.exportOpen);
  const t = useT();
  const ui = useStore((s) => s.ui);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const closeExport = useCallback(() => ui({ exportOpen: false }), [ui]);

  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 1e-6);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? ZOOMS.length - 1 : i) + dir))];
    ui({ zoom: next });
  };

  return (
    <header className="relative z-40 flex h-12 shrink-0 items-center border-b border-line bg-app px-3.5">
      <div className="flex flex-1 items-center gap-5">
        <Logo />
        <div className="flex rounded-lg border border-line p-0.5" role="tablist" aria-label="Workspace">
          {(['studio', 'flow'] as View[]).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => ui({ view: v, cellMenu: null })}
              className={cx(
                'h-[26px] rounded-md px-3 text-[12px] capitalize transition-colors',
                view === v ? 'bg-s3 text-fg' : 'text-fg3 hover:text-fg2',
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1">
        <IconBtn title={t('축소')} onClick={() => step(-1)} disabled={view !== 'studio'}>
          <ZoomOut size={15} strokeWidth={1.7} />
        </IconBtn>
        <button
          type="button"
          title={t('화면 맞춤으로')}
          onClick={() => ui({ zoom: 1 })}
          className="h-7 w-[52px] rounded-md font-mono text-[11px] tabular-nums text-fg2 hover:bg-s2 hover:text-fg"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn title={t('확대')} onClick={() => step(1)} disabled={view !== 'studio'}>
          <ZoomIn size={15} strokeWidth={1.7} />
        </IconBtn>
        <i className="mx-2 block h-4 w-px bg-line2" />
        <IconBtn title={t('Before / After 비교 ( \\ )')} active={compare} onClick={() => ui({ compare: !compare })}>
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

      <div className="flex flex-1 items-center justify-end gap-3">
        <Fps />
        <LangToggle />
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
      {exportOpen && <ExportPopover onClose={closeExport} />}
    </header>
  );
}
