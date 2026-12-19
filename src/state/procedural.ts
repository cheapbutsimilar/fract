import {
  asciiSchema,
  hypnoticSchema,
  type AsciiOptions,
  type HypnoticOptions,
} from '../../packages/fract-mcp/src/procedural';
import type { z } from 'zod';
import type { durations, sourceMode, locks } from '../../packages/fract-mcp/src/procedural';
export { asciiSchema, hypnoticSchema, durations } from '../../packages/fract-mcp/src/procedural';
export type { AsciiOptions, HypnoticOptions };

export interface SourceSettings {
  mode: z.infer<typeof sourceMode>;
  duration: (typeof durations)[number];
  locks: z.infer<typeof locks>;
  ascii3d: AsciiOptions;
  hypnotic: HypnoticOptions;
}

export const camera = { turn: 0, tilt: 0, zoom: 1 };
export const defaultAscii: AsciiOptions = {
  scene: 'Octopus',
  charset: 'Classic ASCII',
  animation: 'Default',
  palette: 'Scene Colors',
  text: 'FRACT',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 3 62 35 98 36 70 58 80 94 50 73 20 94 30 58 2 36 38 35Z"/></svg>',
  background: '#080814',
  ink: '#e4faff',
  hue: 0,
  depth: 0.45,
  cutOut: 0.12,
  ...camera,
  spin: 16,
  detail: 122,
  tempo: 1,
  brightness: 1.15,
  glow: 0.42,
  motion: 0.85,
  particles: 0.16,
  variation: 0,
};

export const palettes = {
  Amethyst: ['#401282', '#a359f8', '#e1b6ff', '#643ada', '#c591ff', '#110826', '#110421'],
  'Neon Reef': ['#007981', '#04f3d7', '#ff44ae', '#7148ff', '#23f9ca', '#041622', '#001229'],
  'Toy Box': ['#fd395b', '#ffd34d', '#42d6f6', '#5753de', '#fff4aa', '#292047', '#5c3090'],
  'Sunset Swirl': ['#ff4538', '#ff9930', '#ffced2', '#dc277d', '#ffd599', '#3a1029', '#621437'],
  Ocean: ['#09439d', '#029adc', '#55efdd', '#9ed8ff', '#41eeff', '#031839', '#021534'],
  Ember: ['#822735', '#fc4d14', '#ffc831', '#ff882c', '#ffa134', '#200507', '#420e08'],
  Mono: ['#101010', '#fafafa', '#161616', '#ffffff', '#ffffff', '#000000', '#080808'],
  Electric: ['#2547ff', '#ecff39', '#b749ff', '#12daff', '#e1ff5e', '#050512', '#090836'],
  Rainbow: ['#ff5454', '#ffe354', '#34eee1', '#aa55ff', '#ffb3ec', '#1a0d38', '#2c154c'],
};
export const colorKeys = ['color1', 'color2', 'color3', 'color4', 'glowColor', 'gapColor', 'coreColor'] as const;
export function palettePatch(palette: HypnoticOptions['palette']): Partial<HypnoticOptions> {
  if (palette === 'Custom') return { palette };
  return { palette, ...Object.fromEntries(colorKeys.map((k, i) => [k, palettes[palette][i]])) };
}

