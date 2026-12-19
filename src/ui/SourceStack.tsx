import { Play, Pause, ListVideo, ArrowDown, ArrowUp, Eye, EyeOff, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { engine } from '../engine/engine';
import { onFrame, runtime } from '../state/runtime';
import { allNodes, updateNode } from '../state/graph';
import { BLEND_MODES } from '../state/types';
import { frameCount, randomizeSource, type SourceSettings } from '../state/media';
import { useStore, useT } from '../state/store';
import type { ImageSequence, ShaderState } from '../state/types';
import { SHADER_DEFS } from '../state/shaderDefs';
import { Btn, IconBtn, Select, Slider, Toggle, Segmented, cx } from './controls';
import { CanvasHost } from './Stage';
import { GeneratorControls, updateSources } from './GeneratorControls';

export function SourceControls({ label = true }: { label?: boolean }) {
  const s = useStore(st => st.sources);
  const t = useT();
  return <div data-source-controls="" className="flex flex-col gap-3" onKeyDown={e => {
    if (e.key !== ' ' || s.mode === 'media' || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing ||
      (e.target as HTMLElement).matches('input:not([type=range]),textarea,select,[contenteditable]')) return;
    e.preventDefault();
    if (!e.repeat) updateSources(randomizeSource(s));
  }}>
    <Segmented<SourceSettings['mode']> label={label ? t('Source') : undefined} value={s.mode} onChange={mode => updateSources({ ...s, mode })}
      options={[{ value: 'media', label: t('미디어') }, { value: 'ascii3d', label: '3D ASCII' }, { value: 'hypnotic', label: t('Hypnotic') }]} />
    {s.mode !== 'media' && <GeneratorControls s={s} />}
  </div>;
}

export function OutputMonitor({ large = false }: { large?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const resize = () => engine.setViewport(el.clientWidth, el.clientHeight);
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    return () => observer.disconnect();
  }, []);
  const playing = useStore(s => s.playing);
  const timeline = useStore(s => s.timelineOpen);
  const seek = useRef<HTMLInputElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const t = useT();
  useEffect(
    () =>
      onFrame(() => {
        if (seek.current) seek.current.value = String(runtime.time / (runtime.duration || 1));
        if (time.current) time.current.textContent = runtime.time.toFixed(2) + 's';
      }),
    [],
  );
  return (
    <>
      <div ref={ref} className={cx('grid min-h-32 place-items-center overflow-hidden bg-black', large ? 'flex-1' : 'h-[25vh] shrink-0')}>
        <CanvasHost />
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-s1 px-3 py-1">
        <IconBtn title={t('재생 / 일시정지')} onClick={() => useStore.getState().ui({ playing: !playing })}>
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </IconBtn>
        <input
          ref={seek}
          type="range"
          className="min-w-0 flex-1 accent-accent"
          aria-label={t('재생 위치')}
          min={0}
          max={1}
          step="any"
          onChange={e => {
            useStore.getState().ui({ playing: false });
            engine.seek(Number(e.target.value) * runtime.duration);
          }}
        />
        <span ref={time} className="w-12 text-right font-mono text-[10px] text-fg2" />
        <IconBtn active={timeline} title={t('타임라인')} onClick={() => useStore.getState().ui({ timelineOpen: !timeline })}>
          <ListVideo size={15} />
        </IconBtn>
      </div>
    </>
  );
}

export function FrameField({
  label,
  value,
  min = 1,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[11px] text-fg2">
      {label}
      <input
        type="number"
        min={min}
        max={1000000}
        value={value}
        className="w-[68px] rounded border border-line2 bg-s2 p-1 font-mono text-fg"
        onFocus={e => e.target.select()}
        onChange={e => onChange(Math.max(min, Math.min(1000000, Math.round(Number(e.target.value)))))}
      />
    </label>
  );
}

