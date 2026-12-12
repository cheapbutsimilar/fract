// Audio / Motion 패널의 높이·좌우 폭 — 클램프 범위와 localStorage 저장. 드래그(React 밖)에서도 쓰도록 순수 함수로 둔다.
// 값은 픽셀이다. 높이는 LOOK MARKERS 바를 뺀 본문 높이이고, 폭은 각각 좌측 트랜스포트·우측 매핑 열의 폭이다.
const HEIGHT_KEY = 'fract.timeline.height';
const LEFT_KEY = 'fract.timeline.left';
const RIGHT_KEY = 'fract.timeline.right';

export const TL_HEIGHT_MIN = 180;
export const TL_HEIGHT_MAX = 560;
export const TL_HEIGHT_DEFAULT = 306;
export const TL_LEFT_MIN = 150;
export const TL_LEFT_MAX = 380;
export const TL_LEFT_DEFAULT = 210;
export const TL_RIGHT_MIN = 180;
export const TL_RIGHT_MAX = 430;
export const TL_RIGHT_DEFAULT = 240;
/** 상단 머리글(28) + LOOK MARKERS 바(41) — 드로어 전체 높이에서 이만큼이 본문 위에 붙는다 */
export const TL_BAR = 69;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export const clampHeight = (v: number): number => clamp(v, TL_HEIGHT_MIN, TL_HEIGHT_MAX);
export const clampLeft = (v: number): number => clamp(v, TL_LEFT_MIN, TL_LEFT_MAX);
export const clampRight = (v: number): number => clamp(v, TL_RIGHT_MIN, TL_RIGHT_MAX);

export interface TimelineLayout {
  height: number;
  left: number;
  right: number;
}

const read = (key: string, fallback: number, fit: (v: number) => number): number => {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw > 0) return fit(raw);
  } catch {
    /* 저장본 없음 */
  }
  return fallback;
};

/** 저장된 크기 (없거나 깨졌으면 기본값) */
export function readTimelineLayout(): TimelineLayout {
  return {
    height: read(HEIGHT_KEY, TL_HEIGHT_DEFAULT, clampHeight),
    left: read(LEFT_KEY, TL_LEFT_DEFAULT, clampLeft),
    right: read(RIGHT_KEY, TL_RIGHT_DEFAULT, clampRight),
  };
}

/** 조절한 크기 저장 — 다음 세션에도 유지된다 */
export function saveTimelineLayout(patch: Partial<TimelineLayout>): void {
  try {
    if (patch.height !== undefined) localStorage.setItem(HEIGHT_KEY, String(clampHeight(patch.height)));
    if (patch.left !== undefined) localStorage.setItem(LEFT_KEY, String(clampLeft(patch.left)));
    if (patch.right !== undefined) localStorage.setItem(RIGHT_KEY, String(clampRight(patch.right)));
  } catch {
    /* private mode — 저장만 건너뛴다 */
  }
}

/** 패널 전체 높이(본문 + 상단 바) — 테스트·레이아웃 계산 공용 */
export const panelHeight = (body: number): number => body + TL_BAR;
