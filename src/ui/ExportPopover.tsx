import { StillDuration } from './StillDuration';
import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { engine } from '../engine/engine';
import {
  exportAscii,
  exportImage,
  exportMp4,
  exportSvg,
  guessAudioCodec,
  imageSize,
  mp4Size,
  mp4Supported,
  opusCompatWarning,
  resolveFps,
} from '../engine/export';
import { tf } from '../state/i18n';
import { runtime } from '../state/runtime';
import { useStore, useT, type ExportFps, type ExportFormat } from '../state/store';
import { Btn, cx, Segmented, Toggle } from './controls';

let abort: AbortController | null = null;
export const cancelExport = (): void => abort?.abort();

const FORMATS: ExportFormat[] = ['png', 'jpg', 'svg', 'mp4', 'webm'];

/** 숫자 입력: 표시 문자열을 그대로 보관해 "01.5" 같은 선행 0 이 생기지 않게 한다 */
function LengthField({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const t = useT();
  const [text, setText] = useState(String(value));
  const commit = (raw: string): void => {
    const n = Number(raw);
    const next = Number.isFinite(n) && raw.trim() !== '' ? Math.max(0.5, Math.min(180, n)) : value;
    setText(String(next));
    onCommit(next);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={t('길이 (초)')}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit((e.target as HTMLInputElement).value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className="h-7 w-20 rounded-md border border-line bg-s2 px-2 text-right font-mono text-[11.5px] text-fg outline-none select-text focus:border-line2"
    />
  );
}

export function ExportPopover({ onClose }: { onClose: () => void }) {
  const source = useStore((s) => s.source);
  const audio = useStore((s) => s.audio);
  const stillSeconds = useStore((s) => s.stillSeconds);
  const exp = useStore((s) => s.exp);
  const bypass = useStore((s) => s.bypass);
  const t = useT();
  // 엔진이 갱신하는 값은 스토어로 구독해야 패널이 열린 채로도 표기가 따라온다
  const srcFps = useStore((s) => s.srcFps);
  const videoAudio = useStore((s) => s.videoAudio);
  const setExp = useStore((s) => s.setExp);
  const { format, scale, side, fps: fpsChoice } = exp;
  const ascii = useStore(s => s.sources.mode === 'ascii3d');
  const generated = source?.kind === 'procedural';
  const video = format === 'mp4' || format === 'webm';
  const webm = format === 'webm';
  const defaultSeconds = source?.kind === 'video' ? Math.min(60, source.duration) : stillSeconds;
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
  const mp4 = source ? mp4Size(side) : { w: 0, h: 0 };
  const fpsValue = resolveFps(fpsChoice, srcFps);
  // 내보낼 오디오 소스: 업로드한 MP3/WAV → 없으면 영상 자체 트랙
  const audioSource = audio ? audio.name : videoAudio ? (source?.name ?? t('영상 오디오')) : null;

  // 이 브라우저가 실제로 쓸 오디오 코덱을 미리 확인해 Opus 폴백이면 내보내기 전에 경고한다
  const [audioCodec, setAudioCodec] = useState<'aac' | 'opus' | null | undefined>(undefined);
  useEffect(() => {
    if (!video || !audioSource) return;
    const buf = engine.audio.buffer ?? engine.audio.videoBuffer;
    if (!buf) return;
    let alive = true;
    void guessAudioCodec(buf.sampleRate, buf.numberOfChannels, webm).then((c) => {
      if (alive) setAudioCodec(c);
    });
    return () => {
      alive = false;
    };
  }, [video, webm, audioSource]);

  const run = async () => {
    if (!source) return;
    onClose();
    try {
      if (format === 'png' || format === 'jpg') {
        st.ui({ busy: { label: `${format.toUpperCase()} ${t('렌더링')}`, progress: 0.5 } });
        await exportImage(format, scale, ascii && exp.transparent);
      } else if (format === 'svg') {
        st.ui({ busy: { label: t('SVG 벡터화'), progress: 0.5 } });
        await exportSvg();
      } else {
        abort = new AbortController();
        st.ui({ busy: { label: t('MP4 준비').replace('MP4', format.toUpperCase()), progress: 0 } });
        const res = await exportMp4({
          format,
          seconds: generated ? source.duration : source.kind === 'image' ? useStore.getState().stillSeconds : seconds,
          maxSide: side,
          fps: fpsValue,
          signal: abort.signal,
          onProgress: (p, label) => useStore.getState().ui({ busy: { label: `${format.toUpperCase()} · ${label}`, progress: p } }),
        });
        st.notify(
          tf('MP4 저장 완료 · {w}×{h} · {n}프레임 @ {fps}fps · {audio}', {
            w: res.width,
            h: res.height,
            n: res.frames,
            fps: res.fps,
            audio: res.hasAudio
              ? tf('오디오 포함({codec})', { codec: res.audioCodec === 'opus' ? 'Opus' : 'AAC' })
              : audioSource
                ? t('무음 · 이 브라우저에서 오디오 인코딩 불가')
                : t('무음(오디오 트랙 없음)'),
          }).replace('MP4', format.toUpperCase()) + (res.compatWarning ? ` · ⚠ ${res.compatWarning}` : ''),
        );
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') st.notify(t('내보내기를 취소했습니다'));
      else {
        console.error(e);
        st.notify(tf('내보내기 실패: {e}', { e: e instanceof Error ? e.message : String(e) }));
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
      className="kx-pop absolute right-3 top-[calc(100%+4px)] z-50 max-h-[calc(100dvh-100%-12px)] w-[272px] overflow-y-auto rounded-xl border border-line2 bg-s1 p-4 shadow-[0_18px_50px_rgb(0_0_0/0.65)]"
    >
      <div className="mb-3.5 text-[13px] font-medium">Export</div>
      <div className="kx-label mb-2">Format</div>
      <div className="grid grid-cols-5 gap-1">
        {FORMATS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setExp({ format: f })}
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
            onChange={(v) => setExp({ scale: v })}
            options={[
              { value: 1, label: '1×' },
              { value: 2, label: '2×' },
              { value: 4, label: '4×' },
            ]}
          />
          <p className="mt-2 font-mono text-[10.5px] text-fg3">
            {size.w} × {size.h} px{source && size.w < source.w * scale ? t(' · GPU 한계로 축소') : ''}
          </p>
        </>
      )}

      {format === 'svg' && (
        <p className="mt-4 text-[11.5px] leading-relaxed text-fg3">
          {t(
            '편집 가능한 벡터 — 그리드선 · 타이포 · 슬라이스가 각각 그룹으로 분리됩니다. 스트레치 슬라이스는 그라디언트 사각형으로, 셰이더 결과는 별도 래스터 레이어로 들어갑니다.',
          )}
        </p>
      )}

      {video && (
        <>
          <div className="kx-label mb-2 mt-4">Resolution</div>
          <Segmented<number>
            value={side}
            onChange={(v) => setExp({ side: v })}
            options={[
              { value: 720, label: '720' },
              { value: 1080, label: '1080' },
              { value: 1920, label: '1920' },
              { value: 3840, label: 'Source' },
            ]}
          />
          <div className="kx-label mb-2 mt-4">Frame Rate</div>
          <Segmented<ExportFps>
            value={fpsChoice}
            onChange={(v) => setExp({ fps: v })}
            options={[
              { value: 'source', label: 'Source' },
              { value: 24, label: '24' },
              { value: 30, label: '30' },
              { value: 60, label: '60' },
            ]}
          />
          <p className="mt-2 font-mono text-[10.5px] text-fg3">
            {mp4.w} × {mp4.h} px · {fpsValue} fps
            {fpsChoice === 'source'
              ? srcFps
                ? tf(' · 소스 {fps} fps', { fps: Number.isInteger(srcFps) ? srcFps : srcFps.toFixed(3) })
                : source?.kind === 'video'
                  ? t(' · 소스 FPS 미측정(재생하면 측정)')
                  : ''
              : ''}
          </p>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[12px] text-fg2">{t('길이 (초)')}</span>
            {generated ? <span>{source.duration}s</span> : source?.kind === 'image' ? <StillDuration /> : <LengthField value={seconds} onCommit={setSeconds} />}
          </div>
          <div className="mt-3 rounded-md bg-s2 px-2.5 py-2">
            <div className="kx-label mb-1">Audio</div>
            <p className={cx('text-[11.5px] leading-snug', audioSource ? 'text-fg2' : 'text-fg3')}>
              {audioSource ? tf('오디오 포함 · {name}', { name: audioSource }) : t('무음 · 오디오 트랙이 없습니다')}
            </p>
            {audioSource && !webm && audioCodec === 'opus' && (
              <p className="mt-1 text-[10.5px] leading-snug text-amber-300/90">
                {t('⚠ 이 브라우저는 AAC 인코딩을 지원하지 않아 Opus 로 저장됩니다. ')}
                {opusCompatWarning()}
              </p>
            )}
            {audioSource && audioCodec === null && (
              <p className="mt-1 text-[10.5px] leading-snug text-amber-300/90">{t('⚠ 이 브라우저는 오디오 인코딩을 지원하지 않아 무음으로 저장됩니다.')}</p>
            )}
            {audioSource && !webm && audioCodec !== 'opus' && audioCodec !== null && (
              <p className="mt-1 text-[10.5px] leading-snug text-fg3">{t('AAC 로 저장하고, 브라우저가 AAC 인코딩을 지원하지 않으면 Opus 로 저장됩니다.')}</p>
            )}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-fg3">
            {t('오프스크린에서 한 프레임씩 순차 렌더 → WebCodecs 인코딩. 화면 녹화가 아니라서 프레임 드랍이 없습니다.')}
            {!mp4Supported() && t(' ⚠ 이 브라우저는 WebCodecs 를 지원하지 않습니다.')}
          </p>
          {bypass && <p className="mt-2 text-[11px] leading-snug text-amber-300/90">{t('효과 OFF 상태입니다 — 내보내기는 효과가 적용된 결과를 렌더합니다')}</p>}
        </>
      )}

      {ascii && <div className="mt-4 flex flex-col gap-2 border-t border-line pt-3">
        <h4 className="kx-label">3D ASCII</h4>
        <Toggle label={t('Transparent Background (PNG / Text)')} value={!!exp.transparent}
          onChange={transparent => setExp({ transparent })} />
        {(['copy','txt','html'] as const).map((kind, i) =>
          <Btn key={kind} onClick={() => {
            void exportAscii(kind, exp.transparent).catch(e => st.notify(tf('내보내기 실패: {e}', { e: String(e) })));
          }}>{t(['Copy Plain Text','Download .txt','Download Looping HTML'][i])}</Btn>)}
      </div>}
      <Btn
        variant="accent"
        className="mt-4 h-9 w-full text-[12.5px]"
        disabled={!source || (video && !mp4Supported())}
        onClick={() => void run()}
      >
        <Download size={14} />
        Export {format.toUpperCase()}
      </Btn>
      {!source && <p className="mt-2 text-center text-[11px] text-fg3">{t('먼저 이미지나 영상을 불러오세요')}</p>}
    </div>
  );
}

export function BusyOverlay() {
  const busy = useStore((s) => s.busy);
  const t = useT();
  if (!busy) return null;
  const isVideo = /^(MP4|WEBM)/.test(busy.label);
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
          {isVideo && (
            <Btn onClick={cancelExport} className="h-6 px-2 text-[11px]">
              {t('취소')}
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
    __fract?: { engine: typeof engine; runtime: typeof runtime; store: typeof useStore };
  }
}
if (import.meta.env.DEV && typeof window !== 'undefined') window.__fract = { engine, runtime, store: useStore };
