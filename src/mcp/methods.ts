// The paired tab owns the document. Validate every RPC again, including requests sent outside the SDK.
import { z } from 'zod';
import { capabilities, engines, inputs, type Args } from '../../packages/fract-mcp/src/schemas';
import { engine } from '../engine/engine';
import { MASK, MASK_LABELS, maskControls } from '../fx/params';
import * as G from '../state/graph';
import { documentSchema } from '../state/lookFile';
import { LOOKS } from '../state/looks';
import { asciiSchema, editHypnotic, hypnoticSchema, randomizeSource } from '../state/media';
import { putMarker } from '../state/markers';
import { buildLook, SAMPLES } from '../state/presets';
import { runtime } from '../state/runtime';
import { SHADER_DEFS, SHADER_ORDER } from '../state/shaderDefs';
import { useStore } from '../state/store';
import { DEFAULT_LFO, type Doc, type PipeNode, type ShaderKind } from '../state/types';
import { APP_VERSION } from '../version';
import { catalog } from './catalog';
import { bind, buildRecipe, editShader, invalid, locate, patchMask, patchShader, RpcError } from './edits';
import { compareLooks, findLook, renderStill, saveLook } from './render';

export { RpcError, capabilities as BRIDGE_CAPABILITIES };

const state = useStore.getState;
const current = () => state().doc;
const image = () => state().source?.kind === 'image';

function stateVersion(): number {
  const d = useStore.getState().doc;
  const count = d.pipeline.length + d.branches.reduce((n, b) => n + b.pipeline.length, 0) + d.loose.length;
  return (d.pipeline.length ? 1 : 0) * 1000 + count * 37 + d.mods.length * 7 + (useStore.getState().lastEdit % 1000);
}

const round = (v: number, k = 3): number => Math.round(v * 10 ** k) / 10 ** k;

function nodeSummary(n: PipeNode): Record<string, unknown> {
  if (n.type === 'shader' && n.shader) {
    const mask = n.shader.p.fxMask ?? MASK.off;
    return {
      id: n.id,
      type: 'shader',
      kind: n.shader.kind,
      enabled: n.enabled,
      mix: round(n.shader.mix),
      mediaId: n.shader.mediaId,
      sequence: n.shader.sequence,
      mask: MASK_LABELS[mask] ?? 'Off',
      ...(mask === MASK.shape ? { shape: ['Ellipse', 'Rectangle', 'Brush'][n.shader.p.fxShape ?? 0] } : {}),
      ...(n.shader.brush?.length ? { brushStrokes: n.shader.brush.length } : {}),
    };
  }
  return { id: n.id, type: n.type, enabled: n.enabled };
}

function sourceSummary() {
  const s = useStore.getState().source;
  if (!s) return null;
  const { mode, locks, ascii3d, hypnotic } = state().sources;
  const params = mode === 'ascii3d' ? { ...ascii3d, svg: undefined } : hypnotic;
  return { kind: s.kind, name: s.name, w: s.w, h: s.h, duration: round(s.duration, 2), hasAlpha: s.hasAlpha,
    ...(mode !== 'media' && { mode, params, locks }) };
}

/** fract_get_state — 기본은 compact. verbose 면 파라미터까지 포함한다 */
function getState(p: Args<'state.get'>): unknown {
  const st = useStore.getState();
  const d = st.doc;
  const { nodeId } = p;
  const verbose = p.verbose === true;
  const find = (id: string) => G.locate(d, id)?.node ?? null;
  const detail = (n: PipeNode) => {
    if (!verbose) return nodeSummary(n);
    const base = nodeSummary(n);
    if (n.type === 'shader' && n.shader) {
      return { ...base, params: n.shader.p, colors: n.shader.c };
    }
    return n.type === 'shader' ? base : { ...base, params: d[n.type] };
  };
  const out: Record<string, unknown> = {
    ok: true,
    app: APP_VERSION,
    protocol: 1,
    docVersion: stateVersion(),
    source: sourceSummary(),
    audio: st.audio,
    stillSeconds: st.stillSeconds,
    markers: markerList().markers,
    ui: {
      view: st.view,
      flowPreviewMode: st.flowPreviewMode,
      tab: st.tab,
      lookId: st.lookId,
      shaderSel: st.shaderSel,
      playing: st.playing,
      bypass: st.bypass,
    },
    runtime: { time: round(runtime.time, 3), duration: round(runtime.duration, 3), fps: Math.round(runtime.fps) },
    chains: [
      { id: 'main', nodes: d.pipeline.map(detail) },
      ...d.branches.map((b) => ({ id: b.id, name: b.name, blend: b.blend ?? null, nodes: b.pipeline.map(detail) })),
    ],
    loose: d.loose.map(detail),
    mods: d.mods.slice(0, 32).map((m) => ({ id: m.id, src: m.src, node: m.node, key: m.key, amount: round(m.amount) })),
    lfo: d.lfo ?? DEFAULT_LFO,
    pen: { strokes: d.pen.strokes.length, width: d.pen.width },
  };
  if (nodeId) {
    const n = find(nodeId);
    if (!n) throw new RpcError('NODE_NOT_FOUND', `Node ${nodeId} was not found. Check the IDs returned by fract_get_state.`);
    out.node = { ...detail(n), params: n.type === 'shader' ? n.shader?.p : d[n.type] };
  }
  return out;
}

