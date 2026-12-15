import { z } from 'zod';
import { SHADER_ORDER } from './shaderDefs';
import { normalizeDoc } from './presets';
import { BLEND_MODES, WAVEFORMS, type Doc } from './types';

const num = z.number();
const unit = num.min(0).max(1);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const id = z
  .string()
  .regex(/^[\w:-]{1,120}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v));
const node = z
  .object({
    id,
    type: z.enum(['shader', 'stretch', 'hud', 'typo']),
    enabled: z.boolean(),
    shader: z
      .object({
        kind: z.enum(SHADER_ORDER),
        mix: unit,
        mediaId: id.optional(),
        text: z.string().max(512).optional(),
        sequence: z.object({
          fps: z.int().min(1).max(120), start: z.int().min(0).max(1000000), loop: z.boolean(),
          clips: z.array(z.object({ mediaId: id, frames: z.int().min(1).max(1000000) })).min(1),
        }).optional(),
        brush: z.array(z.array(unit)).optional(),
        p: z.record(id, num.min(-1e5).max(1e5)),
        c: z.record(id, color),
      })
      .optional(),
  })
  .refine((n) => (n.type === 'shader') === !!n.shader)
  .refine((n) => !n.shader?.sequence || (n.shader.kind === 'overlay' && !n.shader.mediaId));
const map = z.object({ src: z.enum(['bass', 'level', 'treble']), amount: num.min(-2).max(2) });
export const graph = z.object({
  autoBalance: z.boolean(),
  markersEnabled: z.boolean(),
  bg: color,
  pipeline: z.array(node),
  loose: z.array(node),
  branches: z.array(z.object({
    id, name: z.string(), pipeline: z.array(node),
    blend: z.object({ mode: z.enum(BLEND_MODES), opacity: unit }).optional(),
  })),
  layout: z.record(id, z.object({ x: num, y: num })),
  lfo: z.object({ wave: z.enum(WAVEFORMS), speed: num.min(0).max(20), phase: unit }).optional(),
  mods: z.array(
    z.object({
      id,
      src: z.enum(['bass', 'level', 'treble', 'trackX', 'trackY', 'motion', 'lfo', 'mid', 'rms']),
      node: id,
      key: id,
      amount: num.min(-1).max(1),
    }),
  ),
  stretch: z.object({
    complexity: unit,
    density: unit,
    offset: num,
    strength: num,
    balance: num,
    motion: unit,
    seed: num,
    seedLocked: z.boolean(),
    pinned: z.array(z.string()),
    flipped: z.array(z.string()),
    split: z.array(z.string()),
  }),
  typo: z.object({
    wireframe: z.boolean(),
    lineWidth: num.positive(),
    lineColor: color,
    lineOpacity: unit,
    indices: z.boolean(),
    words: z.boolean(),
    wordDensity: unit,
    fontScale: num.positive(),
    textColor: color,
    bars: z.boolean(),
    barDensity: unit,
    barColor: color,
    // 멀티 컬러 바 — 이전 룩 파일에는 없으므로 기본값으로 채운다
    barColors: z.array(color).min(1).max(4).default(['#d7ff3e']),
    barMulti: z.boolean().default(false),
    wordList: z.string(),
  }),
  hud: z.object({
    mode: z.enum(['brightness', 'subject', 'feature', 'edge', 'motion']),
    threshold: unit,
    invert: z.boolean(),
    minArea: num.positive(),
    maxBlobs: num.min(1).max(24),
    smoothing: unit,
    shape: z.enum(['rect', 'lframe', 'cross', 'ellipse', 'reticle']),
    link: z.enum(['none', 'line', 'curve', 'bolt', 'elbow', 'chamfer']),
    color,
    showId: z.boolean(),
    showCoords: z.boolean(),
    showConf: z.boolean(),
    lineWidth: num.positive(),
    textScale: num.positive(),
    glow: num,
  }),
  reactive: z.object({
    lfoShape: z.enum(['sine', 'step']),
    loopSec: num.min(1).max(120),
    steps: num.int().min(1).max(256),
    gain: num,
    bandGains: z.array(num).length(24),
    glow: map,
    stretch: map,
    hud: map,
  }),
  pen: z.object({ strokes: z.array(z.array(num)), width: num.positive() }),
});
const name = z.string().trim().min(1).max(120);
const snapshot = graph.extend({ markers: z.tuple([]) });
const marker = z.object({ at: num.nonnegative(), name, look: snapshot });
export const documentSchema = graph.extend({ markers: z.array(marker) }).transform((d): Doc => {
  const markers = d.markers.map((m) => ({ ...m, look: { ...normalizeDoc(m.look), markers: [] as [] } }));
  return normalizeDoc({ ...d, markers: markers.sort((a, b) => a.at - b.at) });
});

export const lookFile = z.object({
  format: z.literal('fract-look'),
  version: z.literal(1),
  name,
  doc: documentSchema,
  seconds: num.min(0.5).max(180),
  thumbnail: z.string().regex(/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/),
});
