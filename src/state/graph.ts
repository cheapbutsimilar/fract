// Flow 2.0 그래프 연산 (순수 함수). Doc 의 메인 체인(pipeline)·분기(branches)·떠 있는 노드(loose)·와이어(mods)·좌표(layout)를 다룬다.
// 모든 함수는 새 Doc 을 반환한다 — store.mutate 로 감싸 undo/redo·자동 저장 대상이 된다.
import { defaultShader, SHADER_DEFS } from './shaderDefs';
import type { Branch, Doc, ModSource, NodePos, NodeType, PipeNode, ShaderKind } from './types';

export const MAIN = 'main';
export const LOOSE = 'loose';
/** 그래프의 고정 노드 id */
export const SOURCE_ID = 'source';
export const LFO_ID = 'lfo';
export const AUDIO_ID = 'audio';
export const OUTPUT_ID = 'output';
export const branchOutId = (branchId: string): string => `out:${branchId}`;

let uidCounter = 0;
/**
 * 충돌 없는 id. 자동 저장된 Doc 을 다시 불러와도 겹치지 않도록 카운터가 아니라 난수(crypto)를 쓴다.
 * prefix 와 난수 사이에 구분자를 둬 'sh1'+'ab' / 'sh1a'+'b' 같은 모호함도 없앤다.
 */
export function uid(prefix: string): string {
  let r = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') r = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  } catch {
    /* 비보안 컨텍스트 등 — 아래 대체 경로 */
  }
  if (!r) {
    r = (Date.now().toString(36) + (++uidCounter).toString(36) + Math.random().toString(36).slice(2, 10)).slice(-14);
  }
  return `${prefix}_${r}`;
}

const uidPrefix = (n: PipeNode): string => (n.type === 'shader' ? 'sh' : n.type);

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

export function outputNodes(doc: Doc): PipeNode[] {
  return [...doc.pipeline, ...doc.branches.flatMap((b) => b.blend?.opacity ? b.pipeline : [])];
}

export function isGenerator(n: PipeNode): boolean {
  return !!n.shader && SHADER_DEFS[n.shader.kind].cat === 'generator';
}

