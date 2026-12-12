// 브리지 메서드 구현 — 전부 기존 스토어 액션과 엔진 API 를 부른다(새 상태 저장 없음).
// DOM 클릭·eval·임의 스크립트 경로는 없다. 서버는 화이트리스트된 메서드만 요청할 수 있다.
import { engine } from '../engine/engine';
import { modTargets } from '../engine/mods';
import { MASK, MASK_LABELS, MASK_PARAMS, maskControls } from '../fx/params';
import { runtime } from '../state/runtime';
import { LOOKS } from '../state/looks';
import { SAMPLES } from '../state/presets';
import { SHADER_DEFS, SHADER_ORDER } from '../state/shaderDefs';
import { useStore } from '../state/store';
import type { ModSource, NodeType, PipeNode, ShaderKind } from '../state/types';
import * as G from '../state/graph';
import { APP_VERSION } from '../version';

export class RpcError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

type Params = Record<string, unknown>;

const str = (p: Params, k: string): string => {
  const v = p[k];
  if (typeof v !== 'string' || !v) throw new RpcError('BAD_PARAMS', `'${k}' 문자열이 필요합니다`);
  return v;
};
const numArgs = (p: Params, k: string, def?: number): number => {
  const v = p[k];
  if (v === undefined && def !== undefined) return def;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RpcError('BAD_PARAMS', `'${k}' 숫자가 필요합니다`);
  return v;
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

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
  return { kind: s.kind, name: s.name, w: s.w, h: s.h, duration: round(s.duration, 2), hasAlpha: s.hasAlpha };
}

/** fract_get_state — 기본은 compact. verbose 면 파라미터까지 포함한다 */
function getState(p: Params): unknown {
  const st = useStore.getState();
  const d = st.doc;
  const nodeId = typeof p.nodeId === 'string' ? p.nodeId : undefined;
  const verbose = p.verbose === true;
  const find = (id: string) => G.locate(d, id)?.node ?? null;
  const detail = (n: PipeNode) => {
    if (!verbose) return nodeSummary(n);
    const base = nodeSummary(n);
    if (n.type === 'shader' && n.shader) {
      return { ...base, params: n.shader.p, colors: n.shader.c };
    }
    return base;
  };
  const out: Record<string, unknown> = {
    ok: true,
    app: APP_VERSION,
    protocol: 1,
    docVersion: stateVersion(),
    source: sourceSummary(),
    ui: {
      view: st.view,
      tab: st.tab,
      lookId: st.lookId,
      shaderSel: st.shaderSel,
      playing: st.playing,
      bypass: st.bypass,
    },
    runtime: { time: round(runtime.time, 3), duration: round(runtime.duration, 3), fps: Math.round(runtime.fps) },
    chains: [
      { id: 'main', nodes: d.pipeline.map(detail) },
      ...d.branches.map((b) => ({ id: b.id, name: b.name, nodes: b.pipeline.map(detail) })),
    ],
    loose: d.loose.map(detail),
    mods: d.mods.slice(0, 32).map((m) => ({ id: m.id, src: m.src, node: m.node, key: m.key, amount: round(m.amount) })),
    lfo: d.lfo ? { wave: d.lfo.wave, speed: d.lfo.speed, phase: d.lfo.phase } : null,
    pen: { strokes: d.pen.strokes.length, width: d.pen.width },
  };
  if (nodeId) {
    const n = find(nodeId);
    if (!n) throw new RpcError('NODE_NOT_FOUND', `노드 ${nodeId} 를 찾을 수 없습니다. fract_get_state 로 다시 확인하세요.`);
    out.node = { ...nodeSummary(n), params: n.type === 'shader' ? n.shader?.p : undefined };
  }
  return out;
}

