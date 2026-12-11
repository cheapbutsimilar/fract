// Flow 2.0 그래프 연산 (순수 함수). Doc 의 메인 체인(pipeline)·분기(branches)·떠 있는 노드(loose)·와이어(mods)·좌표(layout)를 다룬다.
// 모든 함수는 새 Doc 을 반환한다 — store.mutate 로 감싸 undo/redo·자동 저장 대상이 된다.
import { defaultShader } from './shaderDefs';
import { uid } from './presets';
import type { Branch, Doc, ModSource, NodePos, NodeType, PipeNode, ShaderKind } from './types';

export const MAIN = 'main';
export const LOOSE = 'loose';
/** 그래프의 고정 노드 id */
export const SOURCE_ID = 'source';
export const AUDIO_ID = 'audio';
export const OUTPUT_ID = 'output';
export const branchOutId = (branchId: string): string => `out:${branchId}`;

export interface ChainRef {
  id: string;
  name: string;
  pipeline: PipeNode[];
}

export interface NodeLoc {
  node: PipeNode;
  /** 'main' | branch id | 'loose' */
  chain: string;
  index: number;
}

/** 메인 + 분기 체인 (렌더 순서) */
export function chains(doc: Doc): ChainRef[] {
  return [{ id: MAIN, name: 'Main', pipeline: doc.pipeline }, ...doc.branches.map((b) => ({ id: b.id, name: b.name, pipeline: b.pipeline }))];
}

export function allNodes(doc: Doc): PipeNode[] {
  return [...doc.pipeline, ...doc.branches.flatMap((b) => b.pipeline), ...doc.loose];
}

export function locate(doc: Doc, id: string): NodeLoc | null {
  let i = doc.pipeline.findIndex((n) => n.id === id);
  if (i >= 0) return { node: doc.pipeline[i], chain: MAIN, index: i };
  for (const b of doc.branches) {
    i = b.pipeline.findIndex((n) => n.id === id);
    if (i >= 0) return { node: b.pipeline[i], chain: b.id, index: i };
  }
  i = doc.loose.findIndex((n) => n.id === id);
  if (i >= 0) return { node: doc.loose[i], chain: LOOSE, index: i };
  return null;
}

function chainNodes(doc: Doc, chain: string): PipeNode[] | null {
  if (chain === MAIN) return doc.pipeline;
  if (chain === LOOSE) return doc.loose;
  return doc.branches.find((b) => b.id === chain)?.pipeline ?? null;
}

function withChain(doc: Doc, chain: string, list: PipeNode[]): Doc {
  if (chain === MAIN) return { ...doc, pipeline: list };
  if (chain === LOOSE) return { ...doc, loose: list };
  return { ...doc, branches: doc.branches.map((b) => (b.id === chain ? { ...b, pipeline: list } : b)) };
}

/** 노드 하나를 갱신 (어느 체인에 있든) */
export function updateNode(doc: Doc, id: string, fn: (n: PipeNode) => PipeNode): Doc {
  const loc = locate(doc, id);
  if (!loc) return doc;
  const list = chainNodes(doc, loc.chain)!.slice();
  list[loc.index] = fn(list[loc.index]);
  return withChain(doc, loc.chain, list);
}

/** 그래프에서 노드를 떼어 낸다 (와이어·좌표는 유지) */
function detach(doc: Doc, id: string): { doc: Doc; node: PipeNode | null } {
  const loc = locate(doc, id);
  if (!loc) return { doc, node: null };
  const list = chainNodes(doc, loc.chain)!.filter((n) => n.id !== id);
  return { doc: withChain(doc, loc.chain, list), node: loc.node };
}

/**
 * 노드를 체인에 끼워 넣는다. after = 앞 노드 id, 또는 SOURCE_ID(체인 맨 앞).
 * chain 이 없는 분기 id 면 아무것도 하지 않는다. 이미 그래프에 있는 노드면 먼저 떼어 낸 뒤 옮긴다.
 */
