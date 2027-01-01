// The SDK and the browser use the same allowlist and validate independently.
import { setSource } from './procedural.js';
import { z } from 'zod';

const id = z.string().regex(/^[\w:-]{1,120}$/).refine((s) => !Object.hasOwn(Object.prototype, s));
const name = z.string().trim().min(1).max(120);
const unit = z.number().min(0).max(1);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const flag = z.boolean();
const empty = z.strictObject({});
const node = z.strictObject({ nodeId: id });
const stroke = z.array(unit).min(2).max(4096).refine((a) => a.length % 2 === 0, 'Expected x,y pairs');
const shader = z.enum([
  'rim', 'shadow', 'threshold', 'dualbit', 'chrome', 'thermal', 'acid', 'crt',
  'ascii', 'halftone', 'dither', 'pixelsort', 'mosh', 'glass', 'chroma', 'bloom', 'blend',
  'glitch', 'duotone', 'kaleido', 'sketch', 'mosaic', 'lego', 'disco', 'exposure', 'levels',
  'hueSat', 'grade', 'overlay', 'transform', 'blurGrain', 'feedback', 'displace',
  'magpie', 'afterglow', 'slipstream', 'codeveil', 'opaline', 'tremor', 'risograph', 'linocut',
  'slitscan', 'specimen', 'pentone',
]);
const params = z.record(id, z.union([z.number(), color, flag])).refine((p) => Object.keys(p).length > 0);
const maskParams = z.record(id, z.number());
const mask = z.strictObject({
  mode: z.enum(['off', 'luma', 'color', 'track', 'shape', 'subject']),
  params: maskParams.optional(), invert: flag.optional(), feather: unit.optional(),
  brush: z.array(stroke).max(1024).optional(),
});
const lfo = z.strictObject({
  wave: z.enum(['Sine', 'Triangle', 'Pulse', 'Random', 'Noise', 'Sawtooth']),
  speed: z.number().min(0).max(20).describe('Hz'), phase: unit,
}).partial();
const mod = node.extend({
  source: z.enum(['lfo', 'bass', 'mid', 'treble', 'rms', 'level', 'motion', 'trackX', 'trackY']),
  key: id, amount: z.number().min(-1).max(1).default(0.5),
});
export const blendModes = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'difference', 'add', 'subtract', 'hue', 'color'] as const;

const paths = z.array(z.string().regex(/^\d+\.\d+(\/[0-3]){0,16}$/)).max(8192);
const percent = z.number().min(0).max(100);
export const engines = {
  stretch: z.strictObject({
    complexity: unit, density: unit, offset: percent, strength: percent, balance: percent, motion: unit,
    seed: z.int().min(0).max(99999), seedLocked: flag, pinned: paths, flipped: paths, split: paths,
  }),
  hud: z.strictObject({
    mode: z.enum(['subject', 'feature', 'brightness', 'motion', 'edge']),
    threshold: z.number().min(0.02).max(0.98), invert: flag, minArea: z.number().min(0.05).max(8),
    maxBlobs: z.int().min(1).max(16), smoothing: unit,
    shape: z.enum(['rect', 'lframe', 'cross', 'ellipse', 'reticle']),
    showId: flag, showCoords: flag, showConf: flag,
    link: z.enum(['elbow', 'chamfer', 'none', 'line', 'curve', 'bolt']), color,
    lineWidth: z.number().min(0.5).max(5), textScale: z.number().min(0.6).max(2.5), glow: z.number().min(0).max(2),
  }),
  typo: z.strictObject({
    wireframe: flag, lineWidth: z.number().min(0.5).max(4), lineColor: color, lineOpacity: unit,
    indices: flag, words: flag, wordDensity: unit, fontScale: z.number().min(0.5).max(2.5), textColor: color,
    bars: flag, barDensity: unit, barColor: color, barColors: z.array(color).min(1).max(4),
    barMulti: flag, wordList: z.string().max(16384),
  }),
};
const recipe = z.strictObject({
  nodes: z.array(z.union([
    z.strictObject({
      type: z.literal('shader').optional(), kind: shader, id: id.optional().describe('Local alias for modulators'),
      enabled: flag.optional(), mix: unit.optional(), params: params.optional(), mask: mask.optional(),
    }),
    z.enum(['stretch', 'typo', 'hud']),
  ])).min(1).max(32),
  hud: engines.hud.partial().optional(), stretch: engines.stretch.partial().optional(), typo: engines.typo.partial().optional(),
  lfo: lfo.optional(), modulators: z.array(mod).max(128).optional(),
});
const format = z.enum(['png', 'jpeg', 'jpg', 'webp']).optional();
const still = z.strictObject({ scale: z.number().min(0.05).max(4).optional(), format });
const seconds = z.number().min(0.5).max(180);

