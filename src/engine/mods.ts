// 실시간 데이터 패칭: Audio(bass/treble/level)·TrackingHUD(motion/trackX/trackY) 신호를 노드 파라미터에 와이어링한다.
// 렌더러가 매 프레임 uniform 값을 계산할 때 적용한다 — Doc 은 바꾸지 않는다(캐시·undo 에 영향 없음).
import { maskControls } from '../fx/params';
import { SHADER_DEFS } from '../state/shaderDefs';
import { DEFAULT_LFO, type Doc, type ModSource, type ModWire, type PipeNode } from '../state/types';
import type { Track } from './tracker';

/** 프레임마다 갱신되는 0..1 신호 */
export type Signals = Record<ModSource, number>;

export const ZERO_SIGNALS: Signals = { lfo: 0, bass: 0, mid: 0, rms: 0, treble: 0, level: 0, motion: 0, trackX: 0.5, trackY: 0.5 };

export const MOD_SOURCES: { src: ModSource; label: string; from: 'audio' | 'track' | 'lfo' }[] = [
  { src: 'lfo', label: 'LFO', from: 'lfo' },
  { src: 'bass', label: 'Bass', from: 'audio' },
  { src: 'mid', label: 'Mid', from: 'audio' },
  { src: 'rms', label: 'RMS', from: 'audio' },
  { src: 'treble', label: 'Treble', from: 'audio' },
  { src: 'level', label: 'Level', from: 'audio' },
  { src: 'motion', label: 'Motion', from: 'track' },
  { src: 'trackX', label: 'Track X', from: 'track' },
  { src: 'trackY', label: 'Track Y', from: 'track' },
];

// 무작위 파형도 주기 번호로 결정해 탐색·오프라인 렌더에서 같은 값을 얻는다.
export function lfoValue(time: number, { wave, speed, phase } = DEFAULT_LFO): number {
  const tick = time * speed + phase;
  const i = Math.floor(tick);
  const t = tick - i;
  const sample = (n: number) => {
    const x = Math.sin((n + 1) * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  switch (wave) {
    case 'Triangle': return 1 - Math.abs(2 * t - 1);
    case 'Pulse': return t < 0.5 ? 1 : 0;
    case 'Sawtooth': return t;
    case 'Random': return sample(i);
    case 'Noise': return sample(i) + (sample(i + 1) - sample(i)) * t * t * (3 - 2 * t);
    default: return 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
  }
}

export interface ModTarget {
  key: string;
  def?: number;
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
      ...[...def.params, ...maskControls(node.shader.p)].filter((p) => !p.options && !p.toggle && p.key !== 'fxBrush'),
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

/** trackSignals 가 프레임 사이에 보관하는 상태 (호출자가 들고 있다) */
export interface TrackSig {
  motion: number;
  /** 스무딩된 중심 (trackX/Y 로 나간다) */
  x: number;
  y: number;
  /** 직전 프레임의 원시 중심 (centroid 이동량 계산용) */
  cx: number;
  cy: number;
  /** 직전 프레임 트랙 집합의 키 — 0 이면 트랙이 없었다 */
  key: number;
}

export const initTrackSig = (): TrackSig => ({ motion: 0, x: 0.5, y: 0.5, cx: 0.5, cy: 0.5, key: 0 });

/**
 * 트래킹 신호: motion = 트랙 박스 이동량(프레임 간, 0..1 로 압축), trackX/Y = 신뢰도 가중 평균 중심(스무딩).
 * prev 는 호출자가 보관하는 이전 상태.
 * 트래킹이 막 시작됐거나 트랙 집합이 바뀐 프레임에는 중심이 순간 이동하므로 centroid 항을 건너뛴다
 * (첫 프레임은 x/y 도 새 중심으로 바로 맞춘다).
 */
export function trackSignals(tracks: Track[], prev: TrackSig, dt: number): TrackSig {
  const k = 1 - Math.exp(-dt * 10);
  if (!tracks.length) {
    const motion = prev.motion * Math.exp(-dt * 4);
    return { motion, x: prev.x, y: prev.y, cx: prev.cx, cy: prev.cy, key: 0 };
  }
  let sx = 0;
  let sy = 0;
  let sw = 0;
  let move = 0;
  let key = tracks.length;
  for (const t of tracks) {
    const w = Math.max(0.05, t.conf);
    sx += (t.x + t.w / 2) * w;
    sy += (t.y + t.h / 2) * w;
    sw += w;
    move += Math.hypot(t.tx - t.x, t.ty - t.y);
    key = (key + (Math.imul(t.id + 1, 2654435761) >>> 0)) >>> 0;
  }
  key = key || 1;
  const cx = sx / sw;
  const cy = sy / sw;
  const first = prev.key === 0;
  const sameSet = prev.key === key;
  const centroid = sameSet ? (Math.hypot(cx - prev.cx, cy - prev.cy) / Math.max(dt, 1 / 240)) * 0.35 : 0;
  const raw = centroid + (move / tracks.length) * 6;
  const target = raw / (1 + raw);
  const x = first ? cx : prev.x + (cx - prev.x) * k;
  const y = first ? cy : prev.y + (cy - prev.y) * k;
  return { motion: prev.motion + (target - prev.motion) * k, x, y, cx, cy, key };
}