export function insertNode(doc: Doc, node: PipeNode, chain: string, after: string): Doc {
  let d = doc;
  if (locate(d, node.id)) d = detach(d, node.id).doc;
  const list = chainNodes(d, chain);
  if (!list) return doc;
  const idx = after === SOURCE_ID ? 0 : list.findIndex((n) => n.id === after) + 1;
  const next = list.slice();
  next.splice(idx <= 0 && after !== SOURCE_ID ? next.length : idx, 0, node);
  return withChain(d, chain, next);
}

/** 연결 끊기: 체인에서 빼서 떠 있는 노드로 */
export function disconnectNode(doc: Doc, id: string): Doc {
  const loc = locate(doc, id);
  if (!loc || loc.chain === LOOSE) return doc;
  const { doc: d, node } = detach(doc, id);
  return node ? { ...d, loose: [...d.loose, node] } : doc;
}

/** 원본 싱글턴 레이어(id === type) — Studio 패널이 이 id 로 찾으므로 메인 체인에서 지우지 않는다 */
export const isCoreSingleton = (n: PipeNode): boolean => n.type !== 'shader' && n.id === n.type;

/** 삭제: 노드·와이어·좌표 제거. 원본 싱글턴은 연결만 끊고 끈다. */
export function deleteNode(doc: Doc, id: string): Doc {
  const loc = locate(doc, id);
  if (!loc) return doc;
  if (isCoreSingleton(loc.node)) {
    const d = disconnectNode(doc, id);
    return updateNode(d, id, (n) => ({ ...n, enabled: false }));
  }
  const { doc: d } = detach(doc, id);
  const layout = { ...d.layout };
  delete layout[id];
  return { ...d, mods: d.mods.filter((m) => m.node !== id), layout };
}

function cloneNode(n: PipeNode): PipeNode {
  return {
    ...n,
    id: uid(n.type === 'shader' ? 'sh' : n.type),
    shader: n.shader ? { ...n.shader, p: { ...n.shader.p }, c: { ...n.shader.c } } : undefined,
  };
}

/** 복제: 같은 체인의 바로 뒤에 넣고 와이어도 함께 복제한다 */
export function duplicateNode(doc: Doc, id: string): { doc: Doc; id: string | null } {
  const loc = locate(doc, id);
  if (!loc) return { doc, id: null };
  const copy = cloneNode(loc.node);
  const list = chainNodes(doc, loc.chain)!.slice();
  list.splice(loc.index + 1, 0, copy);
  let d = withChain(doc, loc.chain, list);
  const p = doc.layout[id];
  if (p) d = { ...d, layout: { ...d.layout, [copy.id]: { x: p.x + 36, y: p.y + 36 } } };
  const wires = doc.mods.filter((m) => m.node === id).map((m) => ({ ...m, id: uid('m'), node: copy.id }));
  if (wires.length) d = { ...d, mods: [...d.mods, ...wires] };
  return { doc: d, id: copy.id };
}

export interface NewNodeSpec {
  type: NodeType;
  kind?: ShaderKind;
}

/** 새 노드. 싱글턴 타입은 원본 id 가 그래프에 없으면 원본 id 를 쓴다(Studio 패널과 연동). */
export function makeNode(doc: Doc, spec: NewNodeSpec): PipeNode {
  if (spec.type === 'shader') return { id: uid('sh'), type: 'shader', enabled: true, shader: defaultShader(spec.kind ?? 'rim') };
  const taken = !!locate(doc, spec.type);
  return { id: taken ? uid(spec.type) : spec.type, type: spec.type, enabled: true };
}

/** 노드 추가: at 이 있으면 그 자리에, 없으면 메인 체인 끝에. pos 가 있으면 그 좌표에 둔다. */
export function addNode(
  doc: Doc,
  spec: NewNodeSpec,
  opts?: { pos?: NodePos; at?: { chain: string; after: string } },
): { doc: Doc; id: string } {
  const node = makeNode(doc, spec);
  let d: Doc;
  if (opts?.at) d = insertNode(doc, node, opts.at.chain, opts.at.after);
  else d = { ...doc, pipeline: [...doc.pipeline, node] };
  if (!locate(d, node.id)) d = { ...doc, loose: [...doc.loose, node] };
  if (opts?.pos) d = { ...d, layout: { ...d.layout, [node.id]: opts.pos } };
  return { doc: d, id: node.id };
}

