// Flow 노드별 실시간 미니 프리뷰 허브 (계약 스텁 — 구현은 저해상도 아틀라스 패스).
// key: 파이프 노드 id(그 노드까지의 중간 결과) | 'source' | 'output'(메인 결과) | 'out:<branchId>'(분기 결과)

export interface PreviewHub {
  /** key 의 미니 프리뷰를 이 2D 캔버스에 계속 그려 달라고 등록한다. 반환 함수로 해제. */
  attach(key: string, canvas: HTMLCanvasElement): () => void;
  /** Flow 뷰가 보일 때만 true — false 면 패스를 전혀 돌리지 않는다 */
  setActive(on: boolean): void;
}

export const previewHub: PreviewHub = {
  attach: () => () => undefined,
  setActive: () => undefined,
};
