// React 상태와 분리된 60Hz 런타임 값. 엔진 루프가 쓰고, 캔버스/DOM ref 가 rAF 에서 직접 읽는다.
// 이 객체가 바뀌어도 React 리렌더는 일어나지 않는다.

export const BANDS = 24;

export const runtime = {
  /** 마스터 클럭(초) */
  time: 0,
  /** 재생 구간 길이(초) */
  duration: 6,
  /** 키네틱 루프 위상 0..1 */
  loop: 0,
  bands: new Float32Array(BANDS),
  bass: 0,
  treble: 0,
  level: 0,
  /** 매핑 적용 후 값 */
  reactGlow: 0,
  reactStretch: 0,
  reactHud: 0,
  /** 오디오 소스가 실제 FFT 인지(=true) LFO 합성인지 */
  liveAudio: false,
  fps: 0,
  frameMs: 0,
  /** Before/After 분할 위치 0..1 */
  split: 0.5,
  /** 그리는 중인 펜 스트로크 */
  liveStroke: null as number[] | null,
  cellCount: 0,
  trackCount: 0,
};

export type FrameListener = () => void;
const listeners = new Set<FrameListener>();

/** 엔진 rAF 안에서 호출되는 프레임 콜백 등록 (플레이헤드·EQ·미터용) */
export function onFrame(fn: FrameListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function emitFrame(): void {
  for (const fn of listeners) fn();
}