function SequenceEditor({
  sequence,
  names,
  change,
}: {
  sequence: ImageSequence;
  names: Map<string, string>;
  change: (s: ImageSequence) => void;
}) {
  const t = useT();
  const { clips, fps, start, loop } = sequence;
  const duration = (start + frameCount(sequence)) / fps;
  const still = useStore(s => s.source?.kind === 'image');
  const seconds = useStore(s => s.stillSeconds);
  function move(index: number, delta: number) {
    const copy = clips.slice();
    copy.splice(index + delta, 0, ...copy.splice(index, 1));
    change({ ...sequence, clips: copy });
  }
  let at = start;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FrameField label={t('시작 프레임')} min={0} value={start} onChange={v => change({ ...sequence, start: v })} />
        <Btn onClick={() => change({ ...sequence, start: Math.floor(runtime.time * fps) })}>{t('재생 위치')}</Btn>
        <select
          aria-label="Sequence FPS"
          className="rounded-md bg-s2 p-1 text-fg2"
          value={fps}
          onChange={e => change({ ...sequence, fps: Number(e.target.value) })}
        >
          {[...new Set([12, 24, 30, 60, fps])]
            .sort((a, b) => a - b)
            .map(n => (
              <option key={n} value={n}>
                {n} FPS
              </option>
            ))}
        </select>
      </div>
      <Toggle label={t('시퀀스 반복')} value={loop} onChange={v => change({ ...sequence, loop: v })} />
      <div className="flex overflow-hidden rounded-md">
        {clips.map((c, i) => (
          <i key={i} className="h-1.5 border-r border-app bg-accent even:bg-accent/50" style={{ flex: c.frames }} />
        ))}
      </div>
      {clips.map((c, i) => {
        const frame = at;
        at += c.frames;
        return (
          <div key={i} className="flex items-center gap-1">
            <button
              className="min-w-0 flex-1 truncate text-left text-fg2 hover:text-accent"
              onClick={() => {
                useStore.getState().ui({ playing: false });
                engine.seek(frame / fps);
              }}
            >
              <span className="mr-2 font-mono text-xs text-accent">{frame}f</span>
              {names.get(c.mediaId) ?? t('파일 없음')}
            </button>
            <FrameField
              label={t('길이 (f)')}
              value={c.frames}
              onChange={frames => change({ ...sequence, clips: clips.map((v, j) => (i === j ? { ...v, frames } : v)) })}
            />
            <IconBtn title={t('앞으로')} disabled={!i} onClick={() => move(i, -1)}>
              <ArrowUp size={13} />
            </IconBtn>
            <IconBtn title={t('뒤로')} disabled={i === clips.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={13} />
            </IconBtn>
            <IconBtn
              title={t('프레임 제거')}
              disabled={clips.length === 1}
              onClick={() => change({ ...sequence, clips: clips.filter((_, j) => j !== i) })}
            >
              <X size={13} />
            </IconBtn>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg3">
        <span>
          {t('종료')} · {duration.toFixed(3)} s
        </span>
        {still && (
          <Btn
            disabled={duration > 180 || Math.max(0.5, duration) === seconds}
            onClick={() => useStore.getState().mutate(d => d, { fresh: true, stillSeconds: Math.max(0.5, duration) })}
          >
            {t('타임라인 길이 맞춤')}
          </Btn>
        )}
      </div>
      {duration > (still ? seconds : runtime.duration) && (
        <p className="text-amber-300">{t('타임라인보다 긴 구간은 잘립니다.')}</p>
      )}
    </div>
  );
}

export function SourceStack({ names, append }: { names: Map<string, string>; append: ImageSequence['clips'] }) {
  const t = useT();
  const doc = useStore(s => s.doc);
  const source = useStore(s => s.source);
  const selected = useStore(s => s.shaderSel);
  const [focus, setFocus] = useState(selected);
  const nodes = allNodes(doc)
    .filter(n => n.shader?.kind === 'overlay')
    .reverse();
  const active = nodes.find(n => n.id === focus) ?? nodes[0];
  const store = useStore.getState;
  const patch = (id: string, p: Partial<ShaderState>) =>
    store().mutate(d => updateNode(d, id, n => ({ ...n, shader: { ...n.shader!, ...p } })), { fresh: true });
  return (
    <div className="flex flex-col gap-3 p-4 text-xs">
      <SourceControls />
      <div className="flex items-center justify-between">
        <h3 className="kx-label">
          {t('소스 노드')} · {nodes.length + Number(!!source)}
        </h3>
        <Btn onClick={() => store().ui({ view: 'flow' })}>Flow ↗</Btn>
      </div>
      {nodes.map(({ id, shader, enabled }) => {
        const s = shader!;
        const branch = doc.branches.find(b => b.pipeline.some(n => n.id === id));
        function blend(mode: (typeof BLEND_MODES)[number], opacity: number, fresh = false) {
          store().mutate(
            d => ({ ...d, branches: d.branches.map(b => (b.id === branch?.id ? { ...b, blend: { mode, opacity } } : b)) }),
            { fresh },
          );
        }
        return (
          <div key={id} className="rounded-lg border border-line bg-s1">
            <div className="flex items-center gap-1 p-1">
              <IconBtn
                title={t('표시 전환')}
                active={enabled}
                onClick={() => store().mutate(d => updateNode(d, id, n => ({ ...n, enabled: !enabled })), { fresh: true })}
              >
                {enabled ? <Eye size={14} /> : <EyeOff size={14} />}
              </IconBtn>
              <button className="min-w-0 flex-1 truncate px-1 text-left hover:text-accent" onClick={() => setFocus(id)}>
                {branch ? branch.name + ' / ' : doc.loose.some(n => n.id === id) ? '○ ' : ''}
                {s.sequence ? t('시퀀스') + ' · ' + s.sequence.clips.length : (names.get(s.mediaId ?? '') ?? t('파일 없음'))}
              </button>
              <span className="font-mono text-[10px] text-fg3">{Math.round(s.mix * 100)}%</span>
              <IconBtn title={t('노드 삭제')} onClick={() => store().flowDelete(id)}>
                <Trash2 size={13} />
              </IconBtn>
            </div>
            {id === active?.id && (
              <div className="flex flex-col gap-3 border-t border-line p-3">
                {branch && (
                  <>
                    <Select
                      label={t('브랜치 합성')}
                      options={BLEND_MODES.map(value => ({ value, label: value }))}
                      value={branch.blend?.mode ?? 'normal'}
                      onChange={mode => blend(mode, branch.blend?.opacity ?? 0.5, true)}
                    />
                    <Slider
                      label={t('브랜치 불투명도')}
                      min={0}
                      max={1}
                      value={branch.blend?.opacity ?? 0}
                      onChange={v => blend(branch.blend?.mode ?? 'normal', v)}
                    />
                  </>
                )}
                <Slider label="Mix" min={0} max={1} value={s.mix} onChange={v => store().setShaderMix(id, v)} />
                {SHADER_DEFS.overlay.params
                  .filter(p => p.options)
                  .map(p => (
                    <Select
                      key={p.key}
                      label={p.label}
                      options={p.options!.map((label, value) => ({ label, value }))}
                      value={s.p[p.key] ?? p.def}
                      onChange={value => patch(id, { p: { ...s.p, [p.key]: value } })}
                    />
                  ))}
                <Slider
                  label="Scale"
                  min={0.05}
                  max={5}
                  value={s.p.scale ?? 1}
                  onChange={v => store().setShaderParam(id, 'scale', v)}
                />
                {s.sequence && append.length > 0 && (
                  <Btn
                    onClick={() => {
                      const sequence = s.sequence!;
                      patch(id, { sequence: { ...sequence, clips: [...sequence.clips, ...append] } });
                    }}
                  >
                    + {t('선택 이미지를 끝에 추가')} ({append.length})
                  </Btn>
                )}
                {s.sequence && (
                  <SequenceEditor sequence={s.sequence} names={names} change={sequence => patch(id, { sequence })} />
                )}
              </div>
            )}
          </div>
        );
      })}
      {source && (
        <div className="truncate rounded-md bg-s2 p-3 text-fg2">
          <span className="kx-label mr-2">Base</span>
          {source.name}
        </div>
      )}
    </div>
  );
}
