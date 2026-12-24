// 단축키 안내 — TopBar 의 ? 버튼이나 ? 키로 열린다. Esc·바깥 클릭으로 닫힌다.
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore, useT } from '../state/store';
import { IconBtn } from './controls';

interface Row {
  keys: string[];
  label: string;
}

function Key({ children }: { children: string }) {
  return (
    <kbd className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-[5px] border border-line2 bg-s3 px-1.5 font-mono text-[10.5px] leading-none text-fg">
      {children}
    </kbd>
  );
}

function Group({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="kx-label mb-0.5">{title}</h3>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4 rounded-md px-1 py-1 hover:bg-s2/60">
          <span className="text-[12px] text-fg2">{r.label}</span>
          <span className="flex shrink-0 items-center gap-1">
            {r.keys.map((k, i) => (
              <Key key={i}>{k}</Key>
            ))}
          </span>
        </div>
      ))}
    </section>
  );
}

export function ShortcutsHelp() {
  const open = useStore((s) => s.helpOpen);
  const t = useT();
  return open ? <HelpDialog onClose={() => useStore.getState().ui({ helpOpen: false })} t={t} /> : null;
}

function HelpDialog({ onClose, t }: { onClose: () => void; t: (s: string) => string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, []);

  const global: Row[] = [
    { keys: ['Space'], label: t('누르는 동안 원본 보기') },
    { keys: ['\\'], label: t('탐색기 너비 전환') },
    { keys: ['Shift', 'S', '/', 'S'], label: t('Shuffle — 현재 효과 설정 섞기') },
    { keys: ['Shift', 'R'], label: t('Remix — 효과 1~3개 조합') },
    { keys: ['K'], label: t('재생 / 일시정지') },
    { keys: ['←', '→'], label: t('1프레임 뒤 / 앞') },
    { keys: ['Shift', '←/→'], label: t('5프레임 뒤 / 앞') },
    { keys: ['Ctrl/⌘', 'Z'], label: t('실행 취소') },
    { keys: ['Ctrl/⌘', 'Shift', 'Z', '/', 'Ctrl/⌘ Y'], label: t('다시 실행') },
    { keys: ['I'], label: t('Inspire — 샘플과 룩 함께 바꾸기') },
    { keys: ['B'], label: t('전체 효과 켜기 / 끄기 (Bypass)') },
    { keys: ['A'], label: t('Audio / Motion 패널') },
    { keys: ['?'], label: t('이 단축키 안내') },
  ];
  const modes: Row[] = [
    { keys: ['1'], label: t('Studio — 캔버스에서 직접 편집') },
    { keys: ['2'], label: t('Flow — 노드 그래프로 조립') },
    { keys: ['3'], label: t('MCP — 로컬 fract-mcp 연결과 호출 로그') },
    { keys: ['4'], label: t('미디어 라이브러리') },
  ];
  const brush: Row[] = [
    { keys: ['['], label: t('브러시 크기 줄이기') },
    { keys: [']'], label: t('브러시 크기 키우기') },
    { keys: ['Alt', t('우클릭 드래그')], label: t('브러시 크기 실시간 조절') },
  ];
  const flow: Row[] = [
    { keys: ['Tab'], label: t('출력 프리뷰 모드 전환 (Graph Only · Split · Backdrop)') },
    { keys: ['R'], label: t('Auto Arrange — 노드 자동 정렬') },
    { keys: ['F'], label: t('Fit — 그래프 전체 보기') },
    { keys: ['0'], label: t('100% 줌 리셋') },
    { keys: ['Ctrl/⌘', 'D'], label: t('노드 복제') },
    { keys: ['Delete'], label: t('선택한 노드 · 브랜치 삭제') },
    { keys: ['drag'], label: t('빈 곳에서 박스 선택 · Shift로 선택 추가') },
    { keys: ['Space', 'drag'], label: t('누른 채 드래그 = 캔버스 팬') },
    { keys: ['Esc'], label: t('선택 해제') },
  ];

  return createPortal(
    <dialog
      ref={dialog}
      aria-label={t('단축키')}
      data-shortcuts-dialog=""
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto max-h-[92dvh] w-[min(780px,94vw)] overflow-y-auto rounded-2xl border border-line bg-s1 p-0 text-fg shadow-[0_40px_120px_-40px_#000] backdrop:bg-black/80 backdrop:backdrop-blur-sm"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-s1 border-b border-line px-5 py-3">
        <div>
          <div className="kx-label">Keyboard</div>
          <h2 className="text-[15px] font-medium tracking-tight">{t('단축키')}</h2>
        </div>
        <IconBtn title={t('닫기')} onClick={onClose} className="border border-line">
          <X size={15} />
        </IconBtn>
      </header>
      <div className="grid gap-5 px-5 py-4 sm:grid-cols-2" data-shortcuts-body="">
        <Group title={t('전역 · 재생')} rows={global} />
        <div className="flex flex-col gap-5">
          <Group title={t('모드 전환')} rows={modes} />
          <Group title={t('그리기 · 브러시')} rows={brush} />
          <Group title="Flow" rows={flow} />
        </div>
      </div>
      <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5 font-mono text-[10.5px] text-fg3">
        <span>{t('입력창에 포커스가 있으면 단축키는 동작하지 않습니다')}</span>
        <span className="flex shrink-0 items-center gap-1">
          <Key>Esc</Key> {t('닫기')}
        </span>
      </footer>
    </dialog>,
    document.body,
  );
}
