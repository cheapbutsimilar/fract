// 자동 배치: 메인 체인 한 줄(Source → 노드 → Output), 브랜치마다 아래 줄(→ Branch Output), 떠 있는 노드는 별도 영역.
// Audio 노드는 Source 아래. 저장된 좌표(doc.layout)가 있으면 그것이 우선한다.
import { AUDIO_ID, LFO_ID, branchOutId, OUTPUT_ID, SOURCE_ID } from '../../state/graph';
import type { Doc, NodePos } from '../../state/types';
import { CARD_H, CARD_W, COL_GAP, ROW_GAP, type VKind } from './constants';

export interface Size {
  w: number;
  h: number;
}

export type SizeFn = (id: string, kind: VKind) => Size;

/** 측정값 없이 추정 크기만 쓰는 기본 SizeFn */
export const estimateSize: SizeFn = (_id, kind) => ({ w: CARD_W[kind], h: CARD_H[kind] });

/** 모든 노드의 자동 배치 좌표 (저장 좌표 무시) */
export function autoLayout(doc: Doc, size: SizeFn = estimateSize): Record<string, NodePos> {
  const out: Record<string, NodePos> = {};
  const src = size(SOURCE_ID, 'source');
  const aud = size(AUDIO_ID, 'audio');
  const lfo = size(LFO_ID, 'lfo');
  const x0 = Math.max(src.w, aud.w, lfo.w) + COL_GAP;

  out[SOURCE_ID] = { x: 0, y: 0 };
  out[AUDIO_ID] = { x: 0, y: src.h + 56 };

  out[LFO_ID] = { x: 0, y: out[AUDIO_ID].y + aud.h + 56 };

  const row = (ids: { id: string; kind: VKind }[], y: number, startX: number): number => {
    let x = startX;
    let h = 0;
    for (const n of ids) {
      const s = size(n.id, n.kind);
      out[n.id] = { x, y };
      x += s.w + COL_GAP;
      h = Math.max(h, s.h);
    }
    return h;
  };

  let y = 0;
  const mainH = row([...doc.pipeline.map((n) => ({ id: n.id, kind: 'pipe' as VKind })), { id: OUTPUT_ID, kind: 'output' }], 0, x0);
  y += Math.max(mainH, out[LFO_ID].y + lfo.h) + ROW_GAP;

  for (const b of doc.branches) {
    const h = row([...b.pipeline.map((n) => ({ id: n.id, kind: 'pipe' as VKind })), { id: branchOutId(b.id), kind: 'branchOut' }], y, x0);
    y += Math.max(h, 120) + ROW_GAP;
  }

  if (doc.loose.length) row(doc.loose.map((n) => ({ id: n.id, kind: 'pipe' as VKind })), y + 40, x0);
  return out;
}

/**
 * 렌더용 좌표: 저장 좌표 우선, 없으면 체인 안에서 앞 노드 오른쪽에 이어 붙인다(새로 끼운 노드가 자연스럽게 놓이도록).
 * 앞 노드도 없으면 자동 배치 좌표.
 */
export function resolvePositions(doc: Doc, size: SizeFn = estimateSize): Record<string, NodePos> {
  const auto = autoLayout(doc, size);
  const L = doc.layout;
  const pos: Record<string, NodePos> = {};
  pos[SOURCE_ID] = L[SOURCE_ID] ?? auto[SOURCE_ID];
  pos[AUDIO_ID] = L[AUDIO_ID] ?? auto[AUDIO_ID];

  pos[LFO_ID] = L[LFO_ID] ?? auto[LFO_ID];

  const chain = (ids: { id: string; kind: VKind }[]) => {
    let prev: { id: string; kind: VKind } | null = null;
    for (const n of ids) {
      const stored = L[n.id];
      if (stored) pos[n.id] = stored;
      else if (prev && pos[prev.id] !== auto[prev.id]) {
        // 앞 노드가 사용자 좌표(또는 그에 이어 붙은 좌표)면 그 오른쪽에 이어 간다
        const p = pos[prev.id];
        pos[n.id] = { x: p.x + size(prev.id, prev.kind).w + COL_GAP, y: p.y };
      } else pos[n.id] = auto[n.id];
      prev = n;
    }
  };

  chain([...doc.pipeline.map((n) => ({ id: n.id, kind: 'pipe' as VKind })), { id: OUTPUT_ID, kind: 'output' }]);
  for (const b of doc.branches) chain([...b.pipeline.map((n) => ({ id: n.id, kind: 'pipe' as VKind })), { id: branchOutId(b.id), kind: 'branchOut' }]);
  for (const n of doc.loose) pos[n.id] = L[n.id] ?? auto[n.id];
  // 메인 → 브랜치 → 미연결 순으로 우선권을 준다. 저장된 좌표는 수정하지 않아
  // 옵션을 접으면 원래 자리로 돌아갈 수 있다.
  const placed: (NodePos & Size)[] = [];
  for (const [id, p] of Object.entries(pos)) {
    const kind = id === SOURCE_ID ? 'source' : id === AUDIO_ID ? 'audio' : id === LFO_ID ? 'lfo'
      : id === OUTPUT_ID ? 'output' : id.startsWith('out:') ? 'branchOut' : 'pipe';
    const { w, h } = size(id, kind);
    const { x } = p;
    let y = p.y;
    const column = placed.filter((r) => x < r.x + r.w + 16 && x + w + 16 > r.x);
    for (const r of column.sort((a, b) => a.y - b.y)) {
      if (y < r.y + r.h + 16 && y + h + 16 > r.y) y = r.y + r.h + ROW_GAP;
    }
    if (y !== p.y) pos[id] = { x, y };
    placed.push({ x, y, w, h });
  }
  return pos;
}

/**
 * before → after 편집 때 저장 좌표가 없는 노드가 튀지 않게 한다: 편집으로 렌더 좌표가 바뀌는
 * (저장 좌표 없는) 기존 노드는 편집 전 좌표로 고정한다. 새로 생긴 노드·좌표를 지정한 노드는 그대로.
 */
export function keepPlaced(before: Doc, after: Doc, size: SizeFn = estimateSize): Doc {
  if (after === before) return after;
  const a = resolvePositions(before, size);
  const b = resolvePositions(after, size);
  let layout: Record<string, NodePos> | null = null;
  for (const id in b) {
    const p = a[id];
    if (!p || after.layout[id] || (p.x === b[id].x && p.y === b[id].y)) continue;
    (layout ??= { ...after.layout })[id] = p;
  }
  return layout ? { ...after, layout } : after;
}

/** 노드 사각형들의 경계 */
export function boundsOf(rects: { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number } | null {
  if (!rects.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
