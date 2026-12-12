// Doc → Flow 캔버스 표시 모델 (카드 목록 · 이미지 와이어 · 신호 와이어)
import { AUDIO_ID, LFO_ID, branchOutId, LOOSE, MAIN, OUTPUT_ID, SOURCE_ID } from '../../state/graph';
import { MOD_SOURCES } from '../../engine/mods';
import type { Branch, Doc, ModSource, PipeNode } from '../../state/types';
import { chainColor, SIG_COLOR, type VKind } from './constants';

export interface VNode {
  id: string;
  kind: VKind;
  /** pipe 카드의 노드 */
  node?: PipeNode;
  /** branchOut 카드의 브랜치 */
  branch?: Branch;
  /** 'main' | branch id | 'loose' | '' (고정 노드) */
  chain: string;
  /** 줄 번호(0 = 메인, 1.. = 브랜치) — 와이어 색 */
  row: number;
  /** 체인 안 순서 */
  index: number;
}

export interface ImgEdge {
  id: string;
  from: string;
  to: string;
  color: string;
  /** 꺼진(바이패스) 노드를 지나는 선 */
  dim: boolean;
}

export interface ModEdge {
  id: string;
  from: string;
  to: string;
  color: string;
  src: ModSource;
}

export interface FlowModel {
  nodes: VNode[];
  edges: ImgEdge[];
  mods: ModEdge[];
}

const isTrack = (s: ModSource): boolean => MOD_SOURCES.find((m) => m.src === s)?.from === 'track';

/** 트래킹 신호 와이어를 그릴 HUD 카드 (메인의 켜진 HUD 우선) */
export function trackHost(doc: Doc): string | null {
  const main = doc.pipeline.filter((n) => n.type === 'hud');
  const pick = main.find((n) => n.enabled) ?? main[0];
  if (pick) return pick.id;
  const any = [...doc.branches.flatMap((b) => b.pipeline), ...doc.loose].find((n) => n.type === 'hud');
  return any?.id ?? null;
}

export const anchorIn = (id: string): string => `in:${id}`;
export const anchorOut = (id: string): string => `out:${id}`;
export const anchorSig = (node: string, src: ModSource): string => `sig:${node}:${src}`;
export const anchorMod = (id: string): string => `mod:${id}`;

export function buildModel(doc: Doc): FlowModel {
  const nodes: VNode[] = [
    { id: SOURCE_ID, kind: 'source', chain: '', row: 0, index: -1 },
    { id: LFO_ID, kind: 'lfo', chain: '', row: 0, index: -1 },
    { id: AUDIO_ID, kind: 'audio', chain: '', row: 0, index: -1 },
  ];
  const edges: ImgEdge[] = [];

  const chain = (list: PipeNode[], chainId: string, row: number, outId: string, branch?: Branch) => {
    const color = chainColor(row);
    let prev = SOURCE_ID;
    let prevOn = true;
    list.forEach((n, i) => {
      nodes.push({ id: n.id, kind: 'pipe', node: n, chain: chainId, row, index: i });
      edges.push({ id: `${prev}>${n.id}`, from: prev, to: n.id, color, dim: !prevOn || !n.enabled });
      prev = n.id;
      prevOn = n.enabled;
    });
    nodes.push({ id: outId, kind: chainId === MAIN ? 'output' : 'branchOut', branch, chain: chainId, row, index: list.length });
    edges.push({ id: `${prev}>${outId}`, from: prev, to: outId, color, dim: !prevOn });
  };

  chain(doc.pipeline, MAIN, 0, OUTPUT_ID);
  doc.branches.forEach((b, i) => chain(b.pipeline, b.id, i + 1, branchOutId(b.id), b));
  doc.loose.forEach((n, i) => nodes.push({ id: n.id, kind: 'pipe', node: n, chain: LOOSE, row: -1, index: i }));

  const host = trackHost(doc);
  const mods: ModEdge[] = [];
  for (const m of doc.mods) {
    const from = m.src === 'lfo' ? LFO_ID : isTrack(m.src) ? host : AUDIO_ID;
    if (!from) continue;
    mods.push({ id: m.id, from: anchorSig(from, m.src), to: anchorMod(m.node), color: SIG_COLOR[m.src], src: m.src });
  }
  return { nodes, edges, mods };
}
