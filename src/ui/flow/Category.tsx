import { AudioLines, Orbit, Blend, Crosshair, Grid2X2, Image, Monitor, Palette, Sparkles, Type } from 'lucide-react';
import { useT } from '../../state/store';
import { SHADER_DEFS } from '../../state/shaderDefs';
import type { NewNodeSpec } from '../../state/graph';

const categories = {
  Grid: [Grid2X2, '#78ccff'],
  Type: [Type, '#ffd166'],
  Track: [Crosshair, '#ff96cb'],
  Generator: [Orbit, '#69e6ff'],
  Color: [Palette, '#64edca'],
  Composite: [Blend, '#bca4ff'],
  FX: [Sparkles, '#d7ff3e'],
  Signal: [AudioLines, '#ffa361'],
  Source: [Image, '#9edbff'],
  Output: [Monitor, '#dedee5'],
  Branch: [Blend, '#bca4ff'],
} as const;
type Category = keyof typeof categories;

export function category({ type, kind }: NewNodeSpec): Category {
  if (type === 'stretch') return 'Grid';
  if (type === 'typo') return 'Type';
  if (type === 'hud') return 'Track';
  const cat = kind && SHADER_DEFS[kind].cat;
  if (cat === 'generator') return 'Generator';
  return cat === 'color' ? 'Color' : cat === 'composite' ? 'Composite' : 'FX';
}

export function Badge({ name, compact }: { name: Category; compact?: boolean }) {
  const t = useT();
  const [Icon, color] = categories[name];
  return (
    <span title={t(name)} aria-label={t(name)} style={{ color, backgroundColor: color + '17' }}
      className="inline-flex shrink-0 items-center gap-1 rounded-md p-1.5 font-mono text-[9px]">
      <Icon size={compact ? 16 : 12} className={compact ? 'motion-safe:transition-transform group-hover:rotate-12 group-hover:scale-110' : ''} />
      {!compact && t(name)}
    </span>
  );
}
