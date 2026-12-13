import type { Args } from '../../packages/fract-mcp/src/schemas';
import { engine } from '../engine/engine';
import { renderFrames } from '../engine/export';
import { saveEntry, useLibrary } from '../state/library';
import { LOOKS } from '../state/looks';
import { lookAt } from '../state/markers';
import { buildLook } from '../state/presets';
import { runtime } from '../state/runtime';
import { useStore } from '../state/store';
import { buildRecipe, RpcError } from './edits';

export function findLook(id: string) {
  const spec = LOOKS.find((look) => look.id === id);
  if (!spec) throw new RpcError('LOOK_NOT_FOUND', 'Unknown look: ' + id);
  return spec;
}

function encode(canvas: HTMLCanvasElement, format: Args<'render.still'>['format']) {
  const mimeType = 'image/' + (format === 'jpg' ? 'jpeg' : format ?? 'png');
  const url = canvas.toDataURL(mimeType, 0.92);
  if (!url.startsWith(`data:${mimeType};base64,`)) throw new RpcError('RENDER_FAILED', 'Image encoding failed');
  if (url.length > 8 * 1024 * 1024 - 1024) throw new RpcError('IMAGE_TOO_LARGE', 'Reduce scale or use jpeg');
  return { type: 'image', mimeType, data: url.slice(url.indexOf(',') + 1) };
}

export async function renderStill({ scale = 1, format }: Args<'render.still'>) {
  let result: ReturnType<typeof encode> | undefined;
  const doc = lookAt(useStore.getState().doc, runtime.time);
  await renderFrames([doc], scale, (canvas) => { result = encode(canvas, format); });
  return result;
}

export async function compareLooks({ looks, scale, format }: Args<'render.lookComparison'>) {
  const { doc, source } = useStore.getState();
  const candidates = looks.map((entry) => {
    if (typeof entry !== 'string' && 'recipe' in entry) {
      return { label: entry.label, doc: buildRecipe(doc, entry.recipe, source?.kind === 'image').doc };
    }
    const spec = findLook(typeof entry === 'string' ? entry : entry.lookId);
    return { label: typeof entry === 'string' ? spec.name : entry.label ?? spec.name, doc: buildLook(spec, doc) };
  });
  const sheet = document.createElement('canvas');
  const ctx = sheet.getContext('2d')!;
  const k = scale ?? Math.min(1, 720 / Math.max(engine.srcW, engine.srcH));
  await renderFrames(candidates.map((c) => c.doc), k, (frame, i) => {
    const { width: w, height: h } = frame;
    const bar = Math.max(24, Math.round(w / 18));
    if (!i) {
      if (w * (h + bar) > 4_000_000) throw new RpcError('IMAGE_TOO_LARGE', 'Reduce comparison scale');
      sheet.width = 2 * w;
      sheet.height = 2 * (h + bar);
      ctx.fillStyle = '#101114';
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.floor(bar * 0.48)}px sans-serif`;
    }
    const x = (i % 2) * w;
    const y = Math.floor(i / 2) * (h + bar);
    ctx.drawImage(frame, x, y);
    ctx.fillStyle = '#d7ff3e';
    ctx.fillText(`${'ABCD'[i]}   ${candidates[i].label}`, x + 8, y + h + bar / 2, Math.max(1, w - 16));
  });
  return encode(sheet, format ?? 'jpeg');
}

export async function saveLook({ name }: Args<'look.save'>) {
  const { doc, stillSeconds: seconds } = useStore.getState();
  const { owner } = useLibrary.getState();
  const scale = 288 / Math.max(engine.srcW, engine.srcH);
  const result = await renderStill({ scale, format: 'jpeg' });
  if (!result || owner !== useLibrary.getState().owner) throw new RpcError('CANCELLED', 'Could not save this look');
  const thumbnail = 'data:image/jpeg;base64,' + result.data;
  const id = await saveEntry({ kind: 'look', name, doc, seconds, thumbnail }, undefined, false, owner);
  if (!id) throw new RpcError('SAVE_FAILED', 'Check browser storage permissions');
  return { ok: true, lookId: id, name };
}