export const inputs = {
  set_procedural_source: setSource,
  randomize_source: z.strictObject({ remix: flag.optional() }),
  'state.get': z.strictObject({ nodeId: id.optional(), verbose: flag.optional() }),
  'looks.list': z.strictObject({
    query: z.string().optional(), cat: z.enum(['signature', 'stretch', 'track', 'color', 'print', 'glitch', 'optic', 'combo']).optional(),
  }),
  'source.loadSample': z.strictObject({ file: name.optional(), index: z.int().min(0).max(200).optional(), lookId: id.optional() })
    .refine((p) => !!p.file || p.index !== undefined, 'Provide file or index'),
  'look.apply': z.strictObject({ lookId: id }),
  'flow.addBranch': empty,
  'flow.addNode': z.strictObject({
    type: z.enum(['stretch', 'typo', 'hud', 'shader']), kind: shader.optional(), chain: id.optional(), after: id.optional(),
    pos: z.strictObject({ x: z.number(), y: z.number() }).optional(), enabled: flag.optional(),
  }),
  'flow.removeNode': node,
  'flow.reorderNode': node.extend({ index: z.int().nonnegative() }),
  'flow.toggleNode': node.extend({ enabled: flag.optional() }),
  'flow.duplicateNode': node,
  'flow.setNodeMix': node.extend({ mix: unit }),
  'flow.setBranchBlend': z.strictObject({ branchId: id, mode: z.enum(blendModes), opacity: unit }),
  'flow.autoArrange': empty,
  'flow.setPreviewMode': z.strictObject({ mode: z.enum(['graph', 'split', 'backdrop']) }),
  'shader.catalog': z.strictObject({ kind: shader.optional() }),
  'shader.setParam': node.extend({ key: id, value: z.union([z.number(), z.string(), flag]) }),
  'shader.setParams': node.extend({ params }),
  'stretch.set': z.strictObject({ enabled: flag.optional(), params: engines.stretch.partial().optional() }),
  'hud.set': z.strictObject({ enabled: flag.optional(), params: engines.hud.partial().optional() }),
  'typo.set': z.strictObject({ enabled: flag.optional(), params: engines.typo.partial().optional() }),
  'signal.connect': mod,
  'lfo.set': lfo,
  'mod.list': empty,
  'mod.add': mod,
  'mod.remove': z.strictObject({ modId: id }),
  'timeline.seek': z.strictObject({ seconds: z.number().nonnegative() }),
  'timeline.playPause': z.strictObject({ playing: flag.optional() }),
  'timeline.setStillDuration': z.strictObject({ seconds: z.union([seconds, z.literal('match_audio')]) }),
  'marker.list': empty,
  'marker.add': z.strictObject({ at: z.number().nonnegative().optional(), name, lookId: id.optional() }),
  'marker.remove': z.strictObject({ at: z.number().nonnegative() }),
  'mask.set': mask.extend(node.shape),
  'mask.setParams': node.extend({ params: maskParams }),
  'mask.invert': node.extend({ invert: flag.optional() }),
  'pen.addStroke': z.strictObject({ points: stroke, width: z.number().min(1).max(30).optional() }),
  'pen.clear': empty,
  'render.still': still,
  'render.lookComparison': still.extend({ looks: z.array(z.union([
    id, z.strictObject({ lookId: id, label: name.optional() }), z.strictObject({ recipe, label: name }),
  ])).min(1).max(4) }),
  'look.applyRecipe': recipe,
  'look.save': z.strictObject({ name }),
  'document.export': empty,
  'document.import': z.strictObject({ json: z.string().min(2).max(6_000_000) }),
  'history.undo': empty,
  'history.redo': empty,
};
export type Args<K extends keyof typeof inputs> = z.output<(typeof inputs)[K]>;
export const capabilities = ['state', 'looks', 'flow', 'mask', 'signal', 'sample', 'procedural', 'catalog', 'timeline', 'pen', 'render', 'document', 'history'];
