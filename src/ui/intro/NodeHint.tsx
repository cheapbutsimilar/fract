// Flow 2.0 미리보기 — 소스 브랜치 + 오디오 모듈레이션 와이어가 흐르는 작은 노드 그래프 (장식용 SVG)
import type { Ref } from 'react';

interface N {
  x: number;
  y: number;
  label: string;
  sub: string;
  accent?: boolean;
}

const W = 108;
const H = 50;

const NODES: Record<string, N> = {
  src: { x: 2, y: 78, label: 'SOURCE', sub: 'image · video' },
  audio: { x: 2, y: 206, label: 'AUDIO', sub: 'bass  treble' },
  stretch: { x: 150, y: 22, label: 'GRID STRETCH', sub: 'strength' },
  hud: { x: 150, y: 142, label: 'TRACKING HUD', sub: 'trk ×3' },
  out: { x: 298, y: 22, label: 'OUTPUT', sub: '60 fps', accent: true },
  outB: { x: 298, y: 142, label: 'BRANCH B', sub: 'compare' },
};

const outP = (n: N, dy = H / 2) => [n.x + W, n.y + dy] as const;
const inP = (n: N, dy = H / 2) => [n.x, n.y + dy] as const;
const wire = ([x1, y1]: readonly [number, number], [x2, y2]: readonly [number, number]) => {
  const c = Math.max(26, (x2 - x1) * 0.5);
  return `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
};

const WIRES = [
  wire(outP(NODES.src), inP(NODES.stretch)),
  wire(outP(NODES.stretch), inP(NODES.out)),
  wire(outP(NODES.src), inP(NODES.hud)),
  wire(outP(NODES.hud), inP(NODES.outB)),
];
const MOD = wire(outP(NODES.audio, 34), inP(NODES.stretch, 38));

export function NodeHint({ meterRef, className }: { meterRef: Ref<SVGRectElement>; className?: string }) {
  return (
    <figure className={className} aria-hidden="true">
      <figcaption className="kx-label mb-3 flex items-center gap-2">
        <i className="block h-1 w-1 bg-accent" />
        Flow 2.0 — live graph
      </figcaption>
      <svg width="408" height="262" viewBox="0 0 408 262" className="block overflow-visible">
        {WIRES.map((d, i) => (
          <g key={i}>
            <path d={d} fill="none" stroke="rgb(255 255 255 / 0.16)" strokeWidth="1.25" />
            <path d={d} fill="none" stroke="rgb(244 244 245 / 0.55)" strokeWidth="1.25" className="kx-intro-flow" />
          </g>
        ))}
        <path d={MOD} fill="none" stroke="#d7ff3e" strokeWidth="1.25" strokeDasharray="3 4" className="kx-intro-mod" />
        {Object.entries(NODES).map(([id, n]) => (
          <g key={id} transform={`translate(${n.x} ${n.y})`}>
            <rect width={W} height={H} rx="8" fill="#111114" stroke={n.accent ? 'rgb(215 255 62 / 0.6)' : 'rgb(255 255 255 / 0.12)'} />
            <rect x="10" y="13" width="4" height="4" fill={n.accent ? '#d7ff3e' : 'rgb(244 244 245 / 0.4)'} />
            <text x="20" y="18.5" fontFamily="JetBrains Mono, monospace" fontSize="9" letterSpacing="0.9" fill="rgb(244 244 245 / 0.82)">
              {n.label}
            </text>
            <text x="10" y="37" fontFamily="JetBrains Mono, monospace" fontSize="8.5" fill="rgb(244 244 245 / 0.4)">
              {n.sub}
            </text>
            {id !== 'src' && id !== 'audio' && <circle cx="0" cy={H / 2} r="3" fill="#09090b" stroke="rgb(255 255 255 / 0.4)" />}
            {id !== 'out' && id !== 'outB' && id !== 'audio' && <circle cx={W} cy={H / 2} r="3" fill="#09090b" stroke="rgb(255 255 255 / 0.4)" />}
          </g>
        ))}
        {/* 오디오 bass 출력 포트 → 스트레치 strength 파라미터 포트 */}
        <circle cx={NODES.audio.x + W} cy={NODES.audio.y + 34} r="3" fill="#d7ff3e" />
        <circle cx={NODES.stretch.x} cy={NODES.stretch.y + 38} r="3" fill="#09090b" stroke="#d7ff3e" />
        {/* strength 미터 — 합성 bass 신호로 실시간 변동 */}
        <rect x={NODES.stretch.x + 54} y={NODES.stretch.y + 34} width="44" height="3" rx="1.5" fill="rgb(255 255 255 / 0.1)" />
        <rect
          ref={meterRef}
          x={NODES.stretch.x + 54}
          y={NODES.stretch.y + 34}
          width="44"
          height="3"
          rx="1.5"
          fill="#d7ff3e"
          style={{ transformBox: 'fill-box', transformOrigin: 'left center', transform: 'scaleX(0.3)' }}
        />
      </svg>
      <p className="mt-3 font-mono text-[10px] tracking-[0.08em] text-fg3">AUDIO.BASS ⟶ STRETCH.STRENGTH</p>
    </figure>
  );
}
