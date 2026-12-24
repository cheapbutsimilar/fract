// 캔버스·노드·파라미터 피커 메뉴 항목 구성
import {
  ArrowUpToLine,
  AudioLines,
  Copy,
  GitBranch,
  Images,
  LayoutGrid,
  Maximize,
  Plus,
  Power,
  Scan,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import { modTargets } from '../../engine/mods';
import * as G from '../../state/graph';
import { T } from '../../state/i18n';
import { useStore } from '../../state/store';
import type { ModSource, NodePos } from '../../state/types';
import { AUDIO_ACCEPT, MEDIA_ACCEPT, pickFiles } from '../actions';
import type { MenuItem } from './ContextMenu';
import { catalog } from './nodeCatalog';
import { addNodeAt, branchFrom, newBranchAt } from './ops';

export interface MenuEnv {
  fit: () => void;
  reset: () => void;
  arrange: () => void;
  select: (id: string | null) => void;
}

const st = () => useStore.getState();

/** "노드 추가" 하위 메뉴 (카테고리별) */
export function addNodeItems(pos: NodePos, env: MenuEnv): MenuItem[] {
  return [
    ...catalog().map((g) => ({
      key: `cat:${g.id}`,
      label: g.label,
      items: g.entries.map((e) => ({
        key: `add:${e.key}`,
        label: e.label,
        doubleClick: true,
        onSelect: () => env.select(addNodeAt(e.spec, pos)),
      })),
    })),
    {
      key: 'add:branch',
      label: T('새 브랜치 (병렬 비교)'),
      icon: <GitBranch size={13} />,
      sep: true,
      onSelect: () => env.select(G.branchOutId(newBranchAt(pos))),
    },
  ];
}

export function canvasMenu(pos: NodePos, env: MenuEnv): MenuItem[] {
  return [
    { key: 'add', label: T('노드'), icon: <Plus size={13} />, items: addNodeItems(pos, env) },
    { key: 'sources', label: T('소스 추가'), icon: <Images size={13} />, onSelect: () => useStore.getState().ui({ view: 'media' }) },
    { key: 'media', label: T('미디어 업로드 / 교체'), icon: <Upload size={13} />, onSelect: () => pickFiles(MEDIA_ACCEPT) },
    { key: 'arrange', hint: 'R', label: T('자동 정렬'), icon: <LayoutGrid size={13} />, sep: true, onSelect: env.arrange },
    { key: 'fit', label: T('화면에 맞추기 (Fit)'), icon: <Maximize size={13} />, hint: 'F', onSelect: env.fit },
    { key: 'reset', label: T('100% 줌 리셋'), icon: <Scan size={13} />, hint: '0', onSelect: env.reset },
  ];
}

export function nodeMenu(id: string, env: MenuEnv): MenuItem[] {
  const doc = st().doc;
  if (id === G.SOURCE_ID) {
    return [
      { key: 'sources', label: T('소스 추가'), icon: <Images size={13} />, onSelect: () => useStore.getState().ui({ view: 'media' }) },
      { key: 'media', label: T('미디어 업로드 / 교체'), icon: <Upload size={13} />, onSelect: () => pickFiles(MEDIA_ACCEPT) },
      {
        key: 'branch',
        label: T('새 브랜치 (병렬 비교)'),
        icon: <GitBranch size={13} />,
        onSelect: () => {
          const p = doc.layout[G.SOURCE_ID] ?? { x: 0, y: 0 };
          env.select(G.branchOutId(newBranchAt({ x: p.x + 420, y: p.y + 760 + doc.branches.length * 360 })));
        },
      },
    ];
  }
  if (id === G.AUDIO_ID) return [{ key: 'audio', label: T('오디오 불러오기'), icon: <AudioLines size={13} />, onSelect: () => pickFiles(AUDIO_ACCEPT) }];
  if (id === G.OUTPUT_ID) {
    return [
      { key: 'fit', label: T('화면에 맞추기 (Fit)'), icon: <Maximize size={13} />, hint: 'F', onSelect: env.fit },
      { key: 'reset', label: T('100% 줌 리셋'), icon: <Scan size={13} />, hint: '0', onSelect: env.reset },
    ];
  }
  if (id.startsWith('out:')) {
    const b = id.slice(4);
    return [
      { key: 'promote', label: T('메인으로 승격'), icon: <ArrowUpToLine size={13} />, onSelect: () => st().flowPromote(b) },
      { key: 'remove', label: T('브랜치 삭제'), icon: <Trash2 size={13} />, danger: true, sep: true, onSelect: () => st().flowRemoveBranch(b) },
    ];
  }
  const loc = G.locate(doc, id);
  if (!loc) return [];
  const n = loc.node;
  const loose = loc.chain === G.LOOSE;
  return [
    {
      key: 'bypass',
      label: n.enabled ? T('바이패스 (끄기)') : T('활성화 (켜기)'),
      icon: <Power size={13} />,
      onSelect: () => st().setNode(id, { enabled: !n.enabled }),
    },
    {
      key: 'dup',
      label: T('복제'),
      icon: <Copy size={13} />,
      hint: 'Ctrl D',
      onSelect: () => {
        const nid = st().flowDuplicate(id);
        if (nid) env.select(nid);
      },
    },
    { key: 'disconnect', label: T('연결 끊기'), icon: <Unlink size={13} />, disabled: loose, onSelect: () => st().flowDisconnect(id) },
    {
      key: 'branch',
      label: T('여기서 브랜치 (비교)'),
      icon: <GitBranch size={13} />,
      disabled: loose,
      onSelect: () => {
        const b = branchFrom(id);
        if (b) env.select(G.branchOutId(b));
      },
    },
    {
      key: 'delete',
      label: T('삭제'),
      icon: <Trash2 size={13} />,
      hint: 'Del',
      danger: true,
      sep: true,
      onSelect: () => {
        st().flowDelete(id);
        env.select(null);
      },
    },
  ];
}

const fmt = (v: number): string => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));

/** 신호 → 파라미터 피커 */
export function paramMenu(src: ModSource, nodeId: string): MenuItem[] {
  const doc = st().doc;
  const n = G.locate(doc, nodeId)?.node;
  if (!n) return [];
  return modTargets(n).map((t) => {
    const wired = doc.mods.some((m) => m.src === src && m.node === nodeId && m.key === t.key);
    return {
      key: `p:${t.key}`,
      label: t.label,
      hint: wired ? T('연결됨') : `${fmt(t.min)}–${fmt(t.max)}`,
      disabled: wired,
      onSelect: () => {
        st().modAdd(src, nodeId, t.key);
      },
    };
  });
}
