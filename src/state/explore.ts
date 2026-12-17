import { outputNodes } from './graph';
import { buildLook, LOOKS } from './presets';
import { SHADER_DEFS } from './shaderDefs';
import type { Doc, PipeNode } from './types';

function random(lo: number, hi: number, step = 0.01) {
  return Number((lo + Math.round(Math.random() * (hi - lo) / step) * step).toFixed(5));
}

// Don't move cutoffs across each other, move media, or alter discrete modes and masks.
const fixed = new Set(['lo', 'hi', 't1', 't2', 'inBlack', 'inWhite', 'outBlack', 'outWhite',
  'posX', 'posY', 'follow', 'samples', 'decay', 'trail']);

function varyShader(node: PipeNode): PipeNode {
  const shader = node.shader;
  if (!node.enabled || !shader) return node;
  const p = { ...shader.p };
  for (const { key, min, max, step, def, options, toggle } of SHADER_DEFS[shader.kind].params) {
    if (options || toggle || fixed.has(key) || shader.kind === 'overlay') continue;
    // Jitter around the current value with a bias toward the tuned default.
    // This keeps repeated shuffles from walking to the ends of the slider.
    const center = 0.65 * (p[key] ?? def) + 0.35 * def;
    const radius = (max - min) * (key === 'angle' ? 0.35 : 0.1);
    const steps = Math.round((center + (Math.random() * 2 - 1) * radius - min) / step);
    p[key] = Math.max(min, Math.min(max, Number((min + steps * step).toFixed(5))));
  }
  return { ...node, shader: { ...shader, p, mix: random(0.58, 0.96) } };
}

export function shuffleEffects(doc: Doc, includeBranches = true): Doc {
  const active = (includeBranches ? outputNodes(doc) : doc.pipeline).filter(n => n.enabled);
  if (!active.length) return doc;
  const types = new Set(active.map(n => n.type));
  return {
    ...doc,
    pipeline: doc.pipeline.map(n => !includeBranches && n.shader?.kind === 'overlay' ? n : varyShader(n)),
    branches: includeBranches ? doc.branches.map(b => b.blend?.opacity
      ? { ...b, pipeline: b.pipeline.map(varyShader) } : b) : doc.branches,
    stretch: types.has('stretch') ? {
      ...doc.stretch, density: random(0.24, 0.72), complexity: random(0.35, 0.82),
      strength: random(42, 88, 1), balance: random(15, 85, 1),
    } : doc.stretch,
    typo: types.has('typo') ? {
      ...doc.typo, lineOpacity: random(0.3, 0.85), wordDensity: random(0.18, 0.55),
      fontScale: random(0.8, 1.45), barDensity: random(0.14, 0.48),
    } : doc.typo,
    hud: types.has('hud') ? {
      ...doc.hud, lineWidth: random(0.8, 2.6, 0.1), glow: random(0.2, 1.2), textScale: random(0.8, 1.5),
    } : doc.hud,
  };
}

// The existing Looks are hand-matched combinations. Keep source layers, markers,
// audio settings and comparison branches when replacing the main effects.
const recipes = LOOKS.filter(l => l.nodes.length >= 1 && l.nodes.length <= 3);
export function remixEffects(doc: Doc, lookId: string | null) {
  const pool = recipes.filter(l => l.id !== lookId);
  const spec = pool[Math.floor(Math.random() * pool.length)];
  const next = buildLook(spec, doc);
  next.reactive = doc.reactive;
  return { doc: shuffleEffects(next, false), lookId: spec.id };
}
