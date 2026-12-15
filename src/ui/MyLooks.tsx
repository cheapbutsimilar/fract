import { useRef, useState } from 'react';
import { saveEntry, serializeLook, useLibrary, type SavedLook } from '../state/library';
import { saveCurrentLook } from './lookSave';
import { useStore, useT } from '../state/store';
import { Btn } from './controls';
import { deleteEntry, renameEntry } from './LibraryControls';

function download(item: SavedLook) {
  const blob = new Blob([JSON.stringify(serializeLook(item))], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = item.name + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

export function MyLooks({ items }: { items: SavedLook[] }) {
  const t = useT();
  const selected = useStore((s) => s.lookId);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { notify, ui, mutate } = useStore.getState();
  // 캡처는 여기서 직접 하지 않고 lookSave 로 넘긴다 — 이 폼의 썸네일 규칙은 + 룩 저장과 같다
  const save = async (existing?: SavedLook) => {
    if (existing && !window.confirm(t('현재 작업으로 덮어쓸까요?') + ' ' + existing.name)) return;
    setBusy(true);
    try {
      const id = await saveCurrentLook({ existing, name: existing ? existing.name : name.trim() });
      if (id) {
        ui({ lookId: id });
        if (!existing) setName('');
      }
    } catch {
      notify(t('미리보기를 캡처하지 못했습니다'));
    } finally {
      setBusy(false);
    }
  };
  const importFile = async (file: File) => {
    const { owner } = useLibrary.getState();
    try {
      const { lookFile } = await import('../state/lookFile');
      const value = lookFile.parse(JSON.parse(await file.text()));
      await saveEntry({ ...value, kind: 'look' }, undefined, false, owner);
    } catch {
      notify(t('유효한 FRACT 룩 JSON 파일을 선택하세요'));
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="min-w-0 flex-1 rounded-md border border-line2 bg-s2 px-2 text-xs select-text"
          aria-label={t('룩 이름')}
          placeholder={t('룩 이름')}
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          disabled={busy || !name.trim()}
          className="rounded-md bg-accent px-2 py-1.5 text-xs font-medium text-app disabled:opacity-50"
        >
          {t('룩 저장')}
        </button>
      </form>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = '';
        }}
      />
      <Btn onClick={() => picker.current?.click()}>{t('JSON 가져오기')}</Btn>
      {items.map((item) => (
        <article key={item.id} className="border-t border-line pt-3">
          <button
            className="group w-full text-left"
            aria-pressed={item.id === selected}
            onClick={() => {
              mutate(() => item.doc, { fresh: true });
              ui({
                lookId: item.id,
                shaderSel: null,
                cellMenu: null,
                stillSeconds: item.seconds,
                timelineOpen: !!item.doc.markers.length,
              });
            }}
          >
            <img
              src={item.thumbnail}
              alt=""
              className="h-28 w-full rounded-lg border border-line bg-black object-contain group-aria-pressed:border-accent"
            />
            <span className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{item.name}</span>
              <span className="text-accent">{t('적용')}</span>
            </span>
          </button>
          <div className="mt-2 flex flex-wrap gap-1.5 [&>button]:h-6 [&>button]:px-2 [&>button]:text-[11px]">
            <Btn disabled={busy} onClick={() => void save(item)}>
              {t('덮어쓰기')}
            </Btn>
            <Btn onClick={() => renameEntry(item)}>{t('이름 변경')}</Btn>
            <Btn
              onClick={() => void saveEntry({ ...serializeLook(item), name: item.name.slice(0, 114) + ' copy', kind: 'look' })}
            >
              {t('복제')}
            </Btn>
            <Btn onClick={() => download(item)}>{t('JSON 내보내기')}</Btn>
            <Btn onClick={() => deleteEntry(item)}>{t('삭제')}</Btn>
          </div>
        </article>
      ))}
      {!items.length && (
        <p className="text-xs leading-relaxed text-fg3">
          {t('현재 그래프, 설정, 모듈레이션과 타임라인 마커를 함께 저장합니다.')}
        </p>
      )}
    </div>
  );
}
