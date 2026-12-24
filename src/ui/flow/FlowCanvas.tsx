// Flow 2.0 노드 캔버스: 자유 배치 · 팬/줌 · 미니맵 · 베지어 배선 · 병렬 브랜치 · 신호→파라미터 패칭 · 전용 우클릭 메뉴.
//
// 조작 규칙
// - 좌클릭: 헤더 드래그 = 노드 이동, 포트 드래그 = 배선, 빈 곳 드래그 = 박스 선택, 빈 곳 더블클릭 = 퀵 추가
// - Space + 좌클릭 드래그 / 휠 클릭 드래그 = 팬, 휠 = 커서 기준 줌
// - 우클릭: 제자리 메뉴 전용 (우클릭 드래그에는 어떤 동작도 배정하지 않는다 — 웨일 제스처 방어)
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../../engine/engine';
import { CanvasHost } from '../Stage';
import { previewHub } from '../../engine/preview';
import { modTargets } from '../../engine/mods';
import * as G from '../../state/graph';
import { T, tf } from '../../state/i18n';
import { useStore } from '../../state/store';
import type { ModSource, NodePos } from '../../state/types';
import { cx } from '../controls';
import { NODE_MIME, paletteSpec } from './nodeCatalog';
import { CARD_W, chainColor, SIG_COLOR } from './constants';
import { clampSplit, readSplit, saveSplit, SPLIT_DEFAULT, SPLIT_MAX, SPLIT_MIN } from './split';
import { FlowController, FlowCtx, readPos, wirePath, writePos } from './controller';
import { Menu, type MenuItem } from './ContextMenu';
import { LfoCard, AudioCard, BranchOutCard, OutputCard, SourceCard } from './FixedNodes';
import { PipeCard } from './FlowNode';
import { buildModel, type VNode } from './graphModel';
import { guardContextMenu, isEmptyCanvas, isInteractive, isTyping } from './input';
import { boundsOf, keepPlaced, resolvePositions } from './layout';
import { canvasMenu, nodeMenu, paramMenu, type MenuEnv } from './menus';
import { Minimap } from './Minimap';
import { addNodeAt, autoArrange, chainOf, connectImage, newBranchAt, type AddTarget } from './ops';
import { QuickAdd } from './QuickAdd';
import { PREVIEW_MODES, Toolbar } from './Toolbar';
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
  const preview = useStore((s) => s.flowPreviewMode);
  const mode = PREVIEW_MODES[preview === 'graph' ? 0 : preview === 'split' ? 1 : 2];
  const cycle = useCallback(() => {
    const s = useStore.getState();
    s.ui({ flowPreviewMode: s.flowPreviewMode === 'graph' ? 'split' : s.flowPreviewMode === 'split' ? 'backdrop' : 'graph' });
  }, []);
  const [opacity, setOpacity] = useState(0.4);
  const output = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  // Split View 좌우 비율(좌측 프리뷰 폭) — 저장본이 있으면 그 값으로 시작한다
  const [split, setSplit] = useState(readSplit);
  const splitRef = useRef(split);
  splitRef.current = split;
  const divider = useRef<HTMLDivElement>(null);
  const [splitDrag, setSplitDrag] = useState(false);
  const [selected, setSelection] = useState<string[]>([]);
  const setSelected = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
  const marquee = useRef<HTMLDivElement>(null);
  const selecting = useRef(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [quick, setQuick] = useState<QuickState | null>(null);
  const [panning, setPanning] = useState(false);
  const space = useStore(s => s.holdingOriginal);
  const selRef = useRef(selected);
  selRef.current = selected;

  const model = useMemo(() => buildModel(doc), [doc]);
  const [revision, setRevision] = useState(0);
  useLayoutEffect(() => {
    ctl.onResize = () => setRevision((n) => n + 1);
    return () => { ctl.onResize = null; };
  }, [ctl]);
  const pos = useMemo(() => resolvePositions(doc, ctl.sizeOf), [doc, ctl, revision]);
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
  const arrange = autoArrange;

  // 카드 크기가 확정되고 ResizeObserver가 새 행 높이를 적용한 다음 화면에 맞춘다.
  // Fit 은 모드 전환과 첫 진입(자동 배치 좌표 문서)에만 — Auto Arrange(R)·룩 전환은 노드 좌표만 다시
  // 계산하고 사용자가 잡아 둔 줌/패닝 뷰포트는 그대로 둔다. 화면 맞춤은 F 키·툴바 Fit 이 담당한다.
  const previousMode = useRef(mode);
  const initialFit = useRef(true);
  useLayoutEffect(() => {
    const changed = previousMode.current !== mode;
    previousMode.current = mode;
    const entering = !Object.keys(doc.layout).length && initialFit.current;
    initialFit.current = false;
    if (!changed && !entering) return;
    const update = () => {
      // 좁은 분할창에서는 선택한 카드부터 편집 가능한 크기로 보여 준다. F로 전체 보기.
      if (changed && mode === 'Split View') {
        const rects = ctl.rects();
        const focus = rects.find((r) => r.id === selRef.current.at(-1)) ?? rects.find((r) => r.kind === 'pipe');
        if (focus) {
          ctl.vp.fit(focus, 76, 0.72);
          return;
        }
      }
      fit();
    };
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(update); });
    return () => cancelAnimationFrame(raf);
  }, [mode, doc.layout, fit, ctl]);

  useLayoutEffect(() => {
    const el = output.current ?? ctl.element(G.OUTPUT_ID);
    if (!el) return;
    const sync = () => engine.setViewport(el.clientWidth, output.current ? el.clientHeight : 460);
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    sync();
    return () => observer.disconnect();
  }, [ctl, mode]);

  const env: MenuEnv = useMemo(() => ({ fit, reset, arrange, select: setSelected }), [fit, reset, arrange]);

  const openQuick = useCallback(
    (clientX: number, clientY: number, target: AddTarget = { kind: 'free' }, title?: string) => {
      setMenu(null);
      setQuick({ x: clientX, y: clientY, world: ctl.vp.toWorld(clientX, clientY), target, title: title ?? T('노드') });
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
    if (!ctl.vp.restored && Object.keys(useStore.getState().doc.layout).length) fit();
    const insertMain = () => {
      const after = useStore.getState().doc.pipeline.at(-1)?.id ?? G.SOURCE_ID;
      const rect = r.getBoundingClientRect();
      openQuick(rect.left + rect.width / 2 - 150, rect.top + rect.height / 3, { kind: 'wire', chain: G.MAIN, after }, T('노드'));
    };
    window.addEventListener('fract:insert-main', insertMain);
    const add = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key === G.LFO_ID) {
        const card = ctl.rects().find((r) => r.id === key);
        if (card) {
          setSelected(key);
          ctl.vp.fit(card, 90);
        }
        return;
      }
      const spec = paletteSpec(key);
      if (!spec) return;
      const v = ctl.vp.visible();
      setSelected(addNodeAt(spec, { x: v.x + v.w / 2 - CARD_W.pipe / 2, y: v.y + v.h / 4 }, { kind: 'free' }, ctl.sizeOf));
      requestAnimationFrame(fit);
    };
    window.addEventListener('fract:add-node', add);
    const onFit = () => fit();
    window.addEventListener('fract:flow-fit', onFit);
    return () => {
      window.removeEventListener('fract:insert-main', insertMain);
      window.removeEventListener('fract:add-node', add);
      window.removeEventListener('fract:flow-fit', onFit);
      previewHub.setActive(false);
      ctl.dispose();
    };
  }, [ctl, fit, openQuick]);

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
    const blocked = (e: KeyboardEvent) => {
      const s = useStore.getState();
      return e.isComposing || e.defaultPrevented || s.busy || s.exportOpen || isTyping(e.target) ||
        document.querySelector('dialog[open]') || (e.target as Element)?.closest?.('[data-flow-menu]');
    };
    const keys = (e: KeyboardEvent) => {
      if (blocked(e)) return;
      const s = useStore.getState();
      const sel = selRef.current.at(-1);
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
      if (!e.shiftKey && (e.key.toLowerCase() === 'r' || e.key === 'Tab')) {
        e.preventDefault();
        if (!e.repeat) {
          if (e.key === 'Tab') cycle();
          else arrange();
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!sel) return;
        e.preventDefault();
        s.flowDelete(selRef.current);
        setSelected(null);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fit();
      } else if (e.key === '0') {
        e.preventDefault();
        reset();
      } else if (e.key === 'Escape') {
        selecting.current = false;
        if (marquee.current) marquee.current.hidden = true;
        setSelected(null);
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [fit, reset, cycle, arrange]);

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
    setPanning(true);
    setMenu(null);
    track(
      el,
      e,
      (ev) => {
        ctl.vp.pan(ev.clientX - lx, ev.clientY - ly);
        lx = ev.clientX;
        ly = ev.clientY;
      },
      () => {
        setPanning(false);
      },
    );
  };

  const startMarquee = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = marquee.current!;
    const rootRect = e.currentTarget.getBoundingClientRect();
    const cards = ctl.rects();
    const base = e.shiftKey ? selected : [];
    const x = e.clientX;
    const y = e.clientY;
    setSelection(base);
    selecting.current = true;
    track(e.currentTarget, e, (ev) => {
      if (!selecting.current) return;
      if (box.hidden && Math.hypot(ev.clientX - x, ev.clientY - y) < SLOP) return;
      box.hidden = false;
      const left = Math.min(x, ev.clientX);
      const top = Math.min(y, ev.clientY);
      const width = Math.abs(ev.clientX - x);
      const height = Math.abs(ev.clientY - y);
      Object.assign(box.style, {
        left: left - rootRect.left + 'px', top: top - rootRect.top + 'px',
        width: width + 'px', height: height + 'px',
      });
      const a = ctl.vp.toWorld(left, top);
      const b = ctl.vp.toWorld(left + width, top + height);
      const hits = new Set(base);
      for (const r of cards) {
        if (r.x <= b.x && r.x + r.w >= a.x && r.y <= b.y && r.y + r.h >= a.y) hits.add(r.id);
      }
      setSelection((prev) => prev.length === hits.size && prev.every(id => hits.has(id)) ? prev : [...hits]);
    }, (_, cancel) => {
      if (cancel && selecting.current) setSelection(selected);
      selecting.current = false;
      box.hidden = true;
    });
  };

  const startNodeDrag = (e: React.PointerEvent<HTMLDivElement>, ids: string[]) => {
    const cards = ids.flatMap(id => {
      const el = ctl.element(id);
      return el ? [{ id, el, start: readPos(el) }] : [];
    });
    const w0 = ctl.vp.toWorld(e.clientX, e.clientY);
    let moved = false;
    track(e.currentTarget, e, (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < SLOP) return;
      moved = true;
      const w = ctl.vp.toWorld(ev.clientX, ev.clientY);
      const dx = Math.round(w.x - w0.x);
      const dy = Math.round(w.y - w0.y);
      for (const { el, start } of cards) writePos(el, { x: start.x + dx, y: start.y + dy });
      ctl.schedule();
    }, (_, cancel) => {
      if (!moved) return;
      const positions: Record<string, NodePos> = {};
      for (const { id, el, start } of cards) {
        positions[id] = readPos(el);
        writePos(el, start);
      }
      ctl.schedule();
      if (cancel) return;
      // 자동 배치된 이웃은 제자리에 두고 전체 이동을 한 번에 되돌린다.
      useStore.getState().mutate((d) => keepPlaced(d, {
        ...d, layout: { ...d.layout, ...positions },
      }, ctl.sizeOf), { fresh: true });
    });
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
        setHighlight(c && c.dataset.nodeKind !== 'audio' && c.dataset.nodeKind !== 'lfo' && !(type !== 'in' && c.dataset.nodeKind === 'source') ? c : null);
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
          // 빈 곳: 소스면 새 브랜치를 만들고, 그 자리에 넣을 노드를 고른다
          if (node === G.SOURCE_ID) {
            const w = ctl.vp.toWorld(ev.clientX, ev.clientY);
            const b = newBranchAt(w);
            openQuick(ev.clientX, ev.clientY, { kind: 'branch', branch: b }, T('새 브랜치에 넣을 노드'));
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

  const wireTarget = (el: Element): AddTarget | undefined => {
    const wire = el.closest<SVGGElement>('[data-wire-from]');
    if (!wire) return;
    const chain = chainOf(doc, wire.dataset.wireTo!);
    return chain ? { kind: 'wire', chain, after: wire.dataset.wireFrom! } : undefined;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button === 2) return; // 우클릭은 메뉴 전용 (가드가 이미 막는다)
    const t = e.target as Element;
    if (t.closest('[data-flow-menu],[data-flow-ui]')) return;
    if (e.button === 1 || e.button === 3 || e.button === 4) {
      // 휠 클릭·엄지(사이드) 버튼 = 캔버스 팬
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    if (space) {
      e.preventDefault();
      startPan(e);
      return;
    }
    const wire = wireTarget(t);
    if (wire) {
      e.preventDefault();
      openQuick(e.clientX, e.clientY, wire, T('와이어에 삽입'));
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
      // 카드 어디를 잡아도 드래그(헤더·프리뷰·본문·라벨). 컨트롤·포트·스크롤 영역 위에서는 양보한다.
      if (!isInteractive(t) && !t.closest('[data-flow-scroll]')) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        const included = selected.includes(id);
        if (e.shiftKey && included) {
          setSelection(selected.filter(key => key !== id));
          return;
        }
        const ids = included ? selected : e.shiftKey ? [...selected, id] : [id];
        setSelection(ids);
        startNodeDrag(e, ids);
      }
      return;
    }
    // 빈 캔버스
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    startMarquee(e);
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // 헤더·포트를 누르면 root 가 포인터 캡처를 잡아 dblclick 대상도 root 가 된다 — 실제 커서 아래 요소로 판정
    if (!isEmptyCanvas(document.elementFromPoint(e.clientX, e.clientY))) return;
    openQuick(e.clientX, e.clientY);
  };

  // ── Split View 경계선: 좌(프리뷰) · 우(캔버스) 비율 조절 ──
  // 드래그 중에는 React 상태를 거치지 않고 두 패널과 핸들의 스타일만 직접 갱신한다(카드 전체 리렌더 방지).
  const placeSplit = useCallback((v: number) => {
    const pct = `${v * 100}%`;
    if (output.current) output.current.style.width = pct;
    if (root.current) root.current.style.left = pct;
    if (divider.current) divider.current.style.left = pct;
  }, []);

  const commitSplit = useCallback((v: number) => {
    placeSplit(v);
    setSplit(v);
    saveSplit(v);
  }, [placeSplit]);

  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    // 캔버스 팬 · 퀵 추가로 번지지 않게 여기서 끊는다
    e.stopPropagation();
    const el = e.currentTarget;
    const host = el.parentElement;
    if (!host) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* 이미 해제된 포인터 */
    }
    setMenu(null);
    setQuick(null);
    // 클릭·드래그한 핸들이 포커스를 유지해 방향키(2% · Shift 10%) 미세 조절이 이어지게
    el.focus({ preventScroll: true });
    setSplitDrag(true);
    let v = splitRef.current;
    const move = (ev: PointerEvent) => {
      const r = host.getBoundingClientRect();
      if (r.width < 1) return;
      v = clampSplit((ev.clientX - r.left) / r.width);
      placeSplit(v);
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      setSplitDrag(false);
      commitSplit(v);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };

  const keySplit = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      commitSplit(clampSplit(splitRef.current + (e.key === 'ArrowLeft' ? -step : step)));
    } else if (e.key === 'Home') {
      commitSplit(SPLIT_DEFAULT);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const onQuickPick = (spec: G.NewNodeSpec) => {
    if (!quick) return;
    const id = addNodeAt(spec, quick.world, quick.target, ctl.sizeOf);
    if (quick.target.kind === 'wire') requestAnimationFrame(fit);
    if (id) setSelected(id);
  };

  const card = (v: VNode) => {
    const p = pos[v.id] ?? { x: 0, y: 0 };
    const sel = selected.includes(v.id);
    switch (v.kind) {
      case 'source':
        return <SourceCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'lfo':
        return <LfoCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'audio':
        return <AudioCard key={v.id} x={p.x} y={p.y} selected={sel} />;
      case 'output':
        return <OutputCard docked={preview !== 'graph'} key={v.id} x={p.x} y={p.y} selected={sel} />;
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
      {mode !== 'Graph Only' && (
        <div ref={output} data-flow-output={mode}
          className={cx('pointer-events-none absolute inset-y-0 left-0 overflow-hidden bg-black',
            mode === 'Split View' && 'border-r border-line2')}
          style={{ width: mode === 'Split View' ? `${split * 100}%` : '100%',
            opacity: mode === 'Backdrop' ? opacity : 1 }}>
          <CanvasHost className="h-full w-full [&_canvas]:!h-full [&_canvas]:!w-full [&_canvas]:object-contain" />
        </div>
      )}
      <div
        ref={root}
        data-flow-root=""
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(NODE_MIME)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          const spec = paletteSpec(e.dataTransfer.getData(NODE_MIME));
          if (!spec) return;
          e.preventDefault();
          const point = ctl.vp.toWorld(e.clientX, e.clientY);
          const id = addNodeAt(spec, { x: point.x - CARD_W.pipe / 2, y: point.y - 22 }, wireTarget(e.target as Element), ctl.sizeOf);
          setSelected(id);
          // 충돌을 피해 화면 아래로 이동한 경우 새 카드의 헤더를 보여 준다.
          requestAnimationFrame(() => {
            const el = ctl.element(id);
            if (!el) return;
            const v = ctl.vp.visible();
            const pos = readPos(el);
            if (pos.y > v.y + v.h - 100 / ctl.vp.z) {
              ctl.vp.centerOn(pos.x + CARD_W.pipe / 2, pos.y + v.h / 4);
            }
          });
        }}
        className={cx('kx-dots absolute inset-y-0 right-0 touch-none select-none overflow-hidden',
          mode !== 'Split View' && 'left-0', mode !== 'Backdrop' && 'bg-app', space && 'cursor-grab', panning && '!cursor-grabbing')}
        style={mode === 'Split View' ? { left: `${split * 100}%` } : undefined}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <div ref={world} data-flow-world="" className="absolute left-0 top-0 h-0 w-0 origin-top-left">
          <Wires edges={edges} mods={mods} />
          {model.nodes.map(card)}
        </div>
        <div ref={marquee} hidden data-flow-marquee="" className="pointer-events-none absolute border border-accent/70 bg-accent/15" />
        <Minimap />
      </div>
      {/* 좌우 경계선: 얇은 히트 영역. hover·drag 에만 은은하게 밝아지고 커서는 col-resize */}
      {mode === 'Split View' && (
        <div
          ref={divider}
          data-flow-split=""
          role="separator"
          aria-orientation="vertical"
          aria-label={T('프리뷰 · 캔버스 분할선')}
          aria-valuemin={Math.round(SPLIT_MIN * 100)}
          aria-valuemax={Math.round(SPLIT_MAX * 100)}
          aria-valuenow={Math.round(split * 100)}
          title={T('드래그로 좌우 비율 조절 · 더블클릭 50%')}
          tabIndex={0}
          style={{ left: `${split * 100}%` }}
          onPointerDown={startSplitDrag}
          onKeyDown={keySplit}
          onDoubleClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            commitSplit(SPLIT_DEFAULT);
          }}
          className="group absolute inset-y-0 z-10 -ml-[6px] w-3 cursor-col-resize touch-none select-none"
        >
          <i className={cx('pointer-events-none absolute inset-y-0 left-1/2 block w-px -translate-x-1/2 transition-colors duration-150',
            splitDrag ? 'bg-accent/70 shadow-[0_0_12px_1px_rgba(215,255,62,0.4)]' : 'bg-line2 group-hover:bg-accent/50')} />
          <span className={cx('pointer-events-none absolute left-1/2 top-1/2 block h-9 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-150',
            splitDrag ? 'bg-accent' : 'bg-transparent group-hover:bg-white/30')} />
        </div>
      )}
      <Toolbar
        mode={mode} onCycle={cycle} opacity={opacity} onOpacity={setOpacity}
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
      {menu && <Menu key={menu.seq} x={menu.x} y={menu.y} title={menu.title} items={menu.items} onClose={() => setMenu(null)} />}
      {quick && <QuickAdd x={quick.x} y={quick.y} title={quick.title} onPick={onQuickPick} onClose={() => setQuick(null)} />}
    </FlowCtx.Provider>
  );
}
