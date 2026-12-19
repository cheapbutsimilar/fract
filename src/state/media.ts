import { addBranch, uid } from './graph';
import { defaultShader } from './shaderDefs';
import type { Doc, ImageSequence, PipeNode, ShaderState } from './types';

export const frameCount = (sequence: ImageSequence) => sequence.clips.reduce((sum, c) => sum + c.frames, 0);

// Resolve from absolute time so seeking, looping, and offline rendering agree.
export function mediaAt(shader: ShaderState, seconds: number) {
  const sequence = shader.sequence;
  if (!sequence) return shader.mediaId;
  let offset = Math.floor(seconds * sequence.fps + 1e-7) - sequence.start;
  if (offset < 0) return;
  if (sequence.loop) offset %= frameCount(sequence);
  for (const clip of sequence.clips) {
    if (offset < clip.frames) return clip.mediaId;
    offset -= clip.frames;
  }
}

export function mediaIds(s?: ShaderState) {
  if (s?.kind !== 'overlay') return [];
  return s.sequence?.clips.map(c => c.mediaId) ?? (s.mediaId ? [s.mediaId] : []);
}

export type Placement = 'mix' | 'texture' | 'branch' | ImageSequence;

export function insertSources(doc: Doc, ids: string[], placement: Placement) {
  const sequence = typeof placement === 'object' ? placement : undefined;
  const nodes: PipeNode[] = (sequence ? ids.slice(0, 1) : ids).map(mediaId => {
    const shader = defaultShader('overlay', {
      mediaId: sequence ? undefined : mediaId,
      mix: placement === 'mix' ? 0.5 : placement === 'texture' ? 0.65 : 1,
      p: placement === 'texture' ? { mode: 4, fit: 2, scale: 0.5 } : { fit: 1 },
    });
    return { id: uid('sh'), type: 'shader', enabled: true, shader: { ...shader, sequence } };
  });
  if (placement !== 'branch') return { ...doc, pipeline: [...doc.pipeline, ...nodes] };
  for (const node of nodes) {
    const branch = addBranch(doc);
    doc = { ...branch.doc, branches: branch.doc.branches.map(b => (b.id === branch.id ? { ...b, pipeline: [node] } : b)) };
  }
  return doc;
}

// The primary source lives outside Doc so loading a look never replaces it.
export * from './procedural';

export function loopPhase(seconds: number, duration: number): number {
  const turns = seconds / duration;
  return turns - Math.floor(turns);
}
