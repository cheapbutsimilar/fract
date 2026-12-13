import { AudioLines, Crosshair, Grid2x2, Layers, SlidersHorizontal, Type, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStore, type TabId } from '../state/store';
import { cx } from './controls';
import { HudPanel, LayersPanel, OutputPanel, ReactivePanel, ShaderPanel, StretchPanel, TypoPanel } from './panels';

const TABS: { id: TabId; label: string; icon: ReactNode; layer?: 'stretch' | 'typo' | 'hud' | 'shader' }[] = [
  { id: 'stretch', label: 'Grid Stretch', icon: <Grid2x2 size={17} strokeWidth={1.6} />, layer: 'stretch' },
  { id: 'typo', label: 'Swiss Typo', icon: <Type size={17} strokeWidth={1.6} />, layer: 'typo' },
  { id: 'hud', label: 'TrackingHUD', icon: <Crosshair size={17} strokeWidth={1.6} />, layer: 'hud' },
  { id: 'shader', label: 'Signature Shaders', icon: <Zap size={17} strokeWidth={1.6} />, layer: 'shader' },
  { id: 'reactive', label: 'Audio Reactive', icon: <AudioLines size={17} strokeWidth={1.6} /> },
  { id: 'layers', label: 'Layers', icon: <Layers size={17} strokeWidth={1.6} /> },
  { id: 'output', label: 'Output', icon: <SlidersHorizontal size={17} strokeWidth={1.6} /> },
];

function RailButton({ id, label, icon, layer }: (typeof TABS)[number]) {
  const active = useStore((s) => s.tab === id);
  const on = useStore((s) => (layer ? s.doc.pipeline.some((n) => n.type === layer && n.enabled) : false));
  const ui = useStore((s) => s.ui);
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={() => ui({ tab: active ? null : id })}
      className={cx(
        'relative grid shrink-0 h-[38px] w-[38px] place-items-center rounded-lg border transition-colors',
        active ? 'border-line2 bg-s3 text-fg' : 'border-transparent text-fg3 hover:bg-s2 hover:text-fg2',
      )}
    >
      {icon}
      {on && <i className="absolute right-[5px] top-[5px] block h-[5px] w-[5px] rounded-full bg-accent" />}
    </button>
  );
}

export function Inspector() {
  const tab = useStore((s) => s.tab);
  const hasShader = useStore((s) => s.doc.pipeline.some((n) => n.shader));
  const title = TABS.find((t) => t.id === tab)?.label;
  return (
    <aside className="relative flex shrink-0 border-l border-line bg-s1 max-lg:z-34" aria-label="Inspector">
      <nav className="flex w-[54px] max-sm:w-11 flex-col items-center gap-1 overflow-y-auto border-r border-line py-2.5" aria-label="Inspector tabs">
        {TABS.map((t) => (
          <RailButton key={t.id} {...t} />
        ))}
      </nav>
      {tab && (
        <div className="flex w-[286px] flex-col bg-s1 max-lg:absolute max-lg:inset-y-0 max-lg:right-full max-lg:max-w-[calc(100vw-46px)] max-lg:shadow-2xl">
          <header className="flex h-11 shrink-0 items-center justify-between border-b border-line px-4">
            <h2 className="text-[13px] font-medium tracking-tight text-fg">{title}</h2>
            {tab === 'shader' && hasShader && (
              <button type="button" className="text-[11px] text-fg2 hover:text-accent"
                onClick={() => document.getElementById('inspector-mask')?.scrollIntoView({ block: 'start' })}>
                Effect Mask ↓
              </button>
            )}
          </header>
          <div className="kx-scroll min-h-0 flex-1 pb-24">
            {tab === 'stretch' && <StretchPanel />}
            {tab === 'typo' && <TypoPanel />}
            {tab === 'hud' && <HudPanel />}
            {tab === 'shader' && <ShaderPanel />}
            {tab === 'reactive' && <ReactivePanel />}
            {tab === 'layers' && <LayersPanel />}
            {tab === 'output' && <OutputPanel />}
          </div>
        </div>
      )}
    </aside>
  );
}
