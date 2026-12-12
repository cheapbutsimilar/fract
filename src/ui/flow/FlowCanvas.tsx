// Flow 2.0 노드 캔버스: 자유 배치 · 팬/줌 · 미니맵 · 베지어 배선 · 병렬 분기 · 신호→파라미터 패칭 · 전용 우클릭 메뉴.
//
// 조작 규칙
// - 좌클릭: 헤더 드래그 = 노드 이동, 포트 드래그 = 배선, 빈 곳 드래그 = 팬, 빈 곳 더블클릭 = 퀵 추가
// - Space + 좌클릭 드래그 / 휠 클릭 드래그 = 팬, 휠 = 커서 기준 줌
// - 우클릭: 제자리 메뉴 전용 (우클릭 드래그에는 어떤 동작도 배정하지 않는다 — 웨일 제스처 방어)
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { previewHub } from '../../engine/preview';
import { modTargets } from '../../engine/mods';
import * as G from '../../state/graph';
import { T, tf } from '../../state/i18n';
import { useStore } from '../../state/store';
import type { ModSource, NodePos } from '../../state/types';
import { cx } from '../controls';
import { chainColor, SIG_COLOR } from './constants';
import { FlowController, FlowCtx, readPos, wirePath, writePos } from './controller';
import { Menu, type MenuItem } from './ContextMenu';
import { AudioCard, BranchOutCard, OutputCard, SourceCard } from './FixedNodes';
import { PipeCard } from './FlowNode';
import { buildModel, type VNode } from './graphModel';
import { guardContextMenu, isEmptyCanvas, isInteractive, isTyping } from './input';
import { boundsOf, keepPlaced, resolvePositions } from './layout';
import { canvasMenu, nodeMenu, paramMenu, type MenuEnv } from './menus';
import { Minimap } from './Minimap';
import { addNodeAt, autoArrange, chainOf, connectImage, newBranchAt, type AddTarget } from './ops';
import { QuickAdd } from './QuickAdd';
import { Toolbar } from './Toolbar';
import { Wires } from './Wires';

interface MenuState {
  /** 열 때마다 증가 — Menu 를 새로 마운트해 이전 메뉴의 하위 메뉴·강조 상태를 버린다 */
  seq: number;
  x: number;
  y: number;
  title?: string;
  items: MenuItem[];
}

interface QuickState {
  x: number;
  y: number;
  world: NodePos;
  target: AddTarget;
  title?: string;
}

/** 드래그 판정 임계값(화면 px) */
const SLOP = 4;

let menuSeq = 0;