function listLooks(p: Args<'looks.list'>): unknown {
  const q = p.query?.toLowerCase() ?? '';
  const { cat } = p;
  const looks = LOOKS.filter(
    (l) => (!cat || l.cat === cat) && (!q || `${l.id} ${l.name} ${l.tags.join(' ')}`.toLowerCase().includes(q)),
  ).map((l) => ({
    id: l.id,
    name: l.name,
    cat: l.cat,
    tags: l.tags,
    signature: !!l.signature,
    nodes: l.nodes.map((n) => (typeof n === 'string' ? n : n.shader)),
  }));
  return { ok: true, total: looks.length, looks };
}

async function loadSample(p: Args<'source.loadSample'>): Promise<unknown> {
  const st = useStore.getState();
  let file = typeof p.file === 'string' ? p.file : '';
  if (!file && typeof p.index === 'number') file = SAMPLES[p.index]?.file ?? '';
  const sample = SAMPLES.find((s) => s.file === file || s.file.replace(/\.[^.]+$/, '') === file);
  if (!sample) throw new RpcError('SAMPLE_NOT_FOUND', `Sample not found: ${file || p.index}`);
  if (p.lookId) findLook(p.lookId);
  const loaded = await engine.loadUrl(`./samples/${sample.file}`, sample.file, { muted: sample.kind === 'video' });
  if (!loaded) throw new RpcError('CANCELLED', 'A different source was selected.');
  if (p.lookId) st.applyLook(p.lookId);
  return { ok: true, source: sourceSummary(), lookId: useStore.getState().lookId };
}

function applyLook({ lookId: id }: Args<'look.apply'>): unknown {
  const st = useStore.getState();
  findLook(id);
  st.applyLook(id);
  const d = useStore.getState().doc;
  return { ok: true, lookId: id, nodeCount: d.pipeline.length, docVersion: stateVersion() };
}

function commit(doc: Doc, opts?: { resetLook?: boolean; stillSeconds?: number }) {
  state().mutate(() => doc, { fresh: true, ...opts });
}

function addNode({ type, kind, chain = G.MAIN, after, pos, enabled = true }: Args<'flow.addNode'>) {
  const doc = current();
  const target = G.chains(doc).find((c) => c.id === chain);
  if (!target) invalid('Unknown chain: ' + chain);
  after ??= target.pipeline.at(-1)?.id ?? G.SOURCE_ID;
  if (after !== G.SOURCE_ID && !target.pipeline.some((n) => n.id === after)) invalid('Unknown predecessor: ' + after);
  const existing = type !== 'shader' && target.pipeline.find((n) => n.type === type);
  const added = existing ? { id: existing.id, doc } : G.addNode(doc, { type, kind }, { at: { chain, after }, pos });
  commit(G.updateNode(added.doc, added.id, (n) => ({ ...n, enabled })));
  return { ok: true, nodeId: added.id, chain, reused: !!existing, kind: kind ?? null };
}

function toggleNode({ nodeId, enabled }: Args<'flow.toggleNode'>) {
  const doc = current();
  const { node } = locate(doc, nodeId);
  const next = enabled ?? !node.enabled;
  commit(G.updateNode(doc, nodeId, (n) => ({ ...n, enabled: next })));
  return { ok: true, nodeId, enabled: next };
}