function listLooks(p: Params): unknown {
  const q = typeof p.query === 'string' ? p.query.toLowerCase() : '';
  const cat = typeof p.cat === 'string' ? p.cat : '';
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

async function loadSample(p: Params): Promise<unknown> {
  const st = useStore.getState();
  let file = typeof p.file === 'string' ? p.file : '';
  if (!file && typeof p.index === 'number') file = SAMPLES[p.index]?.file ?? '';
  const sample = SAMPLES.find((s) => s.file === file || s.file.replace(/\.[^.]+$/, '') === file);
  if (!sample) throw new RpcError('SAMPLE_NOT_FOUND', `샘플을 찾을 수 없습니다: ${file || p.index}`);
  await engine.loadUrl(`./samples/${sample.file}`, sample.file, { muted: sample.kind === 'video' });
  if (typeof p.lookId === 'string') st.applyLook(p.lookId);
  return { ok: true, source: sourceSummary(), lookId: useStore.getState().lookId };
}

function applyLook(p: Params): unknown {
  const id = str(p, 'lookId');
  const st = useStore.getState();
  if (!LOOKS.some((l) => l.id === id)) {
    throw new RpcError('LOOK_NOT_FOUND', `룩 ${id} 가 없습니다. fract_list_looks 로 목록을 확인하세요.`);
  }
  st.applyLook(id);
  const d = useStore.getState().doc;
  return { ok: true, lookId: id, nodeCount: d.pipeline.length, docVersion: stateVersion() };
}

function addNode(p: Params): unknown {
  const type = str(p, 'type') as NodeType;
  if (!['stretch', 'typo', 'hud', 'shader'].includes(type)) {
    throw new RpcError('BAD_PARAMS', `type 은 stretch | typo | hud | shader 입니다`);
  }
  let kind: ShaderKind | undefined;
  if (type === 'shader') {
    kind = typeof p.kind === 'string' ? (p.kind as ShaderKind) : 'rim';
    if (!SHADER_ORDER.includes(kind)) {
      throw new RpcError('BAD_PARAMS', `알 수 없는 이펙트 kind: ${String(kind)} (SHADER_ORDER ${SHADER_ORDER.length}종)`);
    }
  }
  const st = useStore.getState();
  const chain = typeof p.chain === 'string' ? p.chain : G.MAIN;
  const after = typeof p.after === 'string' ? p.after : undefined;
  const pos = p.pos && typeof p.pos === 'object' ? (p.pos as { x: number; y: number }) : undefined;
  // 코어 싱글턴은 이미 있으면 같은 노드를 재사용한다(중복 카드 방지)
  if (type !== 'shader') {
    const existing = G.locate(st.doc, type)?.node ?? st.doc.branches.flatMap((b) => b.pipeline).find((n) => n.type === type);
    if (existing) {
      st.setNode(existing.id, { enabled: true });
      return { ok: true, nodeId: existing.id, chain: G.locate(st.doc, existing.id)?.chain ?? chain, reused: true };
    }
  }
  const id = st.flowAdd({ type, kind }, { at: after ? { chain, after } : undefined, pos });
  if (p.enabled === false) st.setNode(id, { enabled: false });
  return { ok: true, nodeId: id, chain: G.locate(useStore.getState().doc, id)?.chain ?? chain, kind: kind ?? null };
}

function setParam(p: Params): unknown {
  const nodeId = str(p, 'nodeId');
  const key = str(p, 'key');
  const st = useStore.getState();
  const node = G.locate(st.doc, nodeId)?.node;
  if (!node) throw new RpcError('NODE_NOT_FOUND', `노드 ${nodeId} 를 찾을 수 없습니다`);
  const raw = p.value;
  const value = typeof raw === 'boolean' ? (raw ? 1 : 0) : raw;

  if (node.type === 'stretch' || node.type === 'typo' || node.type === 'hud') {
    const bag = node.type === 'stretch' ? st.doc.stretch : node.type === 'typo' ? st.doc.typo : st.doc.hud;
    if (!(key in bag)) throw new RpcError('BAD_PARAMS', `${node.type} 에 '${key}' 파라미터가 없습니다`);
    const patch = { [key]: value } as Partial<import('../state/types').StretchParams> &
      Partial<import('../state/types').TypoParams> &
      Partial<import('../state/types').HudParams>;
    if (node.type === 'stretch') st.setStretch(patch);
    else if (node.type === 'typo') st.setTypo(patch);
    else st.setHud(patch);
    return { ok: true, nodeId, key, value };
  }

  if (!node.shader) throw new RpcError('BAD_PARAMS', `${nodeId} 는 셰이더 노드가 아닙니다`);
  const kind = node.shader.kind;
  const def = SHADER_DEFS[kind];
  if (key === 'kind') {
    const next = String(value) as ShaderKind;
    if (!SHADER_ORDER.includes(next)) throw new RpcError('BAD_PARAMS', `알 수 없는 이펙트 kind: ${next}`);
    st.setShaderKind(nodeId, next);
    return { ok: true, nodeId, key, value: next };
  }
  if (key === 'enabled') {
    st.setNode(nodeId, { enabled: value !== 0 && value !== false });
    return { ok: true, nodeId, key, value: value !== 0 };
  }
  if (key === 'mix') {
    const v = clamp(Number(value), 0, 1);
    st.setShaderMix(nodeId, v);
    return { ok: true, nodeId, key, value: v };
  }
  const color = def.colors.find((c) => c.key === key);
  if (color) {
    const v = String(value);
    if (!/^#[0-9a-f]{6}$/i.test(v)) throw new RpcError('BAD_PARAMS', `색상은 #rrggbb 형식입니다: ${v}`);
    st.setShaderColor(nodeId, key, v.toLowerCase());
    return { ok: true, nodeId, key, value: v.toLowerCase() };
  }
  const pdef = def.params.find((d) => d.key === key) ?? Object.values(MASK_PARAMS).find((d) => d.key === key);
  if (!pdef) throw new RpcError('BAD_PARAMS', `${kind} 에 '${key}' 파라미터가 없습니다`);
  let v = clamp(Number(value), pdef.min, pdef.max);
  if (pdef.options || pdef.toggle) v = Math.round(v);
  st.setShaderParam(nodeId, key, v);
  return { ok: true, nodeId, key, value: v };
}

const MASK_BY_NAME: Record<string, number> = {
  off: MASK.off,
  luma: MASK.luma,
  color: MASK.color,
  track: MASK.track,
  shape: MASK.shape,
  subject: MASK.subject,
};

function setMask(p: Params): unknown {
  const nodeId = str(p, 'nodeId');
  const st = useStore.getState();
  const node = G.locate(st.doc, nodeId)?.node;
  if (!node?.shader) throw new RpcError('NODE_NOT_FOUND', `셰이더 노드 ${nodeId} 를 찾을 수 없습니다`);
  const modeName = typeof p.mode === 'string' ? p.mode.toLowerCase() : '';
  const mode = MASK_BY_NAME[modeName];
  if (mode === undefined) throw new RpcError('BAD_PARAMS', `mode 는 off | luma | color | track | shape | subject 입니다`);
  if (mode === MASK.subject && useStore.getState().source?.kind !== 'image') {
    throw new RpcError('BAD_PARAMS', 'AI Subject 마스크는 정지 이미지에서만 쓸 수 있습니다');
  }
  st.setShaderParam(nodeId, 'fxMask', mode);
  const applied: Record<string, number> = {};
  const allowed = new Set(maskControls({ ...node.shader.p, fxMask: mode }).map((d) => d.key));
  if (p.params && typeof p.params === 'object') {
    for (const [k, v] of Object.entries(p.params as Params)) {
      const pdef = Object.values(MASK_PARAMS).find((d) => d.key === k);
      if (!pdef || typeof v !== 'number') continue;
      const val = clamp(pdef.options || pdef.toggle ? Math.round(v) : v, pdef.min, pdef.max);
      st.setShaderParam(nodeId, k, val);
      applied[k] = val;
    }
  }
  if (typeof p.invert === 'boolean') {
    st.setShaderParam(nodeId, 'fxInvert', p.invert ? 1 : 0);
    applied.fxInvert = p.invert ? 1 : 0;
  }
  if (typeof p.feather === 'number') {
    const v = clamp(p.feather, 0, 1);
    st.setShaderParam(nodeId, 'fxFeather', v);
    applied.fxFeather = v;
  }
  if (Array.isArray(p.brush)) {
    const strokes = (p.brush as unknown[])
      .filter((s): s is number[] => Array.isArray(s) && s.length >= 2 && s.every((n) => typeof n === 'number'))
      .map((s) => s.slice(0, 4096));
    if (mode !== MASK.shape) throw new RpcError('BAD_PARAMS', 'brush 경로는 mode:"shape" 일 때만 씁니다');
    if (node.shader.p.fxShape !== 2) st.setShaderParam(nodeId, 'fxShape', 2);
    st.mutate(
      (d) => G.updateNode(d, nodeId, (n) => (n.shader ? { ...n, shader: { ...n.shader, brush: strokes } } : n)),
      { fresh: true },
    );
  }
  const cur = G.locate(useStore.getState().doc, nodeId)?.node?.shader;
  return {
    ok: true,
    nodeId,
    mask: MASK_LABELS[mode],
    params: { ...applied, ...(cur ? cur.p : {}) },
    brushStrokes: cur?.brush?.length ?? 0,
    controls: [...allowed],
  };
}

const SIGNAL_SOURCES: ModSource[] = ['lfo', 'bass', 'treble', 'level', 'motion', 'trackX', 'trackY'];

function connectSignal(p: Params): unknown {
  const source = str(p, 'source') as ModSource;
  if (!SIGNAL_SOURCES.includes(source)) throw new RpcError('BAD_PARAMS', `source 는 ${SIGNAL_SOURCES.join(' | ')} 입니다`);
  const nodeId = str(p, 'nodeId');
  const key = str(p, 'key');
  const amount = clamp(numArgs(p, 'amount', 0.5), -1, 1);
  const st = useStore.getState();
  const node = G.locate(st.doc, nodeId)?.node;
  if (!node) throw new RpcError('NODE_NOT_FOUND', `노드 ${nodeId} 를 찾을 수 없습니다`);
  const target = modTargets(node).find((t) => t.key === key);
  if (!target) {
    throw new RpcError('BAD_PARAMS', `${key} 는 이 노드의 신호 대상이 아닙니다: ${modTargets(node).map((t) => t.key).join(', ')}`);
  }
  const id = st.modAdd(source, nodeId, key, amount);
  return { ok: true, modId: id, target: { nodeId, key, min: target.min, max: target.max } };
}

function autoArrange(): unknown {
  const st = useStore.getState();
  const before = Object.keys(st.doc.layout).length;
  st.mutate((d) => ({ ...d, layout: {} }), { fresh: true });
  return { ok: true, cleared: before, note: '캔버스 줌·패닝과 카메라(Fit)는 건드리지 않습니다' };
}

export const METHODS: Record<string, (params: Params) => unknown | Promise<unknown>> = {
  'state.get': getState,
  'looks.list': listLooks,
  'source.loadSample': loadSample,
  'look.apply': applyLook,
  'flow.addNode': addNode,
  'shader.setParam': setParam,
  'mask.set': setMask,
  'signal.connect': connectSignal,
  'flow.autoArrange': autoArrange,
  'ping': () => ({ ok: true, app: APP_VERSION, protocol: 1 }),
};

/** 브리지가 문서로 보내는 compact 스냅샷(콘솔 인스펙터·fract_get_state 공용) */
export const reflectState = (): unknown => getState({});

export const BRIDGE_CAPABILITIES = ['state', 'looks', 'flow', 'mask', 'signal', 'sample'];
