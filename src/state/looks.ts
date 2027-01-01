// Studio LOOKS 프리셋 카탈로그. buildLook(presets.ts) 이 nodes 순서대로 메인 파이프라인을 만든다.
// 문자열 노드(stretch/typo/hud)는 싱글턴이고, 셰이더 노드는 p/c 로 기본값을 덮어쓴다(키는 src/fx/<kind>.ts·shaderDefs 참고).
// Effect Mask 기본값은 shaderDefs.ts 의 DEFAULT_EFFECT_MASK 가 셰이더별로 준다 — 룩에서 p.fxMask/fxMin/fxMax/fxFeather 로 덮으면 그 룩만 다르게 쓸 수 있다.
import type { HudParams, ReactiveParams, ShaderKind, StretchParams, TypoParams } from './types';

export type ShaderSpec = { shader: ShaderKind; p?: Record<string, number>; c?: Record<string, string>; mix?: number };
export type NodeSpec = 'stretch' | 'typo' | 'hud' | ShaderSpec;

export type LookCat = 'signature' | 'stretch' | 'track' | 'color' | 'print' | 'glitch' | 'optic' | 'combo';

/** 좌측 탐색기 칩 순서·라벨. ko 는 한글 검색어(라벨과 함께 검색 대상) */
export const LOOK_CATS: { id: LookCat; label: string; ko: string }[] = [
  { id: 'signature', label: 'Signature', ko: '시그니처 대표 룩' },
  { id: 'stretch', label: 'Grid', ko: '그리드 스트레치 격자' },
  { id: 'track', label: 'Track', ko: '트래킹 추적 hud' },
  { id: 'color', label: 'Color', ko: '컬러 색 톤 그레이딩' },
  { id: 'print', label: 'Print', ko: '프린트 인쇄 글리프 문자' },
  { id: 'glitch', label: 'Glitch', ko: '글리치 신호 노이즈' },
  { id: 'optic', label: 'Optic', ko: '광학 빛 렌즈 유리' },
  { id: 'combo', label: 'Combo', ko: '조합 콤보 믹스' },
];

export const LOOK_CAT_LABEL = Object.fromEntries(LOOK_CATS.map((c) => [c.id, c.label])) as Record<LookCat, string>;

export interface LookSpec {
  id: string;
  name: string;
  cat: LookCat;
  /** 소문자 검색 태그 — 이펙트명·무드·한글 별칭 */
  tags: string[];
  nodes: NodeSpec[];
  stretch?: Partial<StretchParams>;
  typo?: Partial<TypoParams>;
  hud?: Partial<HudParams>;
  reactive?: Partial<Pick<ReactiveParams, 'glow' | 'stretch' | 'hud'>>;
  /** 시그니처 룩: Inspire 가 우선 골라 보여 준다 */
  signature?: boolean;
  /** Inspire 가 이 룩과 함께 불러올 샘플 파일(public/samples) */
  sample?: string;
}

/** 앱이 처음 열 때 적용하는 기본 룩(시그니처 룩을 앞에 두어도 기본값은 그대로) */
export const DEFAULT_LOOK_ID = 'swiss-stretch';

