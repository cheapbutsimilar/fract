// 캔버스 입력 판정 헬퍼 + 브라우저 기본 우클릭/휠 클릭 동작 차단
//
// 웨일(Naver Whale) 등 우클릭 드래그 제스처 방어: 캔버스 안에서는 우클릭에 어떤 드래그 동작도 배정하지 않고,
// contextmenu · pointerdown/mousedown(button 2) · auxclick 을 window 캡처 단계에서 가장 먼저 막는다.

/** 텍스트 입력 중인지 (range 슬라이더는 제외 — App 단축키 규칙과 동일) */
export function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') return (el as HTMLInputElement).type !== 'range';
  return false;
}

/** 카드 안의 조작 요소 (드래그·팬을 시작하지 않는다) */
export function isInteractive(t: Element | null): boolean {
  return !!t?.closest('input,textarea,select,button,a,label,[contenteditable="true"],[data-no-drag]');
}

/** 빈 캔버스인지 (카드·메뉴·툴바 위가 아님) */
export function isEmptyCanvas(t: Element | null): boolean {
  return !!t && !t.closest('[data-node-id],[data-flow-ui],[data-flow-menu]');
}

/**
 * root 안에서 일어난 우클릭·보조 클릭의 브라우저 기본 동작을 캡처 단계 최우선으로 막는다.
 * 엄지 버튼(3·4)은 뒤로/앞으로 가기 기본 동작을 막아 캔버스 팬으로 쓴다.
 * onMenu 는 contextmenu 때만 불린다 (제자리 메뉴 열기).
 */
export function guardContextMenu(
  getRoot: () => HTMLElement | null,
  onMenu: (e: MouseEvent) => void,
): () => void {
  const inside = (e: Event): boolean => {
    const root = getRoot();
    const t = e.target as Node | null;
    return !!root && !!t && (root.contains(t) || !!(t as Element).closest?.('[data-flow-menu]'));
  };
  const ctx = (e: MouseEvent) => {
    if (!inside(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    onMenu(e);
  };
  const right = (e: MouseEvent) => {
    if (!inside(e)) return;
    if (e.button === 2) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else if (e.button === 3 || e.button === 4) {
      // 엄지(사이드) 버튼: 캔버스 팬에 쓴다 — 브라우저 뒤로/앞으로 가기로 새지 않게 기본 동작을 막는다
      e.preventDefault();
    } else if (e.button === 1 && e.type === 'mousedown') {
      // 휠 클릭 자동 스크롤 차단 (팬은 pointerdown 에서 처리)
      e.preventDefault();
    }
  };
  const aux = (e: MouseEvent) => {
    if (!inside(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const opts = { capture: true, passive: false } as const;
  window.addEventListener('contextmenu', ctx, opts);
  window.addEventListener('pointerdown', right, opts);
  window.addEventListener('mousedown', right, opts);
  window.addEventListener('pointerup', right, opts);
  window.addEventListener('mouseup', right, opts);
  window.addEventListener('auxclick', aux, opts);
  return () => {
    window.removeEventListener('contextmenu', ctx, opts);
    window.removeEventListener('pointerdown', right, opts);
    window.removeEventListener('mousedown', right, opts);
    window.removeEventListener('pointerup', right, opts);
    window.removeEventListener('mouseup', right, opts);
    window.removeEventListener('auxclick', aux, opts);
  };
}