export function FlowCanvas() {
  const [ctl] = useState(() => new FlowController());
  const doc = useStore((s) => s.doc);
  const root = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [quick, setQuick] = useState<QuickState | null>(null);
  const [panning, setPanning] = useState(false);
  const space = useRef({ down: false, used: false });
  const selRef = useRef(selected);
  selRef.current = selected;

  const model = useMemo(() => buildModel(doc), [doc]);
  const pos = useMemo(() => resolvePositions(doc), [doc]);
  // 와이어 레이어는 구조(연결·바이패스·신호 와이어)가 바뀔 때만 다시 렌더한다 — 슬라이더 조작마다 리렌더하지 않도록
  const edgeKey = model.edges.map((e) => `${e.id}${e.dim ? '~' : ''}${e.color}`).join('|');
  const modKey = model.mods.map((m) => `${m.id}:${m.from}>${m.to}`).join('|');
  const edges = useMemo(() => model.edges, [edgeKey]);
  const mods = useMemo(() => model.mods, [modKey]);
  // 카드 좌표가 바뀌면(커밋·undo) 와이어를 다시 측정
  useLayoutEffect(() => ctl.schedule(), [ctl, pos]);

  // ── 뷰 명령 ──
  const fit = useCallback(() => {
    const r = ctl.rects();
    ctl.vp.fit(boundsOf(r));
  }, [ctl]);
  const reset = useCallback(() => ctl.vp.reset(), [ctl]);
  const arrange = useCallback(() => {
    autoArrange(ctl.sizeOf);
    requestAnimationFrame(() => requestAnimationFrame(fit));
  }, [ctl, fit]);

  const env: MenuEnv = useMemo(() => ({ fit, reset, arrange, select: setSelected }), [fit, reset, arrange]);

  const openQuick = useCallback(
    (clientX: number, clientY: number, target: AddTarget = { kind: 'free' }, title?: string) => {
      setMenu(null);
      setQuick({ x: clientX, y: clientY, world: ctl.vp.toWorld(clientX, clientY), target, title });
    },
    [ctl],
  );

  // 카드가 컨트롤러로 여는 노드 메뉴
  ctl.select = setSelected;
  ctl.openNodeMenu = (id, x, y) => {
    setQuick(null);
    setSelected(id);
    setMenu({ seq: ++menuSeq, x, y, items: nodeMenu(id, env) });
  };

  // ── 마운트: 뷰포트 연결 · 미니 프리뷰 활성 · 첫 진입 Fit ──
  useEffect(() => {
    const r = root.current;
    const w = world.current;
    if (!r || !w) return;
    ctl.vp.attach(r, w);
    previewHub.setActive(true);
    // 디버그·브라우저 테스트용 (개발 서버에서만)
    if (import.meta.env.DEV) (window as unknown as { __fractFlow?: FlowController }).__fractFlow = ctl;
    let raf = 0;
    if (!ctl.vp.restored) raf = requestAnimationFrame(() => requestAnimationFrame(fit));
    const onFit = () => fit();
    window.addEventListener('fract:flow-fit', onFit);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('fract:flow-fit', onFit);
      previewHub.setActive(false);
      ctl.dispose();
    };
  }, [ctl, fit]);

  // ── 우클릭: 브라우저 메뉴 차단 + 제자리 메뉴 ──
  useEffect(
    () =>
      guardContextMenu(
        () => root.current,
        (e) => {
          const t = e.target as Element;
          if (t.closest?.('[data-flow-menu]') || t.closest?.('[data-flow-ui]')) return;
          const r = root.current!.getBoundingClientRect();
          const x = e.clientX || r.left + r.width / 2;
          const y = e.clientY || r.top + r.height / 2;
          setQuick(null);
          const card = t.closest?.<HTMLElement>('[data-node-id]');
          if (card) {
            const id = card.dataset.nodeId!;
            setSelected(id);
            const items = nodeMenu(id, env);
            if (items.length) setMenu({ seq: ++menuSeq, x, y, items });
            return;
          }
          setMenu({ seq: ++menuSeq, x, y, items: canvasMenu(ctl.vp.toWorld(x, y), env) });
        },
      ),
    [ctl, env],
  );

  // ── 휠 줌 (Options 스크롤 영역 안에서는 스크롤 우선) ──
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    const wheel = (e: WheelEvent) => {
      const t = e.target as Element;
      if (t.closest('[data-flow-menu]')) return;
      const sc = t.closest<HTMLElement>('[data-flow-scroll],.kx-scroll');
      if (sc && sc.scrollHeight > sc.clientHeight + 1 && !e.ctrlKey) return;
      e.preventDefault();
      const rr = r.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      ctl.vp.zoomAt(e.clientX - rr.left, e.clientY - rr.top, ctl.vp.z * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    r.addEventListener('wheel', wheel, { passive: false });
    return () => r.removeEventListener('wheel', wheel);
  }, [ctl]);

  // ── 키보드 ──
  useEffect(() => {
    // Space: 누르고 있는 동안 팬 모드. 드래그 없이 떼면 재생/정지(App 단축키와 동일한 동작)
    const down = (e: KeyboardEvent) => {
      if (e.key !== ' ' || isTyping(e.target) || (e.target as Element)?.closest?.('[data-flow-menu]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || space.current.down) return;
      space.current = { down: true, used: false };
      if (root.current) root.current.style.cursor = 'grab';
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== ' ' || !space.current.down) return;
      e.preventDefault();
      const used = space.current.used;
      space.current = { down: false, used: false };
      if (root.current) root.current.style.cursor = '';
      if (!used) {
        const s = useStore.getState();
        s.ui({ playing: !s.playing });
      }
    };
    const blur = () => {
      space.current = { down: false, used: false };
      if (root.current) root.current.style.cursor = '';
    };
    const keys = (e: KeyboardEvent) => {
      if (isTyping(e.target) || (e.target as Element)?.closest?.('[data-flow-menu]')) return;
      const s = useStore.getState();
      const sel = selRef.current;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        if (sel && G.locate(s.doc, sel)) {
          const nid = s.flowDuplicate(sel);
          if (nid) setSelected(nid);
        }
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!sel) return;
        e.preventDefault();
        if (G.locate(s.doc, sel)) s.flowDelete(sel);
        else if (sel.startsWith('out:')) s.flowRemoveBranch(sel.slice(4));
        else return;
        setSelected(null);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fit();
      } else if (e.key === '0') {
        e.preventDefault();
        reset();
      } else if (e.key === 'Escape') {
        setSelected(null);
      }
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('keydown', keys);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('keydown', keys);
      window.removeEventListener('blur', blur);
    };
  }, [fit, reset]);

  // ── 포인터: 팬 · 노드 드래그 · 배선 ──
  const track = (el: HTMLElement, e: React.PointerEvent, move: (ev: PointerEvent) => void, end: (ev: PointerEvent, cancel: boolean) => void) => {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 이미 해제된 포인터 */
    }
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) move(ev);
    };
    const fin = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      el.removeEventListener('pointermove', mv);
      el.removeEventListener('pointerup', fin);
      el.removeEventListener('pointercancel', fin);
      end(ev, ev.type === 'pointercancel');
    };
    el.addEventListener('pointermove', mv);
    el.addEventListener('pointerup', fin);
    el.addEventListener('pointercancel', fin);
  };

  const startPan = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    let lx = e.clientX;
    let ly = e.clientY;
    let moved = false;
    const sx = e.clientX;
    const sy = e.clientY;
    setPanning(true);
    setMenu(null);
    track(
      el,
      e,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > SLOP) moved = true;
        if (space.current.down) space.current.used = true;
        ctl.vp.pan(ev.clientX - lx, ev.clientY - ly);
        lx = ev.clientX;
        ly = ev.clientY;
      },
      () => {
        setPanning(false);
      },
    );
  };

  const startNodeDrag = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    const card = ctl.element(id);
    if (!card) return;
    const start = readPos(card);
    const w0 = ctl.vp.toWorld(e.clientX, e.clientY);
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let p = start;
    card.style.zIndex = '5';
    track(
      e.currentTarget,
      e,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < SLOP) return;
        moved = true;
        const w = ctl.vp.toWorld(ev.clientX, ev.clientY);
        p = { x: Math.round(start.x + w.x - w0.x), y: Math.round(start.y + w.y - w0.y) };
        writePos(card, p);
        ctl.schedule();
      },
      (_ev, cancel) => {
        // 드래그한 카드는 선택 상태이므로 선택 z-index 로 되돌린다
        card.style.zIndex = '4';
        if (!moved) return;
        if (cancel) {
          writePos(card, start);
          ctl.schedule();
          return;
        }
        // 저장 좌표가 없는 뒤쪽 노드(·Output)가 놓은 카드를 따라 튀지 않도록 현재 좌표로 함께 고정 (한 번의 undo 스텝)
        useStore.getState().mutate((d) => keepPlaced(d, G.setPos(d, id, p)), { fresh: true });
      },
    );
  };

  const highlight = useRef<HTMLElement | null>(null);
  const setHighlight = (el: HTMLElement | null) => {
    if (highlight.current === el) return;
    if (highlight.current) highlight.current.style.outline = '';
    highlight.current = el;
    if (el) {
      el.style.outline = '2px solid #d7ff3e';
      el.style.outlineOffset = '3px';
      el.style.borderRadius = '14px';
    }
  };

  const startWire = (e: React.PointerEvent<HTMLDivElement>, port: HTMLElement) => {
    const type = port.dataset.port as 'in' | 'out' | 'sig';
    const node = port.dataset.portNode!;
    const sig = port.dataset.sig as ModSource | undefined;
    const a = ctl.anchor(port.dataset.anchor!);
    if (!a) return;
    const color = sig ? SIG_COLOR[sig] : '#d7ff3e';
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    setMenu(null);
    const cardAt = (x: number, y: number): HTMLElement | null => {
      const t = document.elementFromPoint(x, y);
      const c = t?.closest<HTMLElement>('[data-node-id]') ?? null;
      return c && c.dataset.nodeId !== node && root.current?.contains(c) ? c : null;
    };
    track(
      e.currentTarget,
      e,
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < SLOP) return;
        moved = true;
        const w = ctl.vp.toWorld(ev.clientX, ev.clientY);
        ctl.setPreview(type === 'in' ? wirePath(w, a) : wirePath(a, w), color, type === 'sig');
        const c = cardAt(ev.clientX, ev.clientY);
        setHighlight(c && c.dataset.nodeKind !== 'audio' && !(type !== 'in' && c.dataset.nodeKind === 'source') ? c : null);
      },
      (ev, cancel) => {
        ctl.setPreview(null);
        setHighlight(null);
        if (!moved || cancel) return;
        const t = document.elementFromPoint(ev.clientX, ev.clientY);
        const inRoot = !!t && !!root.current?.contains(t);
        const card = cardAt(ev.clientX, ev.clientY);
        const target = card?.dataset.nodeId ?? null;
        const s = useStore.getState();

        if (type === 'sig') {
          if (!target || !sig) return;
          const n = G.locate(s.doc, target)?.node;
          if (!n || !modTargets(n).length) {
            s.notify(T('이 노드에는 신호를 연결할 파라미터가 없습니다'));
            return;
          }
          setMenu({ seq: ++menuSeq, x: ev.clientX, y: ev.clientY, title: tf('{a} → 파라미터', { a: sig.toUpperCase() }), items: paramMenu(sig, target) });
          return;
        }

        if (type === 'out') {
          if (target) {
            connectImage(node, target);
            return;
          }
          if (!inRoot || !isEmptyCanvas(t)) return;
          // 빈 곳: 소스면 새 분기를 만들고, 그 자리에 넣을 노드를 고른다
          if (node === G.SOURCE_ID) {
            const w = ctl.vp.toWorld(ev.clientX, ev.clientY);
            const b = newBranchAt(w);
            openQuick(ev.clientX, ev.clientY, { kind: 'branch', branch: b }, T('새 분기에 넣을 노드'));
            return;
          }
          const chain = chainOf(s.doc, node);
          if (!chain) return;
          openQuick(
            ev.clientX,
            ev.clientY,
            chain === G.LOOSE ? { kind: 'looseAfter', from: node } : { kind: 'after', chain, after: node },
            T('이 뒤에 이어 붙일 노드'),
          );
          return;
        }

        // 입력 포트에서 끌기: 다른 노드 위 = 그 노드 뒤로 연결, 빈 곳 = 연결 끊기
        if (target) {
          connectImage(target, node);
          return;
        }
        if (inRoot && isEmptyCanvas(t) && G.locate(s.doc, node)) s.flowDisconnect(node);
      },
    );
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return; // 우클릭은 메뉴 전용 (가드가 이미 막는다)
    const t = e.target as Element;
    if (t.closest('[data-flow-menu],[data-flow-ui]')) return;
    if (e.button === 1 || e.button === 3 || e.button === 4) {
      // 휠 클릭·엄지(사이드) 버튼 = 캔버스 팬
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (space.current.down) {
      e.preventDefault();
      startPan(e);
      return;
    }
    const port = t.closest<HTMLElement>('[data-port]');
    if (port) {
      e.preventDefault();
      startWire(e, port);
      return;
    }
    const card = t.closest<HTMLElement>('[data-node-id]');
    if (card) {
      const id = card.dataset.nodeId!;
      if (selRef.current !== id) setSelected(id);
      // 카드 어디를 잡아도 드래그(헤더·프리뷰·본문·라벨). 컨트롤·포트·스크롤 영역 위에서는 양보한다.
      if (!t.closest('[data-port]') && !isInteractive(t) && !t.closest('[data-flow-scroll]')) {
        e.preventDefault();
        startNodeDrag(e, id);
      }
      return;
    }
    // 빈 캔버스
    setSelected(null);
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    startPan(e);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // 헤더·포트를 누르면 root 가 포인터 캡처를 잡아 dblclick 대상도 root 가 된다 — 실제 커서 아래 요소로 판정
    if (!isEmptyCanvas(document.elementFromPoint(e.clientX, e.clientY))) return;
    openQuick(e.clientX, e.clientY);
  };

  const onQuickPick = (spec: G.NewNodeSpec) => {
    if (!quick) return;
    const id = addNodeAt(spec, quick.world, quick.target);
    if (id) setSelected(id);
  };

  const card = (v: VNode) => {
    const p = pos[v.id] ?? { x: 0, y: 0 };
    const sel = selected === v.id;
    switch (v.kind) {
      case 'source':
        return <SourceCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'audio':
        return <AudioCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'output':
        return <OutputCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'branchOut':
        return <BranchOutCard key={v.id} branch={v.branch!} x={p.x} y={p.y} selected={sel} color={chainColor(v.row)} />;
      default: {
        const loose = v.chain === G.LOOSE;
        const bname = v.row > 0 ? (doc.branches[v.row - 1]?.name ?? '').replace(/^Branch\s*/i, '').slice(0, 6) : '';
        const chip = loose ? 'LOOSE' : v.row === 0 ? `MAIN·${v.index + 1}` : `${bname || 'BR'}·${v.index + 1}`;
        return (
          <PipeCard
            key={v.id}
            node={v.node!}
            x={p.x}
            y={p.y}
            selected={sel}
            chip={chip}
            chipColor={loose ? undefined : v.row === 0 ? undefined : chainColor(v.row)}
            loose={loose}
          />
        );
      }
    }
  };

  return (
    <FlowCtx.Provider value={ctl}>
      <div
        ref={root}
        data-flow-root=""
        className={cx('kx-dots absolute inset-0 touch-none select-none overflow-hidden bg-app', panning && '!cursor-grabbing')}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <div ref={world} data-flow-world="" className="absolute left-0 top-0 h-0 w-0 origin-top-left">
          <Wires edges={edges} mods={mods} />
          {model.nodes.map(card)}
        </div>
        <Toolbar
          onAdd={() => {
            const r = root.current!.getBoundingClientRect();
            openQuick(r.left + r.width / 2 - 150, r.top + r.height / 3);
          }}
          onBranch={() => {
            const v = ctl.vp.visible();
            setSelected(G.branchOutId(newBranchAt({ x: v.x + v.w / 2 - 150, y: v.y + v.h / 2 - 100 })));
          }}
          onArrange={arrange}
          onFit={fit}
          onReset={reset}
        />
        <Minimap />
        {menu && <Menu key={menu.seq} x={menu.x} y={menu.y} title={menu.title} items={menu.items} onClose={() => setMenu(null)} />}
        {quick && <QuickAdd x={quick.x} y={quick.y} title={quick.title} onPick={onQuickPick} onClose={() => setQuick(null)} />}
      </div>
    </FlowCtx.Provider>
  );
}
