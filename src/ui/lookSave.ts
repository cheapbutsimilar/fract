// My Looks 저장 공통 경로 — Looks 상단의 원클릭 `+ 룩 저장`과 My Looks 안의 이름 입력 폼이 함께 쓴다.
// 현재 화면을 캡처해 썸네일로 쓰고, 지금 문서(그래프·설정·마커)를 그대로 저장한다.
import { engine } from '../engine/engine';
import { T } from '../state/i18n';
import { saveEntry, useLibrary, type SavedLook } from '../state/library';
import { onFrame } from '../state/runtime';
import { useStore } from '../state/store';

// WebGL 기본 프레임버퍼가 해제되기 전, 실제로 렌더된 프레임을 작게 복사한다.
export function capture(): Promise<string> {
  return new Promise((resolve, reject) => {
    const off = onFrame(() => {
      off();
      window.clearTimeout(timer);
      const canvas = document.createElement('canvas');
      const src = engine.canvas;
      const k = 288 / Math.max(src.width, src.height);
      canvas.width = Math.max(1, Math.round(src.width * k));
      canvas.height = Math.max(1, Math.round(src.height * k));
      try {
        canvas.getContext('2d')!.drawImage(src, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch (err) {
        reject(err);
      }
    });
    const timer = window.setTimeout(() => {
      off();
      reject();
    }, 4000);
  });
}

/** 아직 쓰지 않은 이름 — `Custom Look #1`, `#2` … (이미 저장된 이름은 건너뛴다) */
export function nextLookName(): string {
  const base = T('커스텀 룩');
  const used = new Set(useLibrary.getState().items.filter((i) => i.kind === 'look').map((i) => i.name));
  let n = 1;
  while (used.has(`${base} #${n}`)) n++;
  return `${base} #${n}`;
}

/**
 * 현재 화면을 My Looks 에 저장하고 그 id 를 돌려준다.
 * 이름을 주지 않으면 자동 이름을 쓴다(원클릭 저장). 기존 항목을 주면 그 이름 그대로 덮어쓴다.
 */
export async function saveCurrentLook(opts: { existing?: SavedLook; name?: string; thumbnail?: string } = {}): Promise<string | null> {
  const { doc, stillSeconds: seconds } = useStore.getState();
  const { owner } = useLibrary.getState();
  const thumbnail = opts.thumbnail ?? (await capture());
  const name = opts.name?.trim() || opts.existing?.name || nextLookName();
  const id = await saveEntry(
    { ...opts.existing, kind: 'look', name, doc, seconds, thumbnail },
    undefined,
    false,
    owner,
  );
  if (id) useStore.getState().ui({ lookId: id });
  return id;
}
