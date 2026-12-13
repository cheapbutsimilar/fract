// Flow 2.0 캔버스 공용 상수 (카드 폭·간격·신호 색)
import type { ModSource } from '../../state/types';

/** 카드 종류 */
export type VKind = 'pipe' | 'source' | 'audio' | 'lfo' | 'output' | 'branchOut';

/** 카드 폭(월드 px) — 폭은 고정, 높이는 내용에 따라 달라진다 */
export const CARD_W: Record<VKind, number> = {
  pipe: 300,
  source: 260,
  audio: 240,
  lfo: 240,
  output: 380,
  branchOut: 300,
};

/** 측정 전 높이 추정값(자동 배치 기본) */
export const CARD_H: Record<VKind, number> = {
  pipe: 1040,
  source: 360,
  audio: 300,
  lfo: 240,
  output: 420,
  branchOut: 380,
};

/** 같은 줄 카드 사이 가로 간격 */
export const COL_GAP = 96;
/** 줄(체인) 사이 세로 간격 */
export const ROW_GAP = 120;

export const ZOOM_MIN = 0.08;
export const ZOOM_MAX = 2;

/** 신호 와이어 색 */
export const SIG_COLOR: Record<ModSource, string> = {
  lfo: '#ffd166',
  bass: '#ff8a3d',
  mid: '#bc99ff',
  rms: '#ffdc78',
  treble: '#3dd6ff',
  level: '#d7ff3e',
  motion: '#ff5fd8',
  trackX: '#a08cff',
  trackY: '#5cffb0',
};

/** 브랜치별 이미지 와이어 색 (0 = 메인) */
export const CHAIN_COLOR = ['rgba(244,244,245,0.55)', '#7cc8ff', '#ff9ad5', '#ffd166', '#9bff9b', '#c9a7ff'];

export const chainColor = (i: number): string => CHAIN_COLOR[i % CHAIN_COLOR.length];

/** 뷰포트 저장 키 */
export const VIEW_KEY = 'fract.flow.view';

/** Split View 좌우 비율 저장 키 (0~1, 좌측 프리뷰 폭) */
export const SPLIT_KEY = 'fract.flow.split';