export function hasGenerator(doc: Doc): boolean {
  return outputNodes(doc).some(n => n.enabled && isGenerator(n));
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

export function withChain(doc: Doc, chain: string, list: PipeNode[]): Doc {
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
  if (!chainNodes(doc, chain)) return doc;
  let d = doc;
  let n = node;
  if (chain !== MAIN && isCoreSingleton(n)) {
    // 원본 싱글턴은 메인을 떠나지 않는다 — 옮겨 가는 쪽이 새 id 를 받는다
    if (locate(d, n.id)) {
      const r = releaseCore(d, n.id);
      d = r.doc;
      n = { ...n, id: r.id };
    } else n = { ...n, id: uid(n.type) };
  }
  if (locate(d, n.id)) d = detach(d, n.id).doc;
  // 메인으로 들어오는 코어 타입 노드: 메인에 꺼진 자리표시 원본(좌표·와이어 없음)만 있으면 그것을 치우고
  // 들어오는 노드가 원본 id 를 물려받는다 — 연결 끊기 → 다시 연결 왕복 시 같은 레이어가 둘이 되지 않게
  let phIdx = -1;
  if (chain === MAIN && n.type !== 'shader' && n.id !== n.type) {
    const ph = d.pipeline.findIndex((x) => x.id === n.type);
    const p = ph >= 0 ? d.pipeline[ph] : null;
    if (p && !p.enabled && !(p.id in d.layout) && !d.mods.some((m) => m.node === p.id)) {
      d = moveRefs({ ...d, pipeline: d.pipeline.filter((_, i) => i !== ph) }, n.id, n.type);
      n = { ...n, id: n.type };
      phIdx = ph;
    }
  }
  const list = chainNodes(d, chain)!;
  const idx =
    after === SOURCE_ID ? 0 : phIdx >= 0 && after === n.id ? phIdx : list.findIndex((x) => x.id === after) + 1;
  const next = list.slice();
  next.splice(idx <= 0 && after !== SOURCE_ID ? next.length : idx, 0, n);
  return ensureSingletons(withChain(d, chain, next));
}

/** 원본 싱글턴 레이어(id === type) — Studio 패널이 이 id 로 찾으므로 항상 메인 체인에 있어야 한다 */
export const CORE_TYPES = ['stretch', 'typo', 'hud'] as const;
export const isCoreSingleton = (n: PipeNode): boolean => n.type !== 'shader' && n.id === n.type;

/** 노드 id 를 바꾸면서 좌표·와이어도 새 id 로 옮긴다 */
function moveRefs(doc: Doc, from: string, to: string): Doc {
  const layout = { ...doc.layout };
  if (from in layout) {
    layout[to] = layout[from];
    delete layout[from];
  }
  return { ...doc, layout, mods: doc.mods.map((m) => (m.node === from ? { ...m, node: to } : m)) };
}

/** chain/index 위치의 노드 id 를 바꾼다. refs=true 면 좌표·와이어도 함께 옮긴다. */
function renameAt(doc: Doc, chain: string, index: number, to: string, refs: boolean): Doc {
  const list = chainNodes(doc, chain)!.slice();
  const from = list[index].id;
  list[index] = { ...list[index], id: to };
  const d = withChain(doc, chain, list);
  return refs ? moveRefs(d, from, to) : d;
}

/**
 * 원본 싱글턴이 메인을 떠나려 할 때(연결 끊기·다른 체인으로 이동): 떠나는 노드는 새 id 를 받고(좌표·와이어 이동),
 * 메인에는 원본 id 가 남는다 — 같은 타입의 다른 노드가 메인에 있으면 그 노드가 원본 id 를 물려받고,
 * 없으면 같은 자리에 꺼진 원본을 둔다. 반환 id 는 떠나는 노드의 (새) id.
 */
function releaseCore(doc: Doc, id: string): { doc: Doc; id: string } {
  const loc = locate(doc, id);
  if (!loc || loc.chain !== MAIN || !isCoreSingleton(loc.node)) return { doc, id };
  const t = loc.node.type;
  const newId = uid(t);
  let d = renameAt(doc, MAIN, loc.index, newId, true);
  const heir = d.pipeline.findIndex((n, i) => i !== loc.index && n.type === t);
  if (heir >= 0) d = renameAt(d, MAIN, heir, t, true);
  else {
    const pipeline = d.pipeline.slice();
    pipeline.splice(loc.index + 1, 0, { id: t, type: t, enabled: false });
    d = { ...d, pipeline };
  }
  return { doc: d, id: newId };
}

/** 연결 끊기: 체인에서 빼서 떠 있는 노드로 */
export function disconnectNode(doc: Doc, id: string): Doc {
  const loc = locate(doc, id);
  if (!loc || loc.chain === LOOSE) return doc;
  const r = releaseCore(doc, id);
  const { doc: d, node } = detach(r.doc, r.id);
  return node ? { ...d, loose: [...d.loose, node] } : doc;
}

/** 삭제: 노드·와이어·좌표 제거. 원본 싱글턴은 지우지 않고 그 자리에서 끈다(바이패스). */
export function deleteNode(doc: Doc, id: string): Doc {
  const loc = locate(doc, id);
  if (!loc) return doc;
  if (isCoreSingleton(loc.node) && loc.chain === MAIN) return updateNode(doc, id, (n) => ({ ...n, enabled: false }));
  if (loc.chain !== MAIN && loc.chain !== LOOSE && chainNodes(doc, loc.chain)?.length === 1) {
    return removeBranch(doc, loc.chain);
  }
  const { doc: d } = detach(doc, id);
  const layout = { ...d.layout };
  delete layout[id];
  return ensureSingletons({ ...d, mods: d.mods.filter((m) => m.node !== id), layout });
}

function cloneNode(n: PipeNode): PipeNode {
  return {
    ...n,
    id: uid(uidPrefix(n)),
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

/** 새 노드. 싱글턴 타입은 원본 id 가 그래프에 없고 메인에 들어갈 때만 원본 id 를 쓴다(Studio 패널과 연동). */
export function makeNode(doc: Doc, spec: NewNodeSpec, chain: string = MAIN): PipeNode {
  if (spec.type === 'shader') return { id: uid('sh'), type: 'shader', enabled: true, shader: defaultShader(spec.kind ?? 'rim') };
  const taken = chain !== MAIN || !!locate(doc, spec.type);
  return { id: taken ? uid(spec.type) : spec.type, type: spec.type, enabled: true };
}

/** 노드 추가: at 이 있으면 그 자리에, 없으면 메인 체인 끝에. pos 가 있으면 그 좌표에 둔다. */
export function addNode(
  doc: Doc,
  spec: NewNodeSpec,
  opts?: { pos?: NodePos; at?: { chain: string; after: string } },
): { doc: Doc; id: string } {
  let node = makeNode(doc, spec, opts?.at?.chain ?? MAIN);
  let d: Doc;
  if (opts?.at) d = insertNode(doc, node, opts.at.chain, opts.at.after);
  else d = { ...doc, pipeline: [...doc.pipeline, node] };
  // 꺼진 싱글턴을 대체할 때 insertNode가 원본 ID를 물려준다.
  if (!locate(d, node.id) && opts?.at?.chain === MAIN && node.type !== 'shader') {
    node = d.pipeline.find((n) => n.id === node.type && n.enabled) ?? node;
  }
  if (!locate(d, node.id)) {
    if (isCoreSingleton(node)) node = { ...node, id: uid(node.type) };
    d = { ...doc, loose: [...doc.loose, node] };
  }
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
  // 원본 싱글턴은 메인에만 있으므로(ensureSingletons) 분기와 함께 사라지지 않는다. 혹시 빠졌으면 메인에 다시 채운다.
  return ensureSingletons({
    ...doc,
    branches: doc.branches.filter((x) => x.id !== id),
    mods: doc.mods.filter((m) => !gone.has(m.node)),
    layout,
  });
}

/**
 * 불변식: 원본 싱글턴 id(stretch/typo/hud)는 메인 체인에 정확히 하나씩(id === type) 있다.
 * - 메인 밖(분기·떠 있는 노드)이나 다른 타입이 원본 id 를 쓰고 있으면 새 id 를 준다.
 *   메인에 원본이 없을 때는 그 노드가 좌표·와이어를 가져가고, 있으면 좌표·와이어는 메인 원본에 남는다.
 * - 메인에 원본이 없으면 같은 타입의 첫 메인 노드가 원본 id 를 물려받고, 그것도 없으면 꺼진 원본을 끝에 붙인다.
 */
export function ensureSingletons(doc: Doc): Doc {
  let d = doc;
  for (const t of CORE_TYPES) {
    const core = d.pipeline.findIndex((n) => n.id === t && n.type === t);
    const strays: { chain: string; index: number }[] = [];
    d.pipeline.forEach((n, i) => {
      if (n.id === t && i !== core) strays.push({ chain: MAIN, index: i });
    });
    for (const b of d.branches)
      b.pipeline.forEach((n, i) => {
        if (n.id === t) strays.push({ chain: b.id, index: i });
      });
    d.loose.forEach((n, i) => {
      if (n.id === t) strays.push({ chain: LOOSE, index: i });
    });
    let refsFree = core < 0;
    for (const p of strays) {
      const n = chainNodes(d, p.chain)![p.index];
      d = renameAt(d, p.chain, p.index, uid(uidPrefix(n)), refsFree);
      refsFree = false;
    }
    if (core >= 0) continue;
    const heir = d.pipeline.findIndex((n) => n.type === t);
    if (heir >= 0) d = renameAt(d, MAIN, heir, t, true);
    else d = { ...d, pipeline: [...d.pipeline, { id: t, type: t, enabled: false }] };
  }
  return d;
}

/** 중복 id 정리(노드·분기·와이어). 먼저 나온 쪽(메인 → 분기 → 떠 있는 노드)이 id 와 좌표·와이어를 유지한다. */
export function dedupeIds(doc: Doc): Doc {
  const seen = new Set<string>([SOURCE_ID, AUDIO_ID, LFO_ID, OUTPUT_ID]);
  let changed = false;
  const fix = (list: PipeNode[]): PipeNode[] =>
    list.map((n) => {
      if (!seen.has(n.id)) {
        seen.add(n.id);
        return n;
      }
      changed = true;
      const id = uid(uidPrefix(n));
      seen.add(id);
      return { ...n, id };
    });
  const pipeline = fix(doc.pipeline);
  const brSeen = new Set<string>();
  const branches = doc.branches.map((b) => {
    const p = fix(b.pipeline);
    let id = b.id;
    if (brSeen.has(id)) {
      changed = true;
      id = uid('br');
    }
    brSeen.add(id);
    return p === b.pipeline && id === b.id ? b : { ...b, id, pipeline: p };
  });
  const loose = fix(doc.loose);
  const modSeen = new Set<string>();
  const mods = doc.mods.map((m) => {
    if (!modSeen.has(m.id)) {
      modSeen.add(m.id);
      return m;
    }
    changed = true;
    const id = uid('m');
    modSeen.add(id);
    return { ...m, id };
  });
  return changed ? { ...doc, pipeline, branches, loose, mods } : doc;
}

/** 저장본·룩 적용 결과 등 외부에서 온 그래프를 불변식에 맞춘다 */
export function sanitizeGraph(doc: Doc): Doc {
  return ensureSingletons(dedupeIds(doc));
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
