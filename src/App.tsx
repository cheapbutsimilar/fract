import { useEffect, useState } from 'react';
import { startLayers } from './engine/layers';
import { engine } from './engine/engine';
import { resolveFps } from './engine/export';
import { generateThumbs } from './engine/thumbs';
import { startLibrary } from './state/library';
import { loadSavedDoc, startPersistence } from './state/persist';
import { useLibrary } from './state/library';
import { compactWorkspace, useStore, useT } from './state/store';
import { runtime } from './state/runtime';
import { ActionBar } from './ui/ActionBar';
import { ensureEntryMedia, inspire, openFiles } from './ui/actions';
import { requestEnter } from './ui/intro/enter';
import { Intro } from './ui/intro/Intro';
import { BusyOverlay } from './ui/ExportPopover';
import { ConsoleView } from './ui/ConsoleView';
import { FlowView } from './ui/FlowView';
import { MaskStudio } from './ui/flow/MaskStudio';
import { ShortcutsHelp } from './ui/ShortcutsHelp';
import { stepBrush } from './ui/brushSize';
import { Inspector } from './ui/Inspector';
import { LeftPanel } from './ui/LeftPanel';
import { CellMenu, Stage } from './ui/Stage';
import { Timeline } from './ui/Timeline';
import { MediaWorkspace } from './ui/MediaWorkspace';
import { TopBar } from './ui/TopBar';
import { readPairingFromLocation } from './mcp/consoleStore';

