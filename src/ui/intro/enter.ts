// 인트로 → 스튜디오 진입 요청. 인트로가 떠 있으면 퇴장 애니메이션을 거쳐 진입하고,
// 아니면 즉시 enterStudio()를 부른다. (App 전역 Enter 키와 ENTER. 버튼이 함께 쓴다)
import { useStore } from '../../state/store';

let handler: (() => void) | null = null;

export function setEnterHandler(h: () => void): () => void {
  handler = h;
  return () => {
    if (handler === h) handler = null;
  };
}

export function requestEnter() {
  if (handler) handler();
  else useStore.getState().enterStudio();
}
