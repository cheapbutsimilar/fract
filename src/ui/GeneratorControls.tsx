import { Lock, LockOpen, Pause, Play, Shuffle, Dices, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { z } from 'zod';
import { engine } from '../engine/engine';
import {
  asciiSchema,
  camera,
  colorKeys,
  defaultAscii,
  durations,
  editHypnotic,
  hypnoticSchema,
  initialSources,
  randomizeSource,
  type AsciiOptions,
  type HypnoticOptions,
  type SourceSettings,
} from '../state/media';
import { useStore, useT } from '../state/store';
import { Btn, ColorRow, IconBtn, Segmented, Select, Slider, cx } from './controls';

export function updateSources(s: SourceSettings) {
  void engine.setSources(s).catch(e => useStore.getState().notify(String(e)));
}

type NumberKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

function Range({
  field,
  value,
  def,
  change,
}: {
  field: z.ZodNumber;
  value: number;
  def: number;
  change: (v: number) => void;
}) {
  const t = useT();
  const max = field.maxValue!;
  return (
    <Slider
      label={t(field.description!)}
      min={field.minValue!}
      max={max}
      step={field.isInt || max >= 60 ? 1 : 0.01}
      value={value}
      def={def}
      onChange={change}
    />
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: T;
  options: readonly T[];
  change: (v: T) => void;
}) {
  const t = useT();
  return (
    <Select
      label={t(label)}
      value={value}
      options={options.map(value => ({ value, label: t(value) }))}
      onChange={change}
    />
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useT();
  return (
    <section className="flex flex-col gap-2.5 border-t border-line pt-3">
      <h4 className="kx-label">{t(label)}</h4>
      {children}
    </section>
  );
}

function AsciiFields({ s }: { s: SourceSettings }) {
  const t = useT();
  const p = s.ascii3d;
  const f = asciiSchema.shape;
  const patch = (v: Partial<AsciiOptions>) => updateSources({ ...s, ascii3d: { ...p, ...v } });
  const [svg, setSvg] = useState(p.svg);
  const range = (key: NumberKey<AsciiOptions>) => (
    <Range key={key} field={f[key]} value={p[key]} def={defaultAscii[key]} change={v => patch({ [key]: v })} />
  );
  return (
    <>
      <Group label="Scene / Style">
        <Choice label="Scene" options={f.scene.options} value={p.scene} change={scene => patch({ scene })} />
        {p.scene === 'Text' && (
          <input
            className="rounded-md border border-line2 bg-s2 p-2 select-text"
            maxLength={64}
            aria-label={t('Text')}
            value={p.text}
            onChange={e => patch({ text: e.target.value })}
          />
        )}
        {p.scene === 'SVG' && (
          <>
            <textarea
              aria-label={t('SVG outline')}
              className="rounded-md border border-line bg-s2 p-2 font-mono text-xs select-text"
              value={svg}
              rows={3}
              maxLength={512000}
              onChange={e => setSvg(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <input
                type="file"
                className="min-w-0 flex-1"
                aria-label={t('Load SVG')}
                accept=".svg,image/svg+xml"
                onChange={async e => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 512000) return useStore.getState().notify(t('SVG exceeds 512 KB'));
                  const svg = await file.text();
                  e.target.value = '';
                  setSvg(svg);
                  patch({ svg });
                }}
              />
              <Btn onClick={() => patch({ svg })}>{t('Apply SVG')}</Btn>
            </div>
          </>
        )}
        {['Image', 'Text', 'SVG'].includes(p.scene) && range('depth')}
        {p.scene === 'Image' && (
          <>
            {!engine.procedural?.photo && <p className="text-amber-300">{t('Load media first')}</p>}
            {range('cutOut')}
          </>
        )}
        <Choice label="Charset" value={p.charset} options={f.charset.options} change={charset => patch({ charset })} />
        <Choice
          label="Animation"
          value={p.animation}
          options={f.animation.options}
          change={animation => patch({ animation })}
        />
        {range('detail')}
      </Group>
      <Group label="Camera">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[11px] text-fg3">{t('Drag to orbit · Scroll or pinch to zoom')}</span>
          <Btn onClick={() => patch(camera)}>
            <RotateCcw size={12} />
            {t('Reset View')}
          </Btn>
        </div>
        {range('turn')}
        {range('tilt')}
        {range('zoom')}
      </Group>
      <Group label="Palette / Color">
        <Choice label="Palette" value={p.palette} options={f.palette.options} change={palette => patch({ palette })} />
        <ColorRow label={t('Background')} value={p.background} onChange={background => patch({ background })} />
        <ColorRow label={t('Ink')} value={p.ink} onChange={ink => patch({ ink, palette: 'Mono' })} />
        {range('hue')}
        {range('brightness')}
        {range('glow')}
      </Group>
      <Group label="Motion / Shape">
        {range('tempo')}
        {range('spin')}
        {range('motion')}
        {range('particles')}
        {range('variation')}
      </Group>
    </>
  );
}

function HypnoticFields({ s }: { s: SourceSettings }) {
  const t = useT();
  const p = s.hypnotic;
  const f = hypnoticSchema.shape;
  const patch = (v: Partial<HypnoticOptions>) => updateSources({ ...s, hypnotic: editHypnotic(p, v) });
  const range = (key: NumberKey<HypnoticOptions>) => (
    <Range
      key={key}
      field={f[key]}
      value={p[key]}
      def={initialSources.hypnotic[key]}
      change={v => patch({ [key]: v })}
    />
  );
  return (
    <>
      <Group label="Scene / Style">
        <Choice
          label="Starter Preset"
          options={f.preset.options}
          value={p.preset}
          change={preset => patch({ preset })}
        />
        <Choice label="Tile Motif" options={f.motif.options} value={p.motif} change={motif => patch({ motif })} />
        {range('variety')}
        {range('gap')}
      </Group>
      <Group label="Palette / Color">
        <Choice label="Palette" options={f.palette.options} value={p.palette} change={palette => patch({ palette })} />
        <div className="flex gap-1">
          {colorKeys.map((key, i) => {
            const label = i < 4 ? t('Color') + ' ' + (i + 1) : t(['Glow Color', 'Gap Color', 'Core Color'][i - 4]);
            return (
              <label key={key} title={label} className={cx('min-w-0 flex-1', i === 4 && 'ml-2')}>
                <input
                  type="color"
                  className="kx-color"
                  style={{ width: '100%' }}
                  value={p[key]}
                  aria-label={label}
                  onChange={e => patch({ palette: 'Custom', [key]: e.target.value })}
                />
                <div className="mt-1 text-center font-mono text-[10px] text-fg3">
                  {i < 4 ? i + 1 : t(['Glow', 'Gap', 'Core'][i - 4])}
                </div>
              </label>
            );
          })}
        </div>
        <Choice label="Photo Visibility" options={f.photo.options} value={p.photo} change={photo => patch({ photo })} />
        {p.photo !== 'Hidden' && (
          <>
            {!engine.procedural?.photo && <p className="text-amber-300">{t('Load media first')}</p>}
            {range('blend')}
          </>
        )}
      </Group>
      <Group label="Motion / Shape">
        {range('tiles')}
        {range('twist')}
        {range('mirror')}
        {range('centerX')}
        {range('centerY')}
        {range('tempo')}
        {range('zoomSpeed')}
        {range('spin')}
        {range('depth')}
      </Group>
      <Group label="Light">
        {range('relief')}
        {range('gloss')}
        {range('lightAngle')}
        {range('coreFog')}
      </Group>
    </>
  );
}

export function GeneratorControls({ s }: { s: SourceSettings }) {
  const t = useT();
  const playing = useStore(st => st.playing);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-end gap-2">
        <IconBtn
          className="mb-0.5 border border-line"
          title={t(playing ? 'Pause' : 'Play')}
          onClick={() => useStore.getState().ui({ playing: !playing })}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </IconBtn>
        <div className="flex-1">
          <Segmented
            label={t('Loop Duration')}
            options={durations.map(value => ({ value, label: value + 's' }))}
            value={s.duration}
            onChange={duration => updateSources({ ...s, duration })}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Btn variant="accent" onClick={() => updateSources(randomizeSource(s))}>
          <Shuffle size={13} />
          {t('Shuffle')}
          <kbd className="text-[10px] opacity-70">Space</kbd>
        </Btn>
        <Btn variant="solid" disabled={s.locks.motion} onClick={() => updateSources(randomizeSource(s, true))}>
          <Dices size={14} />
          {t('Remix')}
        </Btn>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {(['scene', 'palette', 'motion'] as const).map((key, i) => {
          const locked = s.locks[key];
          const label = t(['Scene / Style', 'Palette / Color', 'Motion / Shape'][i]);
          return (
            <button
              key={key}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={locked}
              className="flex items-center justify-center gap-1 rounded-md border border-line py-1.5 text-[11px] text-fg2 hover:bg-s2 aria-pressed:border-accent/50 aria-pressed:text-accent"
              onClick={() => updateSources({ ...s, locks: { ...s.locks, [key]: !locked } })}
            >
              {locked ? <Lock size={11} /> : <LockOpen size={11} />}
              {t(['Style', 'Palette', 'Motion'][i])}
            </button>
          );
        })}
      </div>
      {s.mode === 'ascii3d' ? <AsciiFields s={s} /> : <HypnoticFields s={s} />}
    </div>
  );
}