function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div role="status" className="kx-pop kx-glass pointer-events-none fixed left-1/2 top-16 max-lg:top-32 z-[90] -translate-x-1/2 rounded-full px-4 py-2 text-[12px] text-fg">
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
      depth = 0;
      setOver(false);
      if (e.defaultPrevented) return;
      e.preventDefault();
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

  useEffect(startLibrary, []);
  useEffect(startLayers, []);
  useEffect(() => {
    const media = compactWorkspace;
    if (!media) return;
    const resize = () => {
      const s = useStore.getState();
      s.ui({ leftOpen: !media.matches, tab: media.matches ? null : s.tab ?? 'stretch' });
    };
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  // #mcp=…&t=… 페어링 URL 로 들어왔으면 토큰을 주소창에서 지우고 MCP 로 안내한다(연결은 사용자가 누른다)
  useEffect(() => {
    if (readPairingFromLocation()) {
      useStore.setState({ intro: false });
      useStore.getState().ui({ view: 'console' });
    }
  }, []);
  useEffect(() => {
    engine.start();
    // 컨텍스트 손실 중 만들어진 썸네일은 비어 있을 수 있으므로 복구 시 다시 만든다
    engine.onGlRestored = () => void generateThumbs();
    // 로그인 사용자만 문서를 자동 저장한다(게스트는 새로고침 시 초기화).
    // 화면을 띄운 직후에는 Supabase 세션 복원이 아직 끝나지 않았으므로, 로그인 상태가 확인되는 순간
    // 아직 편집 전이라면 저장본을 한 번 복원한다.
    const persist = (owner: string) => {
      const now = useStore.getState();
      if (!now.lastEdit && !now.past.length && !now.future.length) {
        const saved = loadSavedDoc(owner);
        if (saved) {
          useStore.setState({ doc: saved, lookId: null, shaderSel: null, maskEdit: null });
          now.notify('로그인 계정의 작업을 복원했습니다');
        }
      }
      return startPersistence(useStore.subscribe, useStore.getState, owner);
    };
    let stop = persist(useLibrary.getState().owner);
    const unsubAuth = useLibrary.subscribe(({ owner }, prev) => {
      if (owner === prev.owner) return;
      stop();
      stop = persist(owner);
    });
    return () => {
      unsubAuth();
      stop();
    };
  }, []);

  // 인트로에서도 미리 로드하고, 실패했으면 입장할 때 다시 시도한다.
  useEffect(() => {
    void ensureEntryMedia();
  }, [intro]);

  // 썸네일은 소스가 바뀔 때만 한 번 생성한다.
  useEffect(() => {
    void generateThumbs();
    // 영상은 로드 직후 프레임이 어두울 수 있다 — 잠깐 재생된 뒤 한 번 더 그려 사이드바가 실제 화면을 닮게 한다
    if (useStore.getState().source?.kind !== 'video') return;
    const again = window.setTimeout(() => void generateThumbs(), 1200);
    return () => window.clearTimeout(again);
  }, [sourceId]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.isComposing || e.defaultPrevented || t?.isContentEditable) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && (t as HTMLInputElement).type !== 'range') return;
      const st = useStore.getState();
      // 단축키 안내가 떠 있으면 Esc·? 만 받는다
      if (st.helpOpen) {
        if (e.key === 'Escape' || e.key === '?') {
          e.preventDefault();
          st.ui({ helpOpen: false });
        }
        return;
      }
      if (document.querySelector('dialog[open]') || st.busy) return;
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
      if (e.key === '?') {
        e.preventDefault();
        st.ui({ helpOpen: true });
        return;
      }
      // 그리기 도구 브러시 크기 — [ 작게 / ] 크게 (Alt+우클릭 드래그와 같은 값)
      if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        stepBrush(e.key === ']' ? 1 : -1);
        return;
      }
      const workspace = st.view === 'studio' || st.view === 'flow';
      if ((workspace || st.view === 'media') && !st.exportOpen && !t?.closest?.('[data-flow-menu]')) {
        if (e.key === ' ') {
          e.preventDefault();
          if (!e.repeat) st.ui({ holdingOriginal: true });
          return;
        }
        if (workspace && e.key === '\\') {
          e.preventDefault();
          if (!e.repeat) st.toggleRail();
          return;
        }
        if (workspace && (e.key.toLowerCase() === 's' || (e.shiftKey && e.key.toLowerCase() === 'r'))) {
          e.preventDefault();
          if (!e.repeat && st.source) {
            if (e.key.toLowerCase() === 's') st.shuffle();
            else st.remix();
          }
          return;
        }
      }
      switch (e.key) {
        case 'k':
        case 'K':
          if (e.repeat) return;
          e.preventDefault();
          st.ui({ playing: !st.playing });
          break;
        // A held key repeats: without the guard these toggles flicker and Inspire keeps cycling samples.
        case 'i':
        case 'I':
          if (e.repeat) return;
          void inspire();
          break;
        case 'b':
        case 'B':
          if (e.repeat) return;
          st.ui({ bypass: !st.bypass });
          break;
        case 'a':
        case 'A':
          if (e.repeat) return;
          st.ui({ timelineOpen: !st.timelineOpen });
          break;
        case 'ArrowLeft':
        case 'ArrowRight': {
          // 입력·분할선·메뉴·슬라이더에 포커스가 있으면 그쪽 키 조작을 그대로 둔다
          if (
            t &&
            (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) ||
              t.closest?.('[role="separator"], [role="menu"], [role="listbox"], [role="slider"], [role="dialog"]'))
          )
            break;
          // 1프레임 이동 — Shift 로 5프레임. 프레임은 Export FPS 기준
          const fps = resolveFps(st.exp.fps, st.srcFps);
          const frames = e.shiftKey ? 5 : 1;
          e.preventDefault();
          engine.seek(
            Math.max(0, Math.min(runtime.duration, runtime.time + ((e.key === 'ArrowLeft' ? -1 : 1) * frames) / fps)),
          );
          break;
        }
        case '1':
          st.ui({ view: 'studio' });
          break;
        case '2':
          st.ui({ view: 'flow' });
          break;
        case '3':
          st.ui({ view: 'media' });
          break;
        case '4':
          st.ui({ view: 'console' });
          break;
        case 'Escape':
          if (st.tool === 'pen') st.ui({ tool: 'select' });
          break;
      }
    };
    // Release even if focus moved into a text field or the tab lost focus.
    const release = () => {
      const st = useStore.getState();
      if (st.holdingOriginal) st.ui({ holdingOriginal: false });
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space') release();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
      release();
    };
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
      <div className="relative flex min-h-0 flex-1">
        {view === 'media' ? <MediaWorkspace /> : <>
        {view !== 'console' && <LeftPanel key={view} />}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 [container-type:size]">
            {view === 'studio' ? <Stage /> : view === 'flow' ? <FlowView /> : <ConsoleView />}
            {view !== 'console' && <ActionBar />}
          </div>
          {view !== 'console' && <Timeline />}
        </main>
        {view === 'studio' && <Inspector />}
        </>}
      </div>
      <MaskStudio />
      <ShortcutsHelp />
      <CellMenu />
      <DropOverlay />
      <BusyOverlay />
      <Toast />
    </div>
  );
}