function setParam({ nodeId, key, value }: Args<'shader.setParam'>) {
  const doc = current();
  const { node } = locate(doc, nodeId);
  if (key === 'enabled') {
    if (typeof value !== 'boolean' && value !== 0 && value !== 1) invalid('Expected a boolean');
    toggleNode({ nodeId, enabled: !!value });
    value = !!value;
  } else if (node.type !== 'shader') {
    const type = node.type;
    if (!Object.hasOwn(engines[type].shape, key)) invalid('Unknown parameter: ' + key);
    const patch = engines[type].partial().safeParse({ [key]: value });
    if (!patch.success) invalid('Invalid value for ' + key);
    commit({ ...doc, [type]: { ...doc[type], ...patch.data } });
  } else if (key === 'kind') {
    if (!SHADER_ORDER.includes(value as ShaderKind)) invalid('Unknown shader kind');
    state().setShaderKind(nodeId, value as ShaderKind);
  } else {
    const next = editShader(doc, nodeId, (s) => patchShader(s, { [key]: value }, true));
    const shader = locate(next, nodeId).node.shader!;
    value = key === 'mix' ? shader.mix : shader.p[key] ?? shader.c[key];
    commit(next);
  }
  return { ok: true, nodeId, key, value };
}

function layer(type: typeof G.CORE_TYPES[number], { params, enabled }: Args<'hud.set'> | Args<'stretch.set'> | Args<'typo.set'>) {
  let doc = current();
  if (params) doc = { ...doc, [type]: { ...doc[type], ...params } };
  if (enabled !== undefined) doc = G.updateNode(doc, type, (n) => ({ ...n, enabled }));
  commit(doc);
  return { ok: true, nodeId: type, enabled: locate(doc, type).node.enabled, params: doc[type] };
}

function mask({ nodeId, ...patch }: Args<'mask.set'> | Args<'mask.setParams'> | Args<'mask.invert'>) {
  const next = editShader(current(), nodeId, (s) => patchMask(s, patch, image()));
  const { p, brush } = locate(next, nodeId).node.shader!;
  commit(next);
  return {
    ok: true, nodeId, params: p, mask: MASK_LABELS[p.fxMask ?? MASK.off], brushStrokes: brush?.length ?? 0,
    controls: maskControls(p).map((d) => d.key),
  };
}

function addMod(p: Args<'mod.add'>) {
  const { doc, ...result } = bind(current(), p);
  commit(doc);
  return { ok: true, ...result };
}

async function seek({ seconds }: Args<'timeline.seek'>) {
  engine.seek(seconds);
  const time = runtime.time;
  const video = engine.video;
  // Wait for the decoded video frame before acknowledging a seek followed by render_still.
  if (video?.seeking) {
    await new Promise<void>((resolve, reject) => {
      const stop = new AbortController();
      const timer = window.setTimeout(() => finish(false), 8000);
      const finish = (ready: boolean) => {
        window.clearTimeout(timer);
        stop.abort();
        if (ready && engine.video === video) resolve();
        else reject(new RpcError('SEEK_FAILED', 'Video frame unavailable'));
      };
      video.addEventListener('seeked', () => finish(true), { signal: stop.signal });
      video.addEventListener('error', () => finish(false), { signal: stop.signal });
    });
  }
  return { ok: true, seconds: time };
}

function markerList() {
  const doc = current();
  return { ok: true, enabled: doc.markersEnabled, markers: doc.markers.map(({ at, name }) => ({ at, name })) };
}

const file = z.strictObject({
  format: z.literal('fract-document'), version: z.literal(1), doc: documentSchema, seconds: z.number().min(0.5).max(180),
});

function importDocument({ json }: Args<'document.import'>) {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    invalid('Expected valid JSON');
  }
  const result = file.safeParse(raw);
  if (!result.success) invalid(result.error.message.slice(0, 500));
  const { doc, seconds } = result.data;
  for (const d of [doc, ...doc.markers.map((m) => m.look)]) {
    for (const kind of G.CORE_TYPES) {
      const layer = engines[kind].safeParse(d[kind]);
      if (!layer.success) invalid(kind + ': ' + layer.error.message.slice(0, 400));
    }
    for (const path of d.pen.strokes) {
      if (path.length % 2 || path.some((v) => v < 0 || v > 1)) invalid('Invalid pen path');
    }
    for (const n of G.allNodes(d)) {
      if (!n.shader) continue;
      const { kind, p, c, brush } = n.shader;
      if (brush?.some((path) => path.length % 2)) invalid('Invalid brush path');
      const { fxMask, ...sliders } = p;
      if (fxMask !== undefined && !Object.hasOwn(MASK_LABELS, fxMask)) invalid('Invalid mask mode');
      if (Object.keys(c).some((key) => !SHADER_DEFS[kind].colors.some((field) => field.key === key))) {
        invalid('Unknown color in ' + kind);
      }
      patchShader(n.shader, sliders);
    }
    for (const mod of d.mods) locate(d, mod.node);
  }
  commit(doc, { resetLook: true, stillSeconds: seconds });
  return { ok: true, docVersion: stateVersion() };
}

