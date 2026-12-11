// 인트로 시뮬레이션 — 합성 오디오 신호(마이크 권한 없음)와 트래킹 블롭 움직임.
// DOM·GL과 무관한 순수 상태 갱신만 담당한다. 좌표는 CSS px(원점 좌상단).

export interface Blob {
  x: number;
  y: number;
  r: number;
  /** 트래킹 신뢰도 0..1 (라벨 표시용) */
  conf: number;
}

export interface SimState {
  t: number;
  bass: number;
  treble: number;
  level: number;
  /** 클릭 충격파 1 → 0 */
  hit: number;
  hitX: number;
  hitY: number;
  blobs: Blob[];
}

const BPM = 112;

export interface Viewport {
  w: number;
  h: number;
}

/** 블롭이 돌아다닐 영역 (CSS px) */
export interface Zone {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * 텍스트 블록(safe)과 하단 기능 소개(footerTop)를 피한 블롭 영역.
 * 넓은 화면은 텍스트 오른쪽, 좁은 화면은 텍스트 위/아래 중 넓은 띠.
 */
export function pickZone(vp: Viewport, safe: DOMRect | null, headerBottom: number, footerTop: number, graph: DOMRect | null): Zone {
  const full = { x0: vp.w * 0.1, y0: vp.h * 0.15, x1: vp.w * 0.9, y1: vp.h * 0.8 };
  if (!safe) return full;
  if (vp.w >= 900) {
    const x0 = safe.right + 48;
    if (vp.w - 40 - x0 > 160) {
      const col = { x0, y0: headerBottom + 32, x1: vp.w - 40, y1: footerTop - 40 };
      // 노드 그래프가 오른쪽 아래에 있으면 그 위 공간만 쓴다
      if (graph && graph.width > 0 && graph.top - 28 - col.y0 > 60) col.y1 = graph.top - 28;
      return col;
    }
  }
  // 위아래 여백은 라벨(위)·좌표(아래) 표시 공간
  const top = { x0: 24, y0: headerBottom + 30, x1: vp.w - 24, y1: safe.top - 22 };
  const bot = { x0: 24, y0: safe.bottom + 30, x1: vp.w - 24, y1: footerTop - 22 };
  const best = top.y1 - top.y0 >= bot.y1 - bot.y0 ? top : bot;
  return best.y1 - best.y0 > 44 ? best : full;
}

export function createSim(): SimState {
  return {
    t: 0,
    bass: 0,
    treble: 0,
    level: 0,
    hit: 0,
    hitX: 0,
    hitY: 0,
    blobs: [0, 1, 2].map(() => ({ x: -999, y: -999, r: 60, conf: 0.9 })),
  };
}

const smooth = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/**
 * 한 프레임 진행. calm = prefers-reduced-motion.
 * ptr: 커서 위치(없으면 null) — 첫 번째 블롭이 지연 추적한다.
 */
export function stepSim(
  s: SimState,
  dt: number,
  vp: Viewport,
  zone: Zone,
  ptr: { x: number; y: number } | null,
  calm: boolean,
) {
  const speed = calm ? 0.35 : 1;
  s.t += dt * speed;
  const t = s.t;

  // 합성 비트: 킥(4분) + 오프비트 하이햇 + 마디 악센트
  const beat = (t * BPM) / 60;
  const ph = beat - Math.floor(beat);
  const bar = Math.floor(beat) % 4 === 0 ? 1 : 0.72;
  const kick = Math.exp(-ph * 6.5) * bar;
  const ph2 = (beat + 0.5) % 1;
  const hat = Math.exp(-ph2 * 16) * (0.55 + 0.45 * Math.sin(t * 2.3) ** 2);
  const amp = calm ? 0.35 : 1;
  s.bass = Math.min(1, (kick * 0.9 + s.hit * 0.6) * amp);
  s.treble = Math.min(1, (hat * 0.8 + 0.1 * Math.random()) * amp);
  s.level = smooth(s.level, 0.25 + 0.45 * s.bass + 0.3 * s.treble, 10, dt);
  s.hit = Math.max(0, s.hit - dt * (calm ? 2.4 : 1.1));

  // 블롭 경로: 텍스트를 피한 빈 영역(zone) 안을 리사주 곡선으로 떠다닌다
  const zw = Math.max(1, zone.x1 - zone.x0);
  const zh = Math.max(1, zone.y1 - zone.y0);
  const base = Math.min(Math.max(zw, zh) * 0.5, Math.min(vp.w, vp.h));
  const radii = [base * 0.15, base * 0.12, base * 0.1].map((r) => Math.max(14, Math.min(r, zh * 0.4, 90)));
  const cx = zone.x0 + zw / 2;
  const cy = zone.y0 + zh / 2;
  const ax = Math.max(0, zw / 2 - radii[0] * 1.2);
  const ay = Math.max(0, zh / 2 - radii[0] * 1.2);
  const paths: [number, number][] = [
    [cx + Math.sin(t * 0.31) * ax, cy + Math.sin(t * 0.47 + 1) * ay],
    [cx + Math.sin(t * 0.23 + 2.1) * ax * 0.95, cy + Math.cos(t * 0.37) * ay],
    [cx + Math.cos(t * 0.41 + 0.6) * ax * 0.8, cy + Math.sin(t * 0.29 + 3.3) * ay * 0.9],
  ];
  s.blobs.forEach((b, i) => {
    let [tx, ty] = paths[i];
    if (i === 0 && ptr) {
      tx = ptr.x;
      ty = ptr.y;
    }
    if (b.x < -900) {
      b.x = tx;
      b.y = ty;
    }
    const rate = i === 0 && ptr ? 7 : 2.2;
    b.x = smooth(b.x, tx, rate, dt);
    b.y = smooth(b.y, ty, rate, dt);
    b.r = radii[i] * (1 + s.bass * 0.12);
    b.conf = Math.max(0.5, Math.min(0.99, 0.86 + 0.1 * Math.sin(t * (0.9 + i * 0.37) + i)));
  });
}
