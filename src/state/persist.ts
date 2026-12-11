// 작업 보호: Doc(노드 그래프·설정 전체)을 localStorage 에 자동 저장하고, 편집 후 이탈 시 경고한다.
// 브라우저 제스처(예: 네이버 웨일 우클릭 드래그 = 뒤로 가기)가 실수로 발동해도 돌아오면 그대로 복원된다.
import { normalizeDoc } from './presets';
import type { Doc } from './types';

const KEY = 'fract.v2.doc';
const VERSION = 2;

export function loadSavedDoc(): Doc | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { v?: number; doc?: Partial<Doc> };
    if (data.v !== VERSION || !data.doc) return null;
    return normalizeDoc(data.doc);
  } catch {
    return null;
  }
}

export function saveDoc(doc: Doc): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, t: Date.now(), doc }));
  } catch {
    /* 용량 초과·사생활 보호 모드 — 저장만 건너뛴다 */
  }
}

export function clearSavedDoc(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}

/**
 * 자동 저장 + 이탈 경고 시작. subscribe 는 store.subscribe 를 그대로 넘긴다(순환 import 방지).
 * 편집이 한 번이라도 있으면 beforeunload 경고를 건다 — 저장은 되어 있지만 실수 이탈 자체를 막기 위해서다.
 */
export function startPersistence(
  subscribe: (fn: (s: { doc: Doc; past: unknown[] }, prev: { doc: Doc }) => void) => () => void,
  getState: () => { doc: Doc; past: unknown[] },
): () => void {
  let timer = 0;
  let dirty = false;
  const flush = (): void => {
    window.clearTimeout(timer);
    timer = 0;
    saveDoc(getState().doc);
  };
  const unsub = subscribe((s, prev) => {
    if (s.doc === prev.doc) return;
    dirty = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, 400);
  });
  const beforeUnload = (e: BeforeUnloadEvent): void => {
    if (timer) flush();
    if (!dirty && !getState().past.length) return;
    e.preventDefault();
    // 일부 브라우저는 returnValue 가 있어야 확인 창을 띄운다
    e.returnValue = '';
  };
  const hide = (): void => {
    if (document.visibilityState === 'hidden' && timer) flush();
  };
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', hide);
  return () => {
    unsub();
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', hide);
  };
}
