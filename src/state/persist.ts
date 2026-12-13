// 작업 보호: 로그인한 사용자의 Doc(노드 그래프·설정 전체)만 localStorage 에 자동 저장하고, 편집 후 이탈 시 경고한다.
// 게스트(비로그인)는 저장도 복원도 하지 않는다 — 새로고침하면 항상 깨끗한 기본 화면으로 시작한다.
// My Looks·미디어 라이브러리(IndexedDB)와 UI 환경설정(분할 비율·언어 등)은 이 저장과 무관하게 유지된다.
import { normalizeDoc } from './presets';
import type { Doc } from './types';

const key = (owner: string) => `fract.v2.doc.${owner}`;
// 2.6 이전에는 계정 구분 없이 이 키 하나에 저장했다 — 로그인 사용자의 저장본을 한 번만 옮겨 온다.
const LEGACY_KEY = 'fract.v2.doc';
const VERSION = 2;

function parseDoc(raw: string): Doc | null {
  try {
    const data = JSON.parse(raw) as { v?: number; doc?: Partial<Doc> };
    if (data.v !== VERSION || !data.doc) return null;
    return normalizeDoc(data.doc);
  } catch {
    return null;
  }
}

/**
 * 예전 단일 키(fract.v2.doc) → 계정별 키로 1회 이전.
 * 옮긴 뒤에는 예전 키를 지워 다른 계정으로 새지 않게 하고, 쓰기에 실패하면(용량 초과·사생활 보호 모드)
 * 예전 키를 남겨 다음 로드에서 다시 시도한다.
 */
function migrateLegacyDoc(owner: string): Doc | null {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const doc = parseDoc(raw);
    if (!doc) return null;
    localStorage.setItem(key(owner), JSON.stringify({ v: VERSION, t: Date.now(), doc }));
    localStorage.removeItem(LEGACY_KEY);
    return doc;
  } catch {
    return null;
  }
}

export function loadSavedDoc(owner: string): Doc | null {
  if (owner === 'guest') return null;
  try {
    const raw = localStorage.getItem(key(owner));
    if (raw) return parseDoc(raw);
    return migrateLegacyDoc(owner);
  } catch {
    return null;
  }
}

function saveDoc(owner: string, doc: Doc): void {
  try {
    localStorage.setItem(key(owner), JSON.stringify({ v: VERSION, t: Date.now(), doc }));
  } catch {
    /* 용량 초과·사생활 보호 모드 — 저장만 건너뛴다 */
  }
}

/**
 * 자동 저장 + 이탈 경고 시작. subscribe 는 store.subscribe 를 그대로 넘긴다(순환 import 방지).
 * 게스트는 저장도 복원도 하지 않는다. 편집이 한 번이라도 있으면 beforeunload 경고를 건다.
 */
export function startPersistence(
  subscribe: (fn: (s: { doc: Doc; past: unknown[] }, prev: { doc: Doc }) => void) => () => void,
  getState: () => { doc: Doc; past: unknown[] },
  owner: string,
): () => void {
  let timer = 0;
  let dirty = false;
  const flush = (): void => {
    if (!timer) return;
    window.clearTimeout(timer);
    timer = 0;
    saveDoc(owner, getState().doc);
  };
  const unsub = subscribe((s, prev) => {
    if (s.doc === prev.doc) return;
    dirty = true;
    window.clearTimeout(timer);
    if (owner === 'guest') return; // 게스트: 저장하지 않는다(새로고침 시 초기화)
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
    flush();
    unsub();
    window.removeEventListener('beforeunload', beforeUnload);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', hide);
  };
}
