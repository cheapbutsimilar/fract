import { useEffect, useState } from 'react';
import { engine } from './engine/engine';
import { generateThumbs } from './engine/thumbs';
import { startPersistence } from './state/persist';
import { useStore, useT } from './state/store';
import { ActionBar } from './ui/ActionBar';
import { ensureEntryMedia, inspire, openFiles } from './ui/actions';
import { requestEnter } from './ui/intro/enter';
import { Intro } from './ui/intro/Intro';
import { BusyOverlay } from './ui/ExportPopover';
import { FlowView } from './ui/FlowView';
import { Inspector } from './ui/Inspector';
import { LeftPanel } from './ui/LeftPanel';
import { CellMenu, Stage } from './ui/Stage';
import { Timeline } from './ui/Timeline';
import { TopBar } from './ui/TopBar';

function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div role="status" className="kx-pop kx-glass fixed left-1/2 top-16 z-[90] -translate-x-1/2 rounded-full px-4 py-2 text-[12px] text-fg">
      {toast}
    </div>
  );
}

function DropOverlay() {
  const [over, setOver] = useState(false);
  const t = useT();
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const dragover = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      void openFiles(Array.from(e.dataTransfer?.files ?? []));
      // 인트로 중에 놓으면 불러온 결과를 볼 수 있도록 스튜디오로 들어간다
      if (useStore.getState().intro) requestEnter();
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', dragover);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', dragover);
      window.removeEventListener('drop', drop);
    };
  }, []);
  if (!over) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[110] grid place-items-center bg-black/60">
      <div className="rounded-2xl border border-dashed border-accent px-10 py-8 text-center">
        <div className="kx-label !text-accent">Drop to load</div>
        <div className="mt-2 text-[15px] font-medium">{t('이미지 · 영상 · 오디오를 놓으세요')}</div>
      </div>
    </div>
  );
}

export default function App() {
  const view = useStore((s) => s.view);
  const sourceId = useStore((s) => s.source?.id ?? 0);
  const intro = useStore((s) => s.intro);

  useEffect(() => {
    engine.start();
    // 컨텍스트 손실 중 만들어진 썸네일은 비어 있을 수 있으므로 복구 시 다시 만든다
    engine.onGlRestored = () => void generateThumbs();
    // 첫 화면부터 캔버스가 살아 있게: 소스가 없으면 대표 샘플 + 시그니처 룩
    void ensureEntryMedia();
    // 노드 그래프·설정 자동 저장 + 이탈 경고 (브라우저 제스처로 인한 작업 손실 방지)
    return startPersistence(useStore.subscribe, useStore.getState);
  }, []);

  // 썸네일은 소스가 바뀔 때만 한 번 생성한다.
  useEffect(() => {
    void generateThumbs();
  }, [sourceId]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && (t as HTMLInputElement).type !== 'range') return;
      const st = useStore.getState();
      // 인트로 중에는 스튜디오 단축키를 막고 Enter만 입장으로 쓴다
      if (st.intro) {
        // 키를 누르고 있을 때의 반복 keydown도 기본 동작(포커스된 ENTER. 버튼 클릭)을 막아야 한다
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!e.repeat) requestEnter();
        }
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod || e.altKey) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          st.ui({ playing: !st.playing });
          break;
        case 'i':
        case 'I':
          void inspire();
          break;
        case 's':
        case 'S':
          if (st.source) st.shuffle();
          break;
        case 'b':
        case 'B':
          st.ui({ bypass: !st.bypass });
          break;
        case '\\':
          st.ui({ compare: !st.compare });
          break;
        case 'a':
        case 'A':
          st.ui({ timelineOpen: !st.timelineOpen });
          break;
        case '1':
          st.ui({ view: 'studio' });
          break;
        case '2':
          st.ui({ view: 'flow', cellMenu: null });
          break;
        case 'Escape':
          if (st.tool === 'pen') st.ui({ tool: 'select' });
          break;
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // 인트로는 스튜디오 대신 전체 화면으로 렌더 (스튜디오 상태는 스토어에, 엔진은 계속 동작)
  // DropOverlay는 인트로 중에도 마운트해 파일 드롭 시 브라우저가 파일로 이동하지 않게 한다
  if (intro)
    return (
      <>
        <Intro />
        <DropOverlay />
      </>
    );

  return (
    <div className="flex h-full flex-col bg-app text-fg">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <LeftPanel />
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            {view === 'studio' ? <Stage /> : <FlowView />}
            <ActionBar />
          </div>
          <Timeline />
        </main>
        {view === 'studio' && <Inspector />}
      </div>
      <CellMenu />
      <DropOverlay />
      <BusyOverlay />
      <Toast />
    </div>
  );
}
