// 실시간 데이터 패칭: Audio(bass/treble/level)·TrackingHUD(motion/trackX/trackY) 신호를 노드 파라미터에 와이어링한다.
// 렌더러가 매 프레임 uniform 값을 계산할 때 적용한다 — Doc 은 바꾸지 않는다(캐시·undo 에 영향 없음).
import { SHADER_DEFS } from '../state/shaderDefs';
import type { Doc, ModSource, ModWire, PipeNode } from '../state/types';
import type { Track } from './tracker';

/** 프레임마다 갱신되는 0..1 신호 */
export type Signals = Record<ModSource, number>;

export const ZERO_SIGNALS: Signals = { bass: 0, treble: 0, level: 0, motion: 0, trackX: 0.5, trackY: 0.5 };

export const MOD_SOURCES: { src: ModSource; label: string; from: 'audio' | 'track' }[] = [
  { src: 'bass', label: 'Bass', from: 'audio' },
  { src: 'treble', label: 'Treble', from: 'audio' },
  { src: 'level', label: 'Level', from: 'audio' },
  { src: 'motion', label: 'Motion', from: 'track' },
  { src: 'trackX', label: 'Track X', from: 'track' },
  { src: 'trackY', label: 'Track Y', from: 'track' },
];

export interface ModTarget {
  key: string;
  label: string;
  min: number;
  max: number;
}

/** 노드에서 와이어를 꽂을 수 있는 파라미터 목록 (선택형 파라미터는 제외) */
export function modTargets(node: PipeNode): ModTarget[] {
  if (node.type === 'shader' && node.shader) {
    const def = SHADER_DEFS[node.shader.kind];
    return [
      { key: 'mix', label: 'Mix', min: 0, max: 1 },
      ...def.params.filter((p) => !p.options).map((p) => ({ key: p.key, label: p.label, min: p.min, max: p.max })),
    ];
  }
  if (node.type === 'stretch') {
    return [
      { key: 'strength', label: 'Strength', min: 0, max: 100 },
      { key: 'motion', label: 'Motion', min: 0, max: 1 },
    ];
  }
  if (node.type === 'hud') {
    return [
      { key: 'glow', label: 'Glow', min: 0, max: 2 },
      { key: 'lineWidth', label: 'Line Width', min: 0.5, max: 6 },
      { key: 'textScale', label: 'Text Scale', min: 0.5, max: 2.5 },
    ];
  }
  return [];
}

/** 와이어가 적용된 파라미터 값 */
export function modValue(mods: ModWire[], nodeId: string, key: string, base: number, min: number, max: number, sig: Signals): number {
  let v = base;
  let hit = false;
  for (const m of mods) {
    if (m.node !== nodeId || m.key !== key) continue;
    hit = true;
    v += m.amount * (max - min) * (sig[m.src] ?? 0);
  }
  return hit ? Math.max(min, Math.min(max, v)) : base;
}

/** 이 노드에 꽂힌 와이어가 있는가 (빠른 경로) */
export function hasMods(doc: Doc, nodeId: string): boolean {
  return doc.mods.length > 0 && doc.mods.some((m) => m.node === nodeId);
}

/**
 * 트래킹 신호: motion = 트랙 박스 이동량(프레임 간, 0..1 로 압축), trackX/Y = 신뢰도 가중 평균 중심.
 * prev 는 호출자가 보관하는 이전 중심(움직임 계산용).
 */
export function trackSignals(tracks: Track[], prev: { x: number; y: number; motion: number }, dt: number): { motion: number; x: number; y: number } {
  if (!tracks.length) {
    const motion = prev.motion * Math.exp(-dt * 4);
    return { motion, x: prev.x, y: prev.y };
  }
  let sx = 0;
  let sy = 0;
  let sw = 0;
  let move = 0;
  for (const t of tracks) {
    const w = Math.max(0.05, t.conf);
    sx += (t.x + t.w / 2) * w;
    sy += (t.y + t.h / 2) * w;
    sw += w;
    move += Math.hypot(t.tx - t.x, t.ty - t.y);
  }
  const x = sx / sw;
  const y = sy / sw;
  const raw = Math.hypot(x - prev.x, y - prev.y) / Math.max(dt, 1 / 240) * 0.35 + (move / tracks.length) * 6;
  const target = raw / (1 + raw);
  const k = 1 - Math.exp(-dt * 10);
  return { motion: prev.motion + (target - prev.motion) * k, x, y };
}
