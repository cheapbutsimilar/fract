import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { engine } from '../engine/engine';
import { exportImage, exportMp4, exportSvg, imageSize, mp4Supported } from '../engine/export';
import { runtime } from '../state/runtime';
import { useStore } from '../state/store';
import { Btn, cx, Segmented } from './controls';

type Format = 'png' | 'jpg' | 'svg' | 'mp4';

let abort: AbortController | null = null;
export const cancelExport = (): void => abort?.abort();

export function ExportPopover({ onClose }: { onClose: () => void }) {
  const source = useStore((s) => s.source);
  const audio = useStore((s) => s.audio);
  const loopSec = useStore((s) => s.doc.reactive.loopSec);
  const [format, setFormat] = useState<Format>('png');
  const [scale, setScale] = useState(2);
  const [side, setSide] = useState(1080);
  const defaultSeconds = source?.kind === 'video' ? Math.min(60, source.duration) : audio ? Math.min(30, audio.duration) : loopSec;
  const [seconds, setSeconds] = useState(Number(defaultSeconds.toFixed(2)));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-export-btn]')) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const st = useStore.getState();
  const size = source ? imageSize(scale) : { w: 0, h: 0 };
  const mp4k = source ? Math.min(1, side / Math.max(source.w, source.h)) : 1;
  const mp4W = source ? Math.round((source.w * mp4k) / 2) * 2 : 0;
  const mp4H = source ? Math.round((source.h * mp4k) / 2) * 2 : 0;

  const run = async () => {
    if (!source) return;
    onClose();
    try {
      if (format === 'png' || format === 'jpg') {
        st.ui({ busy: { label: `${format.toUpperCase()} 렌더링`, progress: 0.5 } });
        await exportImage(format, scale);
      } else if (format === 'svg') {
        st.ui({ busy: { label: 'SVG 벡터화', progress: 0.5 } });
        await exportSvg();
      } else {
        abort = new AbortController();
        st.ui({ busy: { label: 'MP4 준비', progress: 0 } });
        const res = await exportMp4({
          seconds: Math.max(0.5, Math.min(180, seconds)),
          maxSide: side,
          signal: abort.signal,
          onProgress: (p, label) => useStore.getState().ui({ busy: { label: `MP4 · ${label}`, progress: p } }),
        });
        st.notify(
          `MP4 저장 완료 · ${res.width}×${res.height} · ${res.frames}프레임 @ ${res.fps}fps${res.hasAudio ? ' · 오디오 포함' : ''}`,
        );
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') st.notify('내보내기를 취소했습니다');
      else {
        console.error(e);
        st.notify(`내보내기 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
    } finally {
      abort = null;
      useStore.getState().ui({ busy: null });
    }
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Export"
      className="kx-pop absolute right-3 top-[52px] z-50 w-[264px] rounded-xl border border-line2 bg-s1 p-4 shadow-[0_18px_50px_rgb(0_0_0/0.65)]"
    >
      <div className="mb-3.5 text-[13px] font-medium">Export</div>
      <div className="kx-label mb-2">Format</div>
      <div className="grid grid-cols-4 gap-1">
        {(['png', 'jpg', 'svg', 'mp4'] as Format[]).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFormat(f)}
            className={cx(
              'h-8 rounded-md border font-mono text-[11px] uppercase transition-colors',
              f === format ? 'border-fg bg-fg text-app' : 'border-line text-fg2 hover:border-line2 hover:text-fg',
            )}
          >
            {f}
          </button>
        ))}
      </div>

      {(format === 'png' || format === 'jpg') && (
        <>
          <div className="kx-label mb-2 mt-4">Resolution</div>
          <Segmented<number>
            value={scale}
            onChange={setScale}
            options={[
              { value: 1, label: '1×' },
              { value: 2, label: '2×' },
              { value: 4, label: '4×' },
            ]}
          />
          <p className="mt-2 font-mono text-[10.5px] text-fg3">
            {size.w} × {size.h} px{source && size.w < source.w * scale ? ' · GPU 한계로 축소' : ''}
          </p>
        </>
      )}

      {format === 'svg' && (
        <p className="mt-4 text-[11.5px] leading-relaxed text-fg3">
          편집 가능한 벡터 — <b className="font-medium text-fg2">그리드선 · 타이포 · 슬라이스</b>가 각각 그룹으로 분리됩니다. 스트레치 슬라이스는
          그라디언트 사각형으로, 셰이더 결과는 별도 래스터 레이어로 들어갑니다.
        </p>
      )}

      {format === 'mp4' && (
        <>
          <div className="kx-label mb-2 mt-4">Resolution</div>
          <Segmented<number>
            value={side}
            onChange={setSide}
            options={[
              { value: 720, label: '720' },
              { value: 1080, label: '1080' },
              { value: 1920, label: '1920' },
              { value: 3840, label: 'Source' },
            ]}
          />
          <p className="mt-2 font-mono text-[10.5px] text-fg3">
            {mp4W} × {mp4H} px · 60 fps
          </p>
          <label className="mt-3 flex items-center justify-between">
            <span className="text-[12px] text-fg2">길이 (초)</span>
            <input
              type="number"
              min={0.5}
              max={180}
              step={0.5}
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
              className="h-7 w-20 rounded-md border border-line bg-s2 px-2 text-right font-mono text-[11.5px] text-fg outline-none select-text focus:border-line2"
            />
          </label>
          <p className="mt-2 text-[11.5px] leading-relaxed text-fg3">
            오프스크린에서 한 프레임씩 순차 렌더 → WebCodecs 인코딩. 화면 녹화가 아니라서 프레임 드랍이 없습니다.
            {audio ? ' 오디오 트랙을 합성합니다.' : ''}
            {!mp4Supported() && ' ⚠ 이 브라우저는 WebCodecs 를 지원하지 않습니다.'}
          </p>
        </>
      )}

      <Btn
        variant="accent"
        className="mt-4 h-9 w-full text-[12.5px]"
        disabled={!source || (format === 'mp4' && !mp4Supported())}
        onClick={() => void run()}
      >
        <Download size={14} />
        Export {format.toUpperCase()}
      </Btn>
      {!source && <p className="mt-2 text-center text-[11px] text-fg3">먼저 이미지나 영상을 불러오세요</p>}
    </div>
  );
}

export function BusyOverlay() {
  const busy = useStore((s) => s.busy);
  if (!busy) return null;
  const isMp4 = busy.label.startsWith('MP4');
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/70 backdrop-blur-sm" role="alertdialog" aria-label="Exporting">
      <div className="w-[320px] rounded-xl border border-line2 bg-s1 p-5">
        <div className="kx-label mb-2">Exporting</div>
        <div className="mb-3 text-[13px] text-fg">{busy.label}</div>
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
          <i className="block h-full origin-left bg-accent transition-transform duration-150" style={{ transform: `scaleX(${busy.progress})` }} />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="font-mono text-[10.5px] text-fg3">{Math.round(busy.progress * 100)}%</span>
          {isMp4 && (
            <Btn onClick={cancelExport} className="h-6 px-2 text-[11px]">
              취소
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}

// 검증/자동화용 훅: 콘솔에서 내보내기 파이프라인을 직접 호출할 수 있게 노출한다.
declare global {
  interface Window {
    __knetic?: { engine: typeof engine; runtime: typeof runtime; store: typeof useStore };
  }
}
if (typeof window !== 'undefined') window.__knetic = { engine, runtime, store: useStore };