const BRANCH_NAMES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** 분기 추가: fromNode 가 있으면 그 노드까지의 체인을 복제해 새 분기로 (비교용), 없으면 빈 분기 */
export function addBranch(doc: Doc, fromNode?: string): { doc: Doc; id: string } {
  const id = uid('br');
  let pipeline: PipeNode[] = [];
  if (fromNode) {
    const loc = locate(doc, fromNode);
    if (loc && loc.chain !== LOOSE) pipeline = chainNodes(doc, loc.chain)!.slice(0, loc.index + 1).map(cloneNode);
  }
  const used = new Set(doc.branches.map((b) => b.name));
  const name = `Branch ${[...BRANCH_NAMES].find((c) => !used.has(`Branch ${c}`)) ?? doc.branches.length + 1}`;
  const branch: Branch = { id, name, pipeline };
  return { doc: { ...doc, branches: [...doc.branches, branch] }, id };
}

export function removeBranch(doc: Doc, id: string): Doc {
  const b = doc.branches.find((x) => x.id === id);
  if (!b) return doc;
  const gone = new Set(b.pipeline.map((n) => n.id));
  const layout = { ...doc.layout };
  for (const n of gone) delete layout[n];
  delete layout[branchOutId(id)];
  return {
    ...doc,
    branches: doc.branches.filter((x) => x.id !== id),
    mods: doc.mods.filter((m) => !gone.has(m.node)),
    layout,
  };
}

/** 원본 싱글턴(stretch/typo/hud)이 메인 체인 어딘가에 있도록 보장한다(꺼진 채로) */
export function ensureSingletons(doc: Doc): Doc {
  let d = doc;
  for (const t of ['stretch', 'typo', 'hud'] as const) {
    if (d.pipeline.some((n) => n.type === t)) continue;
    const loc = locate(d, t);
    if (loc) {
      // 원본 id 가 분기·떠 있는 곳에 있으면 그대로 두고 메인에는 꺼진 복제본을 둔다
      d = { ...d, pipeline: [...d.pipeline, { id: uid(t), type: t, enabled: false }] };
    } else d = { ...d, pipeline: [...d.pipeline, { id: t, type: t, enabled: false }] };
  }
  return d;
}

/** 분기를 메인으로 승격(메인 체인과 맞바꿈) */
export function promoteBranch(doc: Doc, id: string): Doc {
  const b = doc.branches.find((x) => x.id === id);
  if (!b) return doc;
  const swapped: Doc = {
    ...doc,
    pipeline: b.pipeline,
    branches: doc.branches.map((x) => (x.id === id ? { ...x, pipeline: doc.pipeline } : x)),
  };
  return ensureSingletons(swapped);
}

export function addMod(doc: Doc, src: ModSource, node: string, key: string, amount = 0.5): { doc: Doc; id: string } {
  const existing = doc.mods.find((m) => m.src === src && m.node === node && m.key === key);
  if (existing) return { doc, id: existing.id };
  const id = uid('m');
  return { doc: { ...doc, mods: [...doc.mods, { id, src, node, key, amount }] }, id };
}

export function setModAmount(doc: Doc, id: string, amount: number): Doc {
  return { ...doc, mods: doc.mods.map((m) => (m.id === id ? { ...m, amount: Math.max(-1, Math.min(1, amount)) } : m)) };
}

export function removeMod(doc: Doc, id: string): Doc {
  return { ...doc, mods: doc.mods.filter((m) => m.id !== id) };
}

export function setPos(doc: Doc, id: string, pos: NodePos): Doc {
  return { ...doc, layout: { ...doc.layout, [id]: pos } };
}