export const LOOKS: LookSpec[] = [
  // ── Signature · Inspire 가 바로 보여 주는 대표 룩 ─────────────────
  {
    // 첫 화면(06-monitor-garden): 열화상 확대 상자를 45° 모따기 연결선으로 잇는다. 켜진 노드는 Magpie 하나다.
    id: 'thermal-magpie',
    name: 'Thermal Magpie',
    cat: 'signature',
    signature: true,
    sample: '06-monitor-garden.jpg',
    tags: ['magpie', 'thermal', 'tracking', 'zoom', 'boxes', 'chamfer', '열화상', '추적', '상자', '연결선', '시그니처'],
    nodes: [
      {
        shader: 'magpie',
        mix: 0.8,
        p: { count: 5, boxSize: 0.21, magnify: 3.4, shuffle: 53, mode: 3, connectors: 0, linkStyle: 2, lineWidth: 2, readout: 0 },
        c: { lineColor: '#f0f4ff' },
      },
    ],
  },
  {
    // 문자 매트릭스 + 추적 HUD 조합(05-bokeh-bloom).
    // Flow 체인은 아스키 → TrackingHUD 두 노드만 켜고 Grid Stretch·Swiss Typo 는 꺼 둔다.
    id: 'tracking-ascii',
    name: 'Tracking ASCII',
    cat: 'signature',
    signature: true,
    sample: '05-bokeh-bloom.jpg',
    tags: ['ascii', 'glyph', 'matrix', 'hud', 'tracking', 'subject', 'lframe', '아스키', '문자 매트릭스', '추적', '시그니처'],
    hud: { mode: 'subject', threshold: 0.98, minArea: 0.48, maxBlobs: 8, smoothing: 0.68, shape: 'lframe' },
    nodes: [
      // Mix 0.84 + Luma Range 0.22~1.00 — 어두운 영역은 원본을 남기고 밝은 쪽에만 글리프를 얹는다.
      // Alphanum 문자셋 + 셀 여백·노이즈·암부 컷오프 — 성긴 영숫자 매트릭스가 배경을 막지 않게 흩어진다.
      {
        shader: 'ascii',
        mix: 0.84,
        p: { charset: 5, colorMode: 0, cell: 11, threshold: 0.18, padding: 0.2, noiseAmt: 0.6, noiseSpeed: 3, contrast: 1.1, bright: -0.2, gamma: 0.92, autolevel: 1, rain: 0.32, backdrop: 0.08, pulse: 0.3, fxMask: 1, fxMin: 0.22, fxMax: 1 },
      },
      'hud',
    ],
  },
  {
    id: 'luminous-ascii',
    name: 'Luminous ASCII',
    cat: 'signature',
    signature: true,
    sample: 'v4-prism-burst.mp4',
    tags: ['ascii', 'bloom', 'glow', 'blend', 'original', 'screen', '아스키', '글로우', '시그니처'],
    nodes: [
      // 사용자가 직접 다듬은 값: 셀을 키우고 밝기를 내려 글리프가 화면을 덮지 않게 한 결
      { shader: 'ascii', p: { charset: 0, colorMode: 0, cell: 8, contrast: 0.95, bright: -0.34, gamma: 0.9, autolevel: 1, rain: 0.32, backdrop: 0.08, pulse: 0.3 } },
      { shader: 'bloom', p: { mode: 0, threshold: 0.6, knee: 0.5, radius: 14, intensity: 0.72, halo: 0.72, saturation: 1.25, tintAmt: 0.2, pulse: 0.3 }, c: { tint: '#cfe6ff' } },
      { shader: 'blend', p: { layer: 0, mode: 2, opacity: 0.55, maskMode: 0, pulse: 0.15 } },
      { shader: 'chroma', p: { mode: 0, amount: 0.45, k1: 0.18, k2: 0.04, zoom: 0.85, samples: 8, vignette: 0.35, pulse: 0.4 } },
    ],
  },
  {
    id: 'lego-brick',
    name: 'LEGO Brick',
    cat: 'signature',
    signature: true,
    sample: '15-voxel-head.jpg',
    tags: ['lego', 'brick', 'stud', 'toy', 'palette', '레고', '벽돌', '장난감', '시그니처'],
    nodes: [
      { shader: 'lego', p: { stud: 24, brick: 2, stagger: 1, seam: 0.28, relief: 1.2, angle: 130, gloss: 0.6, palette: 1, saturate: 0.62, contrast: 1.1, pulse: 0.25 } },
      { shader: 'bloom', p: { threshold: 0.68, intensity: 0.55, radius: 10, halo: 0.35, saturation: 1.25 } },
    ],
  },
  {
    id: 'disco-sparkle',
    name: 'Disco Sparkle',
    cat: 'signature',
    signature: true,
    sample: '05-bokeh-bloom.jpg',
    tags: ['disco', 'mirror ball', 'sequin', 'sparkle', 'glint', '디스코', '미러볼', '반짝', '시그니처'],
    // 디스코 타일은 휘도 0.30 이상에만 얹는다(shaderDefs 기본값과 같은 값) — 어두운 실루엣은 원본으로 살아난다
    nodes: [
      { shader: 'disco', p: { tile: 18, jitter: 0.6, sparkle: 0.55, gloss: 0.85, shine: 0.8, chroma: 0.35, speed: 0.7, zoom: 1.2, pulse: 0.55, fxMask: 1, fxMin: 0.3, fxMax: 1, fxFeather: 0.1 } },
      { shader: 'bloom', p: { mode: 1, threshold: 0.72, radius: 10, intensity: 0.75, halo: 0.45, streak: 0.4, streakLen: 0.65, saturation: 1.35 }, c: { tint: '#ffe6f4', streakCol: '#9fd0ff' } },
    ],
  },
  {
    id: 'pixel-mosaic',
    name: 'Pixel Mosaic',
    cat: 'signature',
    signature: true,
    sample: '16-pink-voxel.jpg',
    tags: ['mosaic', 'pixel', 'pixel art', 'tile', '8bit', '모자이크', '픽셀', '시그니처'],
    nodes: [
      { shader: 'mosaic', p: { mode: 1, cell: 13, gap: 0.45, bevel: 0.65, vary: 0.3, levels: 8, palette: 0, contrast: 1.15, bright: 0.02, gloss: 0.5, pulse: 0.2 } },
      { shader: 'bloom', p: { threshold: 0.68, intensity: 0.6, radius: 8, halo: 0.35, saturation: 1.25 } },
    ],
  },
  {
    id: 'crosshatch-print',
    name: 'Crosshatch Print',
    cat: 'signature',
    signature: true,
    sample: '33-streetwear-ink.jpg',
    tags: ['halftone', 'cross', 'crosshatch', 'print', '하프톤', '크로스', '교차', '시그니처'],
    nodes: [
      { shader: 'halftone', p: { mode: 0, shape: 4, cell: 9, angle: 45, gain: 0.12, soft: 0.15, contrast: 1.4, pulse: 0.2 }, c: { ink: '#12110f', paper: '#efe7d5' } },
    ],
  },
  {
    id: 'diagonal-print',
    name: 'Diagonal Print',
    cat: 'signature',
    signature: true,
    sample: '03-electric-state.jpg',
    tags: ['halftone', 'diagonal', 'hatching', 'print', '하프톤', '대각선', '해칭', '시그니처'],
    nodes: [
      { shader: 'halftone', p: { mode: 0, shape: 5, cell: 7, angle: 30, gain: 0.05, soft: 0.2, contrast: 1.45, pulse: 0.2 }, c: { ink: '#182a4a', paper: '#f3ecdc' } },
    ],
  },
  // 단일 이펙트 룩 — 현재 소스로 4:3 카드를 만들고, 같은 설정으로 열어 편집한다.
  {
    id: 'magpie', name: 'Magpie', cat: 'track',
    tags: ['tracking', 'zoom', 'boxes', 'hud', '추적', '상자', '확대'],
    nodes: [{ shader: 'magpie', mix: 1 }],
  },
  {
    id: 'afterglow', name: 'Afterglow', cat: 'optic',
    tags: ['rim light', 'echo', 'glow', 'molten', '림라이트', '잔상', '글로우'],
    nodes: [{ shader: 'afterglow', mix: 0.92 }],
  },
  {
    id: 'slipstream', name: 'Slipstream', cat: 'optic',
    tags: ['radial', 'light', 'streaks', 'fibers', '방사형', '빛줄기'],
    nodes: [{ shader: 'slipstream', mix: 1 }],
  },
  {
    id: 'codeveil', name: 'Codeveil', cat: 'glitch',
    tags: ['code', 'block', 'glitch', 'terminal', '코드', '블록', '글리치'],
    nodes: [{ shader: 'codeveil', mix: 0.96 }],
  },
  {
    id: 'opaline', name: 'Opaline', cat: 'optic',
    tags: ['contour', 'ridgeline', 'gold wire', '등고선', '능선', '금빛'],
    nodes: [{ shader: 'opaline', mix: 1 }],
  },
  {
    id: 'tremor', name: 'Tremor', cat: 'glitch',
    tags: ['wave', 'distortion', 'chevron', '파형', '왜곡', '진동'],
    nodes: [{ shader: 'tremor', mix: 1 }],
  },
  {
    id: 'risograph', name: 'Risograph', cat: 'print',
    tags: ['riso', 'halftone', 'overprint', 'soy ink', '리소그래프', '망점', '중첩 인쇄'],
    nodes: [{ shader: 'risograph', mix: 1 }],
  },
  {
    id: 'linocut', name: 'Linocut', cat: 'print',
    tags: ['woodblock', 'relief', 'carving', 'hatching', '리노컷', '목판화', '해칭'],
    nodes: [{ shader: 'linocut', mix: 1 }],
  },
  // ── Grid · 키네틱 스트레치 ─────────────────────────────────────────
  {
    id: 'swiss-stretch',
    name: 'Swiss Stretch',
    cat: 'stretch',
    tags: ['grid', 'typo', 'poster', 'swiss', '스위스', '포스터'],
    nodes: ['stretch', 'typo'],
    stretch: { complexity: 0.62, density: 0.4, strength: 76, balance: 22, offset: 0, motion: 0.3 },
  },
  {
    id: 'rain-columns',
    name: 'Rain Columns',
    cat: 'stretch',
    tags: ['vertical', 'kinetic', 'grid', '세로'],
    nodes: ['stretch'],
    stretch: { complexity: 0.8, density: 0.6, strength: 84, balance: 100, offset: 0, motion: 0.7 },
  },
  {
    id: 'barcode-drift',
    name: 'Barcode Drift',
    cat: 'stretch',
    tags: ['horizontal', 'mono', 'threshold', 'barcode', '바코드'],
    nodes: ['stretch', { shader: 'threshold', p: { tones: 0, t1: 0.48, soft: 0.16, grain: 0.18 }, c: { colA: '#0b0b0d', colC: '#e8e6df' } }],
    stretch: { complexity: 0.7, density: 0.75, strength: 84, balance: 0, offset: 35, motion: 0.85 },
  },
  {
    id: 'shift-mosaic',
    name: 'Shift Mosaic',
    cat: 'stretch',
    tags: ['rearrange', 'grid', 'mosaic', '모자이크'],
    nodes: ['stretch', 'typo'],
    stretch: { complexity: 0.5, density: 0.55, strength: 0, balance: 50, offset: 100, motion: 0 },
    typo: { words: false, bars: false, indices: true, lineOpacity: 0.8 },
  },
  {
    id: 'sorted-grid',
    name: 'Sorted Grid',
    cat: 'stretch',
    tags: ['pixel sort', 'pixelsort', 'grid', 'melt', '픽셀소트'],
    nodes: ['stretch', { shader: 'pixelsort', p: { angle: 270, lo: 0.35, hi: 0.95, span: 260, jitter: 0.7, drift: 0.25 } }, 'typo'],
    stretch: { complexity: 0.55, density: 0.4, strength: 90, balance: 85, motion: 0.45 },
    typo: { words: false, bars: true, barDensity: 0.2, lineOpacity: 0.3 },
  },

  // ── Track · TrackingHUD ───────────────────────────────────────────
  {
    id: 'tracker-mono',
    name: 'Tracker Mono',
    cat: 'track',
    tags: ['hud', 'cv', 'mono', 'threshold'],
    nodes: [
      { shader: 'threshold', p: { tones: 1, t1: 0.3, t2: 0.62, soft: 0.25, grain: 0.25 }, c: { colA: '#050505', colB: '#5d5d5d', colC: '#eeeeee' } },
      'hud',
    ],
    hud: { shape: 'lframe', mode: 'subject', link: 'chamfer', color: '#d7ff3e', glow: 0.52 },
  },
  {
    id: 'recon-night',
    name: 'Recon Night',
    cat: 'track',
    tags: ['hud', 'night vision', 'crt', '야간'],
    nodes: [{ shader: 'crt', p: { mode: 1, scan: 0.35, grain: 0.55, aberr: 0.6, gain: 2.1 } }, 'hud'],
    hud: { shape: 'reticle', link: 'curve', color: '#b6ffc9', glow: 0.9 },
  },
  {
    id: 'heat-seeker',
    name: 'Heat Seeker',
    cat: 'track',
    tags: ['hud', 'thermal', '열화상'],
    nodes: [{ shader: 'thermal', p: { gain: 1.05, trail: 0.62, contour: 0.32, noise: 0.16 } }, 'hud'],
    hud: { shape: 'cross', link: 'bolt', color: '#ffd7a1', glow: 0.8, threshold: 0.6 },
  },
  {
    id: 'ghost-protocol',
    name: 'Ghost Protocol',
    cat: 'track',
    tags: ['hud', 'rim', 'neon', '네온'],
    nodes: [{ shader: 'rim', p: { dim: 0.58, glow: 1.2, intensity: 1.35 }, c: { color: '#27e0ff', color2: '#7b5cff' } }, 'hud'],
    hud: { shape: 'ellipse', link: 'elbow', color: '#27e0ff', glow: 0.7, mode: 'feature', threshold: 0.4 },
  },
  {
    id: 'glyph-tracker',
    name: 'Glyph Tracker',
    cat: 'track',
    tags: ['hud', 'ascii', 'glyph', 'terminal', '아스키', '터미널'],
    nodes: [
      { shader: 'ascii', p: { charset: 0, colorMode: 1, cell: 9, contrast: 1.6, bright: 0, backdrop: 0.05 }, c: { ink: '#cfd6c4', paper: '#050607' } },
      'hud',
    ],
    hud: { shape: 'rect', link: 'line', color: '#d7ff3e', glow: 0.5, showConf: true, textScale: 1.1 },
  },
  {
    id: 'lens-hunter',
    name: 'Lens Hunter',
    cat: 'track',
    tags: ['hud', 'glass', 'lens', 'bubble', 'refraction', '렌즈', '유리'],
    nodes: [{ shader: 'glass', p: { mode: 3, strength: 1.2, radius: 0.32, follow: 1, disp: 0.6, spec: 0.6, frost: 0.05 } }, 'hud'],
    hud: { shape: 'reticle', link: 'curve', color: '#ffffff', glow: 0.8, maxBlobs: 4 },
  },
  {
    id: 'target-glitch',
    name: 'Target Glitch',
    cat: 'track',
    tags: ['hud', 'glitch', 'chromatic', 'block', '글리치'],
    nodes: [
      { shader: 'chroma', p: { mode: 0, amount: 0.55, k1: 0.22, follow: 1, vignette: 0.5 } },
      { shader: 'glitch', p: { block: 48, amount: 0.35, freq: 0.3, rgb: 0.5, tear: 0.3, burst: 0.8 } },
      'hud',
    ],
    hud: { shape: 'cross', link: 'bolt', color: '#ff3b5c', glow: 1, mode: 'motion', threshold: 0.45 },
    reactive: { hud: { src: 'bass', amount: 0.7 } },
  },

  // ── Color · 톤·팔레트 ─────────────────────────────────────────────
  {
    id: 'punk-tritone',
    name: 'Punk Tri-Tone',
    cat: 'color',
    tags: ['threshold', 'pop', 'punk', '펑크'],
    nodes: [{ shader: 'threshold' }],
  },
  {
    id: 'thermal-trace',
    name: 'Thermal Trace',
    cat: 'color',
    tags: ['thermal', 'heat', '열화상'],
    nodes: [{ shader: 'thermal' }],
  },
  {
    id: 'acid-bath',
    name: 'Acid Bath',
    cat: 'color',
    tags: ['acid', 'negative', 'psychedelic', '사이키델릭'],
    nodes: [{ shader: 'acid' }],
  },
  {
    id: 'duo-pop',
    name: 'Duotone Pop',
    cat: 'color',
    tags: ['duotone', 'gradient map', 'pop', 'poster', '듀오톤'],
    nodes: [{ shader: 'duotone', p: { tones: 0, contrast: 1.45, midpoint: 0.5, grain: 0.12 }, c: { shadow: '#1d1aa8', high: '#ff7ab8' } }],
  },
  {
    id: 'sunset-poster',
    name: 'Sunset Poster',
    cat: 'color',
    tags: ['duotone', 'tritone', 'posterize', 'sunset', 'warm', '노을'],
    nodes: [
      { shader: 'duotone', p: { tones: 1, contrast: 1.35, midpoint: 0.46, levels: 5, grain: 0.2 }, c: { shadow: '#2a0b3d', mid: '#ff4b2b', high: '#ffd58a' } },
    ],
  },
  {
    id: 'cold-steel',
    name: 'Cold Steel',
    cat: 'color',
    tags: ['duotone', 'bloom', 'cinematic', 'teal', 'blue', '시네마틱'],
    nodes: [
      { shader: 'duotone', p: { tones: 1, contrast: 1.2, midpoint: 0.42, keep: 0.25, grain: 0.1 }, c: { shadow: '#04121c', mid: '#2f6f86', high: '#f2efe6' } },
      { shader: 'bloom', p: { threshold: 0.62, intensity: 0.9, halo: 0.5, tintAmt: 0.1 }, c: { tint: '#cfe8ff' } },
    ],
  },
  {
    id: 'resonance-pentone',
    name: 'Resonance Pentone',
    cat: 'color',
    tags: ['pentone', 'toner', 'radial blur', 'echo', 'posterize', 'grain', 'indigo', 'ivory', '펜톤', '방사형', '잔상', '인디고', '아이보리'],
    nodes: [
      {
        shader: 'pentone',
        mix: 1,
        p: { radial: 0.26, repeats: 3, spacing: 0.1, vary: 0.25, levels: 5, mode: 0, blend: 0.12, grainType: 0, grain: 0.42, grainSize: 2.5 },
        c: { shadows: '#0d0b2e', darktones: '#2a2580', midtones: '#5a55c9', brights: '#b9b0d8', highlights: '#fbf3df' },
      },
    ],
  },

  // ── Print · 글리프·망점·디더 ────────────────────────────────────────
  {
    id: 'dual-press',
    name: 'Dual Press',
    cat: 'print',
    tags: ['bitmap', 'dither', 'print', '비트맵'],
    nodes: [{ shader: 'dualbit' }],
  },
  {
    id: 'ascii-terminal',
    name: 'ASCII Terminal',
    cat: 'print',
    tags: ['ascii', 'glyph', 'text', 'terminal', 'mono', '아스키', '문자'],
    nodes: [{ shader: 'ascii', p: { charset: 0, colorMode: 1, cell: 10, contrast: 1.55, bright: 0, gamma: 0.85, backdrop: 0.08 }, c: { ink: '#e9efdc', paper: '#060708' } }],
  },
  {
    id: 'matrix-rain',
    name: 'Matrix Rain',
    cat: 'print',
    tags: ['ascii', 'matrix', 'glyph', 'rain', 'green', 'code', '아스키', '매트릭스'],
    nodes: [
      { shader: 'ascii', p: { charset: 3, colorMode: 2, cell: 12, contrast: 1.9, bright: 0.14, gamma: 0.7, rain: 0.85, backdrop: 0.22, pulse: 0.5 } },
      { shader: 'bloom', p: { threshold: 0.45, intensity: 1.1, radius: 8, halo: 0.5, tintAmt: 0.4 }, c: { tint: '#5dff8a' } },
    ],
  },
  {
    id: 'glyph-mosaic',
    name: 'Glyph Mosaic',
    cat: 'print',
    tags: ['ascii', 'blocks', 'glyph', 'color', 'mosaic', '아스키', '블록'],
    nodes: [{ shader: 'ascii', p: { charset: 1, colorMode: 0, cell: 14, contrast: 1.25, bright: 0, backdrop: 0.35 } }],
  },
  {
    id: 'binary-ghost',
    name: 'Binary Ghost',
    cat: 'print',
    tags: ['ascii', 'binary', '0/1', 'code', 'blue', '아스키', '바이너리'],
    nodes: [
      { shader: 'ascii', p: { charset: 2, colorMode: 1, cell: 8, contrast: 1.7, bright: 0, gamma: 1.1, backdrop: 0.2 }, c: { ink: '#8fd3ff', paper: '#020617' } },
      { shader: 'bloom', p: { threshold: 0.35, intensity: 1.3, radius: 10, halo: 0.8 }, c: { tint: '#6fb4ff' } },
    ],
  },
  {
    id: 'newsprint',
    name: 'Newsprint',
    cat: 'print',
    tags: ['halftone', 'dot', 'newspaper', 'mono', 'print', '하프톤', '망점', '신문'],
    nodes: [{ shader: 'halftone', p: { mode: 0, shape: 0, cell: 8, angle: 45, gain: 0.12, contrast: 1.3 }, c: { ink: '#161514', paper: '#ebe4d2' } }],
  },
  {
    id: 'cmyk-press',
    name: 'CMYK Press',
    cat: 'print',
    tags: ['halftone', 'cmyk', 'print', 'offset', 'color', '하프톤', '인쇄'],
    nodes: [{ shader: 'halftone', p: { mode: 1, shape: 0, cell: 7, angle: 15, gain: 0.15, contrast: 1.2 }, c: { paper: '#f4efe3' } }],
  },
  {
    id: 'led-wall',
    name: 'LED Wall',
    cat: 'print',
    tags: ['halftone', 'led', 'dot matrix', 'screen', 'bloom', '하프톤', '도트', '전광판'],
    nodes: [
      { shader: 'halftone', p: { mode: 2, shape: 1, cell: 10, gain: 0.25, soft: 0.35, contrast: 1.3, pulse: 0.5 }, c: { paper: '#050505' } },
      { shader: 'bloom', p: { threshold: 0.6, intensity: 0.8, radius: 7, halo: 0.35, saturation: 1.4 } },
    ],
  },
  {
    id: 'riso-pink',
    name: 'Riso Pink',
    cat: 'print',
    tags: ['halftone', 'riso', 'line', 'pink', 'zine', '하프톤', '리소', '진'],
    nodes: [{ shader: 'halftone', p: { mode: 0, shape: 3, cell: 6, angle: 30, gain: 0.05, soft: 0.25, contrast: 1.35 }, c: { ink: '#ff3d8b', paper: '#f6f0e4' } }],
  },
  {
    id: 'pocket-4',
    name: 'Pocket 4-Color',
    cat: 'print',
    tags: ['dither', 'bayer', 'gameboy', '8bit', 'retro', 'pixel', '디더', '레트로'],
    nodes: [{ shader: 'dither', p: { pattern: 2, palette: 1, pixel: 4, contrast: 1.3, spread: 1 } }],
  },
  {
    id: 'bayer-1bit',
    name: 'Bayer 1-Bit',
    cat: 'print',
    tags: ['dither', 'bayer', '1bit', 'mono', 'mac', '디더', '흑백'],
    nodes: [{ shader: 'dither', p: { pattern: 1, palette: 0, pixel: 2, contrast: 1.35, spread: 1.1 }, c: { ink: '#101012', paper: '#e9e6dd' } }],
  },
  {
    id: 'cga-floyd',
    name: 'CGA Floyd',
    cat: 'print',
    tags: ['dither', 'floyd', 'cga', 'dos', 'retro', '디더', '도스'],
    nodes: [{ shader: 'dither', p: { pattern: 4, palette: 3, pixel: 3, contrast: 1.25, levels: 4 } }],
  },
  {
    id: 'ink-sketch',
    name: 'Ink Sketch',
    cat: 'print',
    tags: ['sketch', 'ink', 'hatching', 'drawing', 'paper', '스케치', '드로잉'],
    nodes: [{ shader: 'sketch' }],
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    cat: 'print',
    tags: ['sketch', 'blueprint', 'edge', 'technical', 'blue', '청사진', '도면'],
    nodes: [
      { shader: 'sketch', p: { edgeMode: 1, weight: 1.2, lines: 1.3, hatch: 0.35, spacing: 9, angle: 135, paperTex: 0.15, keep: 0, lift: 0.05 }, c: { paper: '#0c2a66', ink: '#e4edff' } },
    ],
  },

  // ── Glitch · 정렬·모시·신호 ────────────────────────────────────────
  {
    id: 'crt-98',
    name: 'CRT 98',
    cat: 'glitch',
    tags: ['crt', 'scanline', 'retro', '브라운관'],
    nodes: [{ shader: 'crt' }],
  },
  {
    id: 'pixel-melt',
    name: 'Pixel Melt',
    cat: 'glitch',
    tags: ['pixel sort', 'pixelsort', 'melt', 'drip', '픽셀소트', '정렬'],
    nodes: [{ shader: 'pixelsort', p: { angle: 270, lo: 0.25, hi: 0.95, span: 360, key: 0, jitter: 0.6, drift: 0.2, pulse: 0.5 } }],
  },
  {
    id: 'horizon-sort',
    name: 'Horizon Sort',
    cat: 'glitch',
    tags: ['pixel sort', 'pixelsort', 'hue', 'horizontal', 'streak', '픽셀소트'],
    nodes: [{ shader: 'pixelsort', p: { angle: 0, lo: 0.2, hi: 0.85, span: 480, key: 1, reverse: 1, jitter: 0.4, drift: 0.35 } }],
  },
  {
    id: 'datamosh',
    name: 'Datamosh',
    cat: 'glitch',
    tags: ['datamosh', 'mosh', 'macroblock', 'compression', 'feedback', '데이터모시'],
    nodes: [{ shader: 'mosh', p: { mode: 0, block: 16, smear: 1.3, decay: 0.93, refresh: 0.4, bleed: 0.5, glitch: 0.45, beat: 0.6 } }],
  },
  {
    id: 'motion-trails',
    name: 'Motion Trails',
    cat: 'glitch',
    tags: ['mosh', 'trails', 'feedback', 'motion', 'echo', 'bloom', '잔상', '트레일'],
    nodes: [
      { shader: 'mosh', p: { mode: 1, decay: 0.94, smear: 0.8, flow: 0.5, bleed: 0.2 } },
      { shader: 'bloom', p: { threshold: 0.55, intensity: 1, halo: 0.6 } },
    ],
  },
  {
    id: 'block-burst',
    name: 'Block Burst',
    cat: 'glitch',
    tags: ['glitch', 'block', 'rgb split', 'beat', '글리치', '블록'],
    nodes: [
      { shader: 'glitch', p: { block: 64, stretchB: 4, amount: 0.6, freq: 0.45, rgb: 0.6, tear: 0.4, crush: 0.35, burst: 0.85 } },
      { shader: 'chroma', p: { mode: 1, amount: 0.3, angle: 0, k1: 0.05, k2: 0, vignette: 0.2 } },
    ],
  },
  {
    id: 'vhs-tear',
    name: 'VHS Tear',
    cat: 'glitch',
    tags: ['glitch', 'vhs', 'tape', 'crt', 'scanline', 'retro', '글리치', '비디오'],
    nodes: [
      { shader: 'glitch', p: { block: 120, stretchB: 8, amount: 0.25, freq: 0.3, rgb: 0.35, tear: 0.8, crush: 0.15, burst: 0.4 } },
      { shader: 'crt', p: { mode: 0, scan: 0.3, aberr: 1.6, grain: 0.45, curve: 0.15, vig: 0.5, flicker: 0.4 } },
    ],
  },
  {
    id: 'prism-split',
    name: 'Prism Split',
    cat: 'glitch',
    tags: ['chromatic', 'aberration', 'lens', 'prism', 'rgb', '색수차', '프리즘'],
    nodes: [
      { shader: 'chroma', p: { mode: 0, amount: 0.85, k1: 0.32, k2: 0.08, zoom: 0.9, samples: 10, vignette: 0.45, pulse: 0.6 } },
      { shader: 'bloom', p: { threshold: 0.5, intensity: 0.9, halo: 0.4 } },
    ],
  },

  // ── Optic · 빛·유리·대칭 ───────────────────────────────────────────
  {
    id: 'neon-rim',
    name: 'Neon Rim',
    cat: 'optic',
    tags: ['rim', 'glow', 'neon', 'light', '네온', '역광'],
    nodes: [{ shader: 'rim' }],
  },
  {
    id: 'stage-reflect',
    name: 'Stage Reflect',
    cat: 'optic',
    tags: ['shadow', 'reflection', 'floor', '그림자', '반사'],
    nodes: [{ shader: 'shadow' }],
  },
  {
    id: 'chrome-flow',
    name: 'Liquid Chrome',
    cat: 'optic',
    tags: ['chrome', 'metal', 'liquid', '크롬', '메탈'],
    nodes: [{ shader: 'chrome' }],
  },
  {
    id: 'reeded-glass',
    name: 'Reeded Glass',
    cat: 'optic',
    tags: ['glass', 'ribbed', 'refraction', 'reeded', '유리', '굴절'],
    // 유리 굴절은 휘도 하이라이트에만 — 어두운 실루엣은 깨끗하게 남기고 빛이 지나는 곳에만 세로 줄을 준다
    nodes: [{ shader: 'glass', p: { mode: 0, strength: 0.95, scale: 34, angle: 0, frost: 0.1, disp: 0.45, spec: 0.5, flow: 0.15, fxMask: 1, fxMin: 0.3, fxMax: 1, fxFeather: 0.12 } }],
  },
  {
    id: 'glass-blocks',
    name: 'Glass Blocks',
    cat: 'optic',
    tags: ['glass', 'tiles', 'block', 'refraction', 'frosted', '유리블록'],
    nodes: [{ shader: 'glass', p: { mode: 1, strength: 0.9, scale: 72, frost: 0.3, disp: 0.3, spec: 0.55 }, c: { tint: '#e3f4ff' } }],
  },
  {
    id: 'liquid-lens',
    name: 'Liquid Lens',
    cat: 'optic',
    tags: ['glass', 'liquid', 'water', 'refraction', 'wave', '물결', '액체'],
    nodes: [{ shader: 'glass', p: { mode: 2, strength: 1.1, scale: 90, disp: 0.55, spec: 0.35, flow: 0.6, pulse: 0.5 } }],
  },
  {
    id: 'dream-bloom',
    name: 'Dream Bloom',
    cat: 'optic',
    tags: ['bloom', 'glow', 'soft', 'dreamy', 'warm', '블룸', '몽환'],
    nodes: [{ shader: 'bloom', p: { mode: 2, threshold: 0.55, knee: 0.6, radius: 18, intensity: 1.5, halo: 1.3, saturation: 1.15, tintAmt: 0.35, streak: 0 }, c: { tint: '#ffc48a' } }],
  },
  {
    id: 'anamorphic',
    name: 'Anamorphic Flare',
    cat: 'optic',
    tags: ['bloom', 'streak', 'flare', 'anamorphic', 'cinematic', '플레어', '시네마틱'],
    nodes: [
      { shader: 'bloom', p: { mode: 1, threshold: 0.78, radius: 10, intensity: 0.9, halo: 0.45, streak: 0.8, streakLen: 0.75 }, c: { streakCol: '#5aa8ff' } },
      { shader: 'chroma', p: { mode: 0, amount: 0.2, k1: 0.08, vignette: 0.55 } },
    ],
  },
  {
    id: 'mandala',
    name: 'Mandala',
    cat: 'optic',
    tags: ['kaleido', 'kaleidoscope', 'mirror', 'symmetry', 'bloom', '만화경', '대칭'],
    nodes: [
      { shader: 'kaleido', p: { mode: 0, segments: 10, zoom: 1.6, spin: 1, soft: 0.1 } },
      { shader: 'bloom', p: { threshold: 0.72, intensity: 0.6, halo: 0.4 } },
    ],
  },
  {
    id: 'quad-mirror',
    name: 'Quad Mirror',
    cat: 'optic',
    tags: ['kaleido', 'mirror', 'symmetry', 'duotone', '미러', '대칭'],
    nodes: [
      { shader: 'kaleido', p: { mode: 3, zoom: 1, spin: 0 } },
      { shader: 'duotone', p: { tones: 1, contrast: 1.3, midpoint: 0.5 }, c: { shadow: '#0b0b2e', mid: '#00b3a4', high: '#f6ffd6' } },
    ],
  },

  // ── Combo · 시그니처 조합 ─────────────────────────────────────────
  {
    id: 'signal-poster',
    name: 'Signal Poster',
    cat: 'combo',
    tags: ['stretch', 'threshold', 'typo', 'poster'],
    nodes: [
      'stretch',
      { shader: 'threshold', p: { tones: 0, t1: 0.4, soft: 0.03, grain: 0.15 }, c: { colA: '#0a0b06', colC: '#d7ff3e' } },
      'typo',
    ],
    stretch: { complexity: 0.55, density: 0.35, strength: 92, balance: 35, motion: 0.4 },
    typo: { lineColor: '#0a0b06', textColor: '#0a0b06', barColor: '#0a0b06', lineOpacity: 0.9 },
  },
  {
    id: 'chrome-grid',
    name: 'Chrome Grid',
    cat: 'combo',
    tags: ['chrome', 'stretch', 'grid'],
    nodes: [{ shader: 'chrome', p: { relief: 1.6, flow: 0.35 } }, 'stretch', 'typo'],
    stretch: { complexity: 0.5, density: 0.45, strength: 80, balance: 80, motion: 0.5 },
    typo: { words: false, bars: false, lineOpacity: 0.35 },
  },
  {
    id: 'night-ops',
    name: 'Night Ops Grid',
    cat: 'combo',
    tags: ['stretch', 'night vision', 'hud', 'crt'],
    nodes: ['stretch', { shader: 'crt', p: { mode: 1, scan: 0.4, grain: 0.45, gain: 2 } }, 'hud'],
    stretch: { complexity: 0.45, density: 0.3, strength: 70, balance: 10, motion: 0.25 },
    hud: { shape: 'rect', link: 'curve', color: '#eaffef', glow: 0.8 },
  },
  {
    id: 'ascii-grid',
    name: 'ASCII Grid',
    cat: 'combo',
    tags: ['ascii', 'stretch', 'typo', 'grid', '아스키'],
    nodes: [
      'stretch',
      { shader: 'ascii', p: { charset: 0, colorMode: 0, cell: 11, contrast: 1.4, bright: 0, backdrop: 0.12 } },
      'typo',
    ],
    stretch: { complexity: 0.6, density: 0.45, strength: 85, balance: 70, motion: 0.4 },
    typo: { words: true, wordDensity: 0.25, bars: false, lineOpacity: 0.4, textColor: '#d7ff3e' },
  },
  {
    id: 'swiss-halftone',
    name: 'Swiss Halftone',
    cat: 'combo',
    tags: ['halftone', 'stretch', 'typo', 'poster', 'swiss', '하프톤', '포스터'],
    nodes: [
      'stretch',
      { shader: 'halftone', p: { mode: 0, shape: 0, cell: 9, angle: 45, gain: 0.1, contrast: 1.35 }, c: { ink: '#111111', paper: '#ece7da' } },
      'typo',
    ],
    stretch: { complexity: 0.55, density: 0.4, strength: 76, balance: 20, motion: 0.3 },
    typo: { lineColor: '#111111', textColor: '#111111', barColor: '#ff3b1f', lineOpacity: 0.7 },
  },
  {
    id: 'chrome-bloom',
    name: 'Chrome Halo',
    cat: 'combo',
    tags: ['chrome', 'bloom', 'metal', 'glow', '크롬', '블룸'],
    nodes: [
      { shader: 'chrome', p: { relief: 1.5, flow: 0.45, fresnel: 0.9 } },
      { shader: 'bloom', p: { threshold: 0.7, intensity: 0.85, halo: 0.5, streak: 0.4, streakLen: 0.6 }, c: { tint: '#cfe4ff', streakCol: '#9fd0ff' } },
    ],
  },
  {
    id: 'neon-glass',
    name: 'Neon Glass',
    cat: 'combo',
    tags: ['rim', 'glass', 'bloom', 'neon', 'refraction', '네온', '유리'],
    nodes: [
      { shader: 'rim', p: { dim: 0.45, glow: 1.8, intensity: 2 }, c: { color: '#ff2fd0', color2: '#27e0ff' } },
      { shader: 'glass', p: { mode: 0, strength: 0.7, scale: 28, angle: 90, disp: 0.6, spec: 0.3 } },
      { shader: 'bloom', p: { threshold: 0.65, intensity: 0.55, halo: 0.35, saturation: 1.5 } },
    ],
  },
  {
    id: 'heat-smear',
    name: 'Heat Smear',
    cat: 'combo',
    tags: ['thermal', 'mosh', 'trails', 'feedback', '열화상', '잔상'],
    nodes: [
      { shader: 'thermal', p: { gain: 1.4, trail: 0.85, contour: 0.2 } },
      { shader: 'mosh', p: { mode: 1, decay: 0.9, smear: 1, flow: 0.6 } },
    ],
  },
  {
    id: 'acid-mandala',
    name: 'Acid Mandala',
    cat: 'combo',
    tags: ['acid', 'kaleido', 'psychedelic', 'mirror', '사이키델릭', '만화경'],
    nodes: [
      { shader: 'kaleido', p: { mode: 4, segments: 6, zoom: 1.1, spin: -1 } },
      { shader: 'acid', p: { acid: 0.85, flow: 0.4 } },
    ],
  },
  {
    id: 'dither-crt',
    name: 'Dithered CRT',
    cat: 'combo',
    tags: ['dither', 'crt', 'retro', 'gameboy', 'scanline', '디더', '레트로'],
    nodes: [
      { shader: 'dither', p: { pattern: 2, palette: 1, pixel: 3, contrast: 1.25 } },
      { shader: 'crt', p: { mode: 0, scan: 0.35, aberr: 0.8, curve: 0.3, vig: 0.65, glow: 0.8 } },
    ],
  },
  {
    id: 'stage-bloom',
    name: 'Stage Bloom',
    cat: 'combo',
    tags: ['shadow', 'reflection', 'bloom', 'stage', '반사', '블룸'],
    nodes: [
      { shader: 'shadow', p: { reflect: 0.7, ripple: 0.25 } },
      { shader: 'bloom', p: { threshold: 0.62, intensity: 1.1, halo: 0.7 }, c: { tint: '#ffd9a8' } },
    ],
  },
  {
    id: 'split-compare',
    name: 'Split Compare',
    cat: 'combo',
    tags: ['blend', 'mix', 'compare', 'wipe', 'before after', 'thermal', '비교', '블렌드'],
    nodes: [
      { shader: 'thermal', p: { trail: 0.7 } },
      { shader: 'blend', p: { layer: 0, mode: 0, opacity: 1, maskMode: 3, position: 0.5, angle: 0, feather: 0, divider: 1 } },
    ],
  },
  {
    id: 'mirror-mix',
    name: 'Mirror Mix',
    cat: 'combo',
    tags: ['blend', 'mirror', 'screen', 'duotone', 'double exposure', '블렌드', '이중노출'],
    nodes: [
      { shader: 'duotone', p: { tones: 0, contrast: 1.3 }, c: { shadow: '#0a0420', high: '#7cf7ff' } },
      { shader: 'blend', p: { layer: 4, mode: 2, opacity: 0.75, maskMode: 2, feather: 0.6 } },
    ],
  },

];
