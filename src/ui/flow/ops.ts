// Flow 캔버스 복합 편집(한 번의 undo 스텝으로 묶는다). 순수 그래프 연산은 src/state/graph.ts.
import * as G from '../../state/graph';
import { useStore } from '../../state/store';
import type { Doc, NodePos } from '../../state/types';
import { CARD_W, COL_GAP } from './constants';
import { autoLayout, keepPlaced, resolvePositions, type SizeFn } from './layout';

const st = () => useStore.getState();

/** 'source' | 'output' | 'out:<branch>' | 파이프 노드 */
export function chainOf(doc: Doc, id: string): string | null {
  if (id === G.SOURCE_ID || id === G.AUDIO_ID) return null;
  if (id === G.OUTPUT_ID) return G.MAIN;
  if (id.startsWith('out:')) return id.slice(4);
  return G.locate(doc, id)?.chain ?? null;
}

const chainList = (doc: Doc, chain: string) => (chain === G.MAIN ? doc.pipeline : (doc.branches.find((b) => b.id === chain)?.pipeline ?? []));

/** 새 분기 + (선택) 시작 노드. 분기 출력 카드 좌표를 함께 둔다. */
function withBranch(d: Doc, outPos?: NodePos): { doc: Doc; id: string } {
  const r = G.addBranch(d);
  return { doc: outPos ? G.setPos(r.doc, G.branchOutId(r.id), outPos) : r.doc, id: r.id };
}

/**
 * 이미지 와이어 연결: from(출력 포트) → to(입력 포트).
 * - 체인 안의 X → T : T 를 X 의 체인에서 X 바로 뒤로 옮긴다
 * - Source → T : T 를 그 체인 맨 앞으로 (떠 있는 노드면 새 분기)
 * - 떠 있는 X → 체인 안의 T : X 를 T 바로 앞에 끼운다 / 떠 있는 X → 떠 있는 T : 새 분기 [X, T]
 * - X → Output / Branch Output : X 를 그 체인 끝으로
 * 반환: 변화가 있었는지
 */
export function connectImage(from: string, to: string): boolean {
  const doc = st().doc;
  if (from === to || to === G.SOURCE_ID || to === G.AUDIO_ID || from === G.AUDIO_ID) return false;
  if (from === G.OUTPUT_ID || from.startsWith('out:')) return false;
  const before = doc;
  const toChain = chainOf(doc, to);
  const isOut = to === G.OUTPUT_ID || to.startsWith('out:');

  st().mutate(
    (d) => {
      const fromLoc = from === G.SOURCE_ID ? null : G.locate(d, from);
      if (from !== G.SOURCE_ID && !fromLoc) return d;
      if (isOut) {
        if (!toChain || from === G.SOURCE_ID) return d;
        const list = chainList(d, toChain).filter((n) => n.id !== from);
        const last = list.length ? list[list.length - 1].id : G.SOURCE_ID;
        if (fromLoc!.chain === toChain && chainList(d, toChain).at(-1)?.id === from) return d;
        return G.insertNode(d, fromLoc!.node, toChain, last);
      }
      const toLoc = G.locate(d, to);
      if (!toLoc) return d;
      if (from === G.SOURCE_ID) {
        if (toLoc.chain === G.LOOSE) {
          const b = withBranch(d);
          return G.insertNode(b.doc, toLoc.node, b.id, G.SOURCE_ID);
        }
        return toLoc.index === 0 ? d : G.insertNode(d, toLoc.node, toLoc.chain, G.SOURCE_ID);
      }
      const fl = fromLoc!;
      if (fl.chain !== G.LOOSE) {
        // 이미 바로 뒤에 연결되어 있으면 그대로
        if (toLoc.chain === fl.chain && toLoc.index === fl.index + 1) return d;
        return G.insertNode(d, toLoc.node, fl.chain, from);
      }
      if (toLoc.chain !== G.LOOSE) {
        const prev = toLoc.index > 0 ? chainList(d, toLoc.chain)[toLoc.index - 1].id : G.SOURCE_ID;
        return G.insertNode(d, fl.node, toLoc.chain, prev);
      }
      const b = withBranch(d);
      const d1 = G.insertNode(b.doc, fl.node, b.id, G.SOURCE_ID);
      return G.insertNode(d1, toLoc.node, b.id, from);
    },
    { fresh: true },
  );
  return st().doc !== before;
}