type Method = keyof typeof inputs;
const handlers: { [K in Method]: (p: Args<K>) => unknown } = {
  'state.get': getState,
  'looks.list': listLooks,
  'source.loadSample': loadSample,
  set_procedural_source: async ({ mode, params, duration, playing, locks }) => {
    const s = state().sources;
    const next = { ...s, mode, duration: duration ?? s.duration, locks: { ...s.locks, ...locks } };
    if (mode === 'ascii3d') {
      const patch = asciiSchema.partial().safeParse(params ?? {});
      if (!patch.success) invalid('Invalid ASCII parameters');
      next.ascii3d = { ...s.ascii3d, ...patch.data };
    } else if (mode === 'hypnotic') {
      const patch = hypnoticSchema.partial().safeParse(params ?? {});
      if (!patch.success) invalid('Invalid Hypnotic parameters');
      next.hypnotic = editHypnotic(s.hypnotic, patch.data);
    } else if (params) invalid('Media takes no generator parameters');
    await engine.setSources(next);
    if (playing !== undefined) state().ui({ playing });
    return { ok: true, source: sourceSummary() };
  },
  randomize_source: async ({ remix }) => {
    const s = state().sources;
    if (s.mode === 'media') invalid('Select a procedural source first');
    await engine.setSources(randomizeSource(s, remix));
    return { ok: true, source: sourceSummary() };
  },
  'look.apply': applyLook,
  'flow.addBranch': () => ({ ok: true, branchId: state().flowAddBranch() }),
  'flow.addNode': addNode,
  'flow.removeNode': ({ nodeId }) => {
    const { node } = locate(current(), nodeId);
    state().flowDelete(nodeId);
    return { ok: true, nodeId, disabled: G.isCoreSingleton(node) };
  },
  'flow.reorderNode': ({ nodeId, index }) => {
    const doc = current();
    const loc = locate(doc, nodeId);
    const chain = loc.chain === G.LOOSE ? doc.loose : G.chains(doc).find((c) => c.id === loc.chain)!.pipeline;
    if (index >= chain.length) invalid('Index outside chain');
    if (loc.index !== index) {
      const list = chain.slice();
      list.splice(loc.index, 1);
      list.splice(index, 0, loc.node);
      commit(G.withChain(doc, loc.chain, list));
    }
    return { ok: true, nodeId, index, chain: loc.chain };
  },
  'flow.toggleNode': toggleNode,
  'flow.duplicateNode': ({ nodeId }) => {
    locate(current(), nodeId);
    return { ok: true, nodeId: state().flowDuplicate(nodeId) };
  },
  'flow.setNodeMix': ({ nodeId, mix }) => {
    commit(editShader(current(), nodeId, (shader) => ({ ...shader, mix })));
    return { ok: true, nodeId, mix };
  },
  'flow.setBranchBlend': ({ branchId, mode, opacity }) => {
    const doc = current();
    if (!doc.branches.some((b) => b.id === branchId)) invalid('Unknown branch: ' + branchId);
    const blend = { mode, opacity };
    commit({ ...doc, branches: doc.branches.map((b) => b.id === branchId ? { ...b, blend } : b) });
    return { ok: true, branchId, blend };
  },
  'flow.autoArrange': () => {
    const doc = current();
    const cleared = Object.keys(doc.layout).length;
    if (cleared) commit({ ...doc, layout: {} });
    return { ok: true, cleared };
  },
  'flow.setPreviewMode': ({ mode }) => {
    state().ui({ flowPreviewMode: mode });
    return { ok: true, mode };
  },
  'shader.catalog': catalog,
  'shader.setParam': setParam,
  'shader.setParams': ({ nodeId, params }) => {
    commit(editShader(current(), nodeId, (shader) => patchShader(shader, params)));
    return { ok: true, nodeId, params };
  },
  'stretch.set': (p) => layer('stretch', p),
  'hud.set': (p) => layer('hud', p),
  'typo.set': (p) => layer('typo', p),
  'signal.connect': addMod,
  'lfo.set': (p) => {
    const doc = current();
    const lfo = { ...DEFAULT_LFO, ...doc.lfo, ...p };
    if (Object.keys(p).length) commit({ ...doc, lfo });
    return { ok: true, lfo };
  },
  'mod.list': () => ({
    ok: true, modulators: current().mods.map(({ id, node, src, key, amount }) => ({ modId: id, source: src, nodeId: node, key, amount })),
  }),
  'mod.add': addMod,
  'mod.remove': ({ modId }) => {
    if (!current().mods.some((m) => m.id === modId)) invalid('Unknown modulator: ' + modId);
    state().modRemove(modId);
    return { ok: true, modId };
  },
  'timeline.seek': seek,
  'timeline.playPause': ({ playing = !state().playing }) => {
    state().ui({ playing });
    return { ok: true, playing };
  },
  'timeline.setStillDuration': ({ seconds }) => {
    const duration = seconds === 'match_audio' ? state().audio?.duration : seconds;
    if (duration === undefined) invalid('No audio loaded');
    if (duration < 0.5 || duration > 180) invalid('Still duration must be 0.5–180 seconds');
    commit(current(), { stillSeconds: duration });
    return { ok: true, seconds: duration };
  },
  'marker.list': markerList,
  'marker.add': ({ name, at = runtime.time, lookId }) => {
    const doc = current();
    if (at > runtime.duration) invalid('Marker outside timeline');
    commit(putMarker(doc, at, name, lookId ? buildLook(findLook(lookId), doc) : doc));
    return markerList();
  },
  'marker.remove': ({ at }) => {
    const doc = current();
    const markers = doc.markers.filter((m) => m.at !== at);
    if (markers.length === doc.markers.length) invalid('Unknown marker time');
    commit({ ...doc, markers });
    return markerList();
  },
  'mask.set': mask,
  'mask.setParams': mask,
  'mask.invert': ({ nodeId, invert }) => mask({ nodeId, invert: invert ?? !locate(current(), nodeId).node.shader?.p.fxInvert }),
  'pen.addStroke': ({ points, width }) => {
    const doc = current();
    const pen = { width: width ?? doc.pen.width, strokes: [...doc.pen.strokes, points] };
    commit({ ...doc, pen });
    return { ok: true, strokes: pen.strokes.length, width: pen.width };
  },
  'pen.clear': () => {
    if (current().pen.strokes.length) state().clearStrokes();
    return { ok: true, strokes: 0 };
  },
  'render.still': renderStill,
  'render.lookComparison': compareLooks,
  'look.applyRecipe': (recipe) => {
    const { doc, nodeIds } = buildRecipe(current(), recipe, image());
    commit(doc, { resetLook: true });
    return { ok: true, nodeIds, nodes: doc.pipeline.map(nodeSummary), docVersion: stateVersion() };
  },
  'look.save': saveLook,
  'document.export': () => {
    const json = JSON.stringify({ format: 'fract-document', version: 1, doc: current(), seconds: state().stillSeconds });
    if (json.length > 6_000_000 || new Blob([JSON.stringify({ json })]).size > 8 * 1024 * 1024 - 1024) {
      throw new RpcError('DOCUMENT_TOO_LARGE', 'Document exceeds the bridge message limit');
    }
    return { ok: true, json };
  },
  'document.import': importDocument,
  'history.undo': () => {
    const changed = state().past.length > 0;
    state().undo();
    return { ok: true, changed };
  },
  'history.redo': () => {
    const changed = state().future.length > 0;
    state().redo();
    return { ok: true, changed };
  },
};

export const METHODS: Record<string, (params: unknown) => unknown> = {
  ping: () => ({ ok: true, app: APP_VERSION, protocol: 1 }),
};
for (const method of Object.keys(handlers) as Method[]) {
  METHODS[method] = (params) => {
    const result = inputs[method].safeParse(params);
    if (!result.success) invalid(result.error.message.slice(0, 500));
    // Both entries are indexed by the same allowlisted key.
    const run = handlers[method] as (p: Args<Method>) => unknown;
    return run(result.data);
  };
}

export const reflectState = (): unknown => getState({});
