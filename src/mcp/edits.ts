// Pure document edits. A failed parameter, mask or wire must not partially apply a recipe.
import type { Args } from '../../packages/fract-mcp/src/schemas';
import { modTargets } from '../engine/mods';
import { MASK, MASK_PARAMS, type PDef } from '../fx/params';
import * as G from '../state/graph';
import { defaultHud, defaultStretch, defaultTypo } from '../state/presets';
import { defaultShader, SHADER_DEFS } from '../state/shaderDefs';
import { DEFAULT_LFO, type Doc, type ShaderState } from '../state/types';

export class RpcError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export function invalid(message: string): never {
  throw new RpcError('BAD_PARAMS', message);
}

export function locate(doc: Doc, id: string) {
  const loc = G.locate(doc, id);
  if (!loc) throw new RpcError('NODE_NOT_FOUND', 'Unknown node ' + id);
  return loc;
}

export function editShader(doc: Doc, id: string, edit: (s: ShaderState) => ShaderState) {
  const shader = locate(doc, id).node.shader;
  if (!shader) invalid('Expected a shader node');
  const next = edit(shader);
  return G.updateNode(doc, id, (n) => ({ ...n, shader: next }));
}

function slider(def: PDef, raw: unknown, clamp: boolean) {
  const n = typeof raw === 'boolean' && (clamp || def.toggle) ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isFinite(n)) invalid(def.key + ' must be numeric');
  const value = Math.min(def.max, Math.max(def.min, def.options || def.toggle ? Math.round(n) : n));
  if (!clamp && value !== n) invalid(`${def.key} must be within ${def.min}–${def.max} (step ${def.step})`);
  return value;
}

const maskDef = (key: string) => Object.values(MASK_PARAMS).find((d) => d.key === key);

export function patchShader(shader: ShaderState, params: Args<'shader.setParams'>['params'], clamp = false): ShaderState {
  const def = SHADER_DEFS[shader.kind];
  const next = { ...shader, p: { ...shader.p }, c: { ...shader.c } };
  for (const [key, value] of Object.entries(params)) {
    if (key === 'mix') {
      next.mix = slider({ key, label: 'Mix', min: 0, max: 1, step: 0.01, def: 1 }, value, clamp);
    } else if (key === 'text' && def.text) {
      if (typeof value !== 'string' || value.length > 512) invalid('Expected up to 512 characters');
      next.text = value;
    } else if (key === 'mediaId' && shader.kind === 'gen-particles') {
      if (typeof value !== 'string' || !/^[\w:-]{0,120}$/.test(value) || Object.hasOwn(Object.prototype, value)) invalid('Expected a media ID');
      next.mediaId = value || undefined;
    } else if (def.colors.some((c) => c.key === key)) {
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) invalid(key + ' requires #rrggbb');
      next.c[key] = value.toLowerCase();
    } else {
      const field = def.params.find((d) => d.key === key) ?? maskDef(key);
      if (!field) invalid(`Unknown ${shader.kind} parameter: ${key}`);
      next.p[key] = slider(field, value, clamp);
    }
  }
  return next;
}

type MaskPatch = Partial<Omit<Args<'mask.set'>, 'nodeId'>>;
export function patchMask(shader: ShaderState, patch: MaskPatch, image: boolean): ShaderState {
  const p = { ...shader.p };
  if (patch.mode) p.fxMask = MASK[patch.mode];
  if (p.fxMask === MASK.subject && !image) invalid('Subject mask requires a still image');
  for (const [key, v] of Object.entries(patch.params ?? {})) {
    const field = maskDef(key);
    if (!field) invalid('Unknown mask parameter: ' + key);
    p[key] = slider(field, v, !!patch.mode);
  }
  if (patch.invert !== undefined) p.fxInvert = Number(patch.invert);
  if (patch.feather !== undefined) p.fxFeather = patch.feather;
  if (patch.brush) {
    if (p.fxMask !== MASK.shape) invalid('Brush requires shape mode');
    p.fxShape = 2;
  }
  return { ...shader, p, ...(patch.brush ? { brush: patch.brush } : {}) };
}

export function bind(doc: Doc, { nodeId, key, source, amount }: Args<'mod.add'>) {
  const targets = modTargets(locate(doc, nodeId).node);
  const target = targets.find((t) => t.key === key);
  if (!target) invalid(`Invalid modulation target ${key}. Available: ${targets.map((t) => t.key).join(', ')}`);
  const added = G.addMod(doc, source, nodeId, key, amount);
  const next = added.doc === doc ? G.setModAmount(doc, added.id, amount) : added.doc;
  return { doc: next, modId: added.id, target: { nodeId, key, min: target.min, max: target.max } };
}

export function buildRecipe(base: Doc, recipe: Args<'look.applyRecipe'>, image: boolean) {
  const aliases = new Map<string, string>();
  const pipeline: Doc['pipeline'] = [];
  const core = new Set<string>();
  for (const spec of recipe.nodes) {
    if (typeof spec === 'string') {
      if (core.has(spec)) invalid('Repeated core layer: ' + spec);
      core.add(spec);
      pipeline.push({ id: spec, type: spec, enabled: true });
      continue;
    }
    const id = G.uid('sh');
    if (spec.id) {
      if (aliases.has(spec.id) || G.CORE_TYPES.some((key) => key === spec.id)) invalid('Duplicate or reserved alias: ' + spec.id);
      aliases.set(spec.id, id);
    }
    let shader = defaultShader(spec.kind, { mix: spec.mix });
    if (spec.params) shader = patchShader(shader, spec.params);
    if (spec.mask) shader = patchMask(shader, spec.mask, image);
    pipeline.push({ id, type: 'shader', enabled: spec.enabled ?? true, shader });
  }
  for (const type of G.CORE_TYPES) {
    if (!core.has(type)) pipeline.push({ id: type, type, enabled: !!recipe[type] });
  }
  const replaced = new Set(base.pipeline.map((n) => n.id));
  let doc: Doc = {
    ...base, pipeline, layout: {}, mods: base.mods.filter((m) => !replaced.has(m.node)),
    stretch: { ...defaultStretch(), ...recipe.stretch },
    typo: { ...defaultTypo(), ...recipe.typo },
    hud: { ...defaultHud(), ...recipe.hud },
    lfo: { ...DEFAULT_LFO, ...base.lfo, ...recipe.lfo },
  };
  for (const m of recipe.modulators ?? []) {
    const nodeId = aliases.get(m.nodeId) ?? m.nodeId;
    if (!pipeline.some((n) => n.id === nodeId)) invalid('Unknown recipe node: ' + m.nodeId);
    doc = bind(doc, { ...m, nodeId }).doc;
  }
  return { doc, nodeIds: Object.fromEntries(aliases) };
}