/** 출력 포트에서 빈 곳으로 끌어 놓았을 때 추가 대상 */
export type AddTarget =
  | { kind: 'free' }
  | { kind: 'after'; chain: string; after: string }
  /** 떠 있는 노드 뒤 → 새 분기 [X, 새 노드] */
  | { kind: 'looseAfter'; from: string }
  /** 이미 만든 빈 분기의 맨 앞 */
  | { kind: 'branch'; branch: string };

/** 노드 추가 (위치 + 대상). 새 노드 id 반환 */
export function addNodeAt(spec: G.NewNodeSpec, pos: NodePos, target: AddTarget = { kind: 'free' }): string {
  let id = '';
  const add = (d: Doc): Doc => {
    if (target.kind === 'free') {
      const r = G.addNode(d, spec, { pos });
      id = r.id;
      return r.doc;
    }
    if (target.kind === 'after' || target.kind === 'branch') {
      const chain = target.kind === 'after' ? target.chain : target.branch;
      const after = target.kind === 'after' ? target.after : G.SOURCE_ID;
      const r = G.addNode(d, spec, { pos, at: { chain, after } });
      id = r.id;
      let out = r.doc;
      // 분기 출력 카드가 새 노드와 겹치지 않게 오른쪽으로 민다
      if (chain !== G.MAIN && chain !== G.LOOSE) {
        const key = G.branchOutId(chain);
        // 저장 좌표가 없으면 편집 전 렌더 좌표 기준 (keepPlaced 가 그 자리에 고정하므로)
        const op = out.layout[key] ?? resolvePositions(d)[key];
        if (op && op.x < pos.x + CARD_W.pipe + COL_GAP / 2 && Math.abs(op.y - pos.y) < 400) {
          out = G.setPos(out, key, { x: pos.x + CARD_W.pipe + COL_GAP, y: pos.y });
        }
      }
      return out;
    }
    const loc = G.locate(d, target.from);
    if (!loc) {
      const r = G.addNode(d, spec, { pos });
      id = r.id;
      return r.doc;
    }
    const b = withBranch(d, { x: pos.x + CARD_W.pipe + COL_GAP, y: pos.y });
    const d1 = G.insertNode(b.doc, loc.node, b.id, G.SOURCE_ID);
    const r = G.addNode(d1, spec, { pos, at: { chain: b.id, after: target.from } });
    id = r.id;
    return r.doc;
  };
  // 끼워 넣은 노드 뒤의 (저장 좌표 없는) 노드·출력 카드가 새 노드를 따라 튀지 않도록 기존 좌표를 고정한다
  st().mutate((d) => keepPlaced(d, add(d)), { fresh: true });
  return id;
}

/** 빈 분기를 만들고 분기 출력 카드를 pos 에 둔다 */
export function newBranchAt(pos: NodePos): string {
  let id = '';
  st().mutate(
    (d) => {
      const r = withBranch(d, pos);
      id = r.id;
      return r.doc;
    },
    { fresh: true },
  );
  return id;
}

/** 노드 위치에서 분기(비교): 그 노드까지의 체인을 복제한 새 분기 */
export function branchFrom(nodeId: string): string | null {
  const loc = G.locate(st().doc, nodeId);
  if (!loc || loc.chain === G.LOOSE) return null;
  return st().flowAddBranch(nodeId);
}

/** 자동 정렬: 측정 크기로 전체를 다시 배치해 한 번에 커밋 */
export function autoArrange(size: SizeFn): void {
  const doc = st().doc;
  st().flowSetLayout(autoLayout(doc, size));
}