export const presets: Record<Exclude<HypnoticOptions['preset'], 'Custom'>, Partial<HypnoticOptions>> = {
  'Amethyst Facets': { motif: 'Facets', palette: 'Amethyst' },
  'Honey Lattice': { motif: 'Honeycomb', palette: 'Ember', tiles: 28, twist: 0.18, gap: 0.25, gloss: 0.42 },
  'Toy Vortex': { motif: 'Blocks', palette: 'Toy Box', tiles: 14, twist: 1.2, variety: 0.86, relief: 1.6 },
  'Petal Spiral': { motif: 'Scales', palette: 'Sunset Swirl', tiles: 18, twist: -0.8, spin: -0.3, gap: 0.08 },
  'Rope Spiral': { motif: 'Weave', palette: 'Ocean', tiles: 16, twist: 1.46, depth: 0.33, relief: 1.7 },
  'Op Art': {
    motif: 'Checker',
    palette: 'Mono',
    tiles: 30,
    twist: -0.44,
    gap: 0,
    variety: 0,
    relief: 0,
    gloss: 0,
    coreFog: 0.12,
  },
  'Wavy Neon': { motif: 'Ribbons', palette: 'Neon Reef', tiles: 16, twist: 1.05, gap: 0.35, gloss: 0.72 },
  'Lotus Bloom': { motif: 'Blooms', palette: 'Rainbow', tiles: 20, mirror: 8, twist: 0.15, spin: 0.2 },
  'Crystal Shards': {
    motif: 'Crystals',
    palette: 'Electric',
    tiles: 32,
    twist: -0.26,
    relief: 1.8,
    gloss: 0.95,
    gap: 0.17,
  },
};
const defaultHypnotic: HypnoticOptions = {
  preset: 'Amethyst Facets',
  motif: 'Facets',
  palette: 'Amethyst',
  color1: palettes.Amethyst[0],
  color2: palettes.Amethyst[1],
  color3: palettes.Amethyst[2],
  color4: palettes.Amethyst[3],
  glowColor: palettes.Amethyst[4],
  gapColor: palettes.Amethyst[5],
  coreColor: palettes.Amethyst[6],
  photo: 'Hidden',
  blend: 0.85,
  variety: 0.54,
  gap: 0.11,
  tiles: 22,
  twist: 0.48,
  mirror: 0,
  centerX: 0.5,
  centerY: 0.5,
  tempo: 1,
  zoomSpeed: 1,
  spin: 0.12,
  depth: 0.6,
  relief: 1.15,
  gloss: 0.72,
  lightAngle: 130,
  coreFog: 0.65,
};
export const initialSources: SourceSettings = {
  mode: 'media',
  duration: 5,
  locks: { scene: false, palette: false, motion: false },
  ascii3d: defaultAscii,
  hypnotic: defaultHypnotic,
};

const presetKeys = ['motif', 'palette', 'color1', 'color2', 'color3', 'color4', 'tiles'] as const;

export function editHypnotic(current: HypnoticOptions, patch: Partial<HypnoticOptions>): HypnoticOptions {
  const preset = patch.preset && patch.preset !== 'Custom' ? presets[patch.preset] : undefined;
  const base = preset
    ? { ...defaultHypnotic, ...preset, photo: current.photo, blend: current.blend }
    : current;
  const palette = patch.palette ?? (preset ? base.palette : undefined);
  const next = { ...base, ...(palette && palettePatch(palette)), ...patch };
  if (!patch.preset && presetKeys.some(key => next[key] !== current[key])) next.preset = 'Custom';
  return next;
}

export function randomizeSource(s: SourceSettings, remix = false): SourceSettings {
  const pick = <T>(values: readonly T[]) => values[Math.floor(Math.random() * values.length)];
  const range = (lo: number, hi: number) => Number((lo + Math.random() * (hi - lo)).toFixed(2));
  const style = !remix && !s.locks.scene;
  const colors = !remix && !s.locks.palette;
  const motion = !s.locks.motion;
  if (s.mode === 'ascii3d') {
    const f = asciiSchema.shape;
    return {
      ...s,
      ascii3d: {
        ...s.ascii3d,
        ...(style && {
          scene: pick(f.scene.options.slice(0, 9)),
          charset: pick(f.charset.options),
          animation: pick(f.animation.options),
        }),
        ...(colors && { palette: pick(f.palette.options), hue: Math.round(range(-45, 45)) }),
        ...(motion && {
          variation: Math.floor(Math.random() * 100),
          motion: range(0.4, 1.45),
          tempo: range(0.5, 2.5),
          spin: range(-70, 70),
          particles: range(0, 0.6),
          depth: range(0.1, 1),
        }),
      },
    };
  }
  if (s.mode === 'hypnotic') {
    const f = hypnoticSchema.shape;
    const next: HypnoticOptions = {
      ...s.hypnotic,
      ...(style && { preset: 'Custom', motif: pick(f.motif.options), gloss: range(0.1, 1), relief: range(0.25, 2) }),
      ...(colors && palettePatch(pick(f.palette.options.slice(0, -1)))),
      ...(motion && {
        tiles: Math.round(range(8, 48)),
        twist: range(-2, 2),
        mirror: pick([0, 0, 0, 4, 6, 8, 12]),
        gap: range(0, 0.55),
        variety: range(0, 1),
        spin: range(-0.7, 0.7),
        tempo: range(0.4, 2),
        zoomSpeed: range(-1.5, 1.5),
      }),
    };
    // A locked Style group still lets Shuffle/Remix change palette or tiles, so detect Custom from the result.
    if (presetKeys.some(key => next[key] !== s.hypnotic[key])) next.preset = 'Custom';
    return { ...s, hypnotic: next };
  }
  return s;
}
