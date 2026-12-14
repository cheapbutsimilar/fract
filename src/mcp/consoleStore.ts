// MCP 모드의 연결 상태·호출 로그 저장소.
// 이 파일은 항상 번들에 있지만 매우 작다 — 실제 WebSocket 클라이언트와 스토어 조작 코드(src/mcp/bridge.ts,
// src/mcp/methods.ts)는 사용자가 [Connect] 를 누를 때만 동적 import 되므로, MCP 를 안 쓰면 소켓·타이머가 0 이다.
import { create } from 'zustand';

export type McpStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface McpLog {
  id: number;
  /** epoch ms */
  t: number;
  kind: 'call' | 'info' | 'error';
  /** 메서드 이름(예: look.apply) 또는 안내 제목 */
  method: string;
  /** 인자 → 응답 요약 */
  detail: string;
  ms?: number;
  ok?: boolean;
}

export interface BridgeApi {
  connect: (opts: { endpoint: string; token: string }) => Promise<void>;
  disconnect: () => void;
  /** 브라우저 쪽 상태 스냅샷(MCP fract_get_state 와 같은 compact 구조) */
  snapshot: () => unknown;
  /** 연결된 서버가 마지막으로 보낸 hello 응답 정보 */
  info: () => { server: string | null; protocol: number | null };
}

interface ConsoleState {
  status: McpStatus;
  /** 기본 페어링 주소 — fract-mcp 가 127.0.0.1:7317 에 띄운다 */
  endpoint: string;
  token: string;
  /** URL fragment(#mcp=…&t=…)로 전달받아 아직 연결하지 않은 상태 */
  paired: boolean;
  session: string | null;
  server: string | null;
  error: string | null;
  logs: McpLog[];
  /** MCP 호출이 한 번이라도 있었는지 */
  calls: number;
  connect: () => Promise<void>;
  disconnect: () => void;
  setEndpoint: (v: string) => void;
  setToken: (v: string) => void;
  log: (e: Omit<McpLog, 'id' | 't'>) => void;
  setStatus: (s: McpStatus, extra?: { session?: string | null; server?: string | null; error?: string | null }) => void;
  clearLogs: () => void;
}

const MAX_LOGS = 200;
let seq = 0;
let bridge: BridgeApi | null = null;

export const DEFAULT_ENDPOINT = 'ws://127.0.0.1:7317/bridge';

export const useConsole = create<ConsoleState>()((set, get) => ({
  status: 'disconnected',
  endpoint: DEFAULT_ENDPOINT,
  token: '',
  paired: false,
  session: null,
  server: null,
  error: null,
  logs: [],
  calls: 0,
  connect: async () => {
    const { endpoint, token, status } = get();
    if (status === 'connecting' || status === 'connected') return;
    if (!token.trim()) {
      set({ status: 'error', error: 'No pairing token provided. Copy the URL from your client logs.' });
      return;
    }
    set({ status: 'connecting', error: null });
    try {
      if (!bridge) bridge = await import('./bridge').then((m) => m.createBridge());
      const api = bridge as BridgeApi;
      await api.connect({ endpoint: endpoint.trim() || DEFAULT_ENDPOINT, token: token.trim() });
      set({ status: 'connected', paired: false, error: null });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },
  disconnect: () => {
    if (bridge) bridge.disconnect();
    set({ status: 'disconnected', session: null, server: null, error: null });
  },
  setEndpoint: (v) => {
    const fragment = v.split('#')[1];
    const q = new URLSearchParams(fragment);
    const endpoint = q.get('mcp');
    if (endpoint && q.has('t')) set({ endpoint, token: q.get('t') ?? '', paired: true });
    else set({ endpoint: v, paired: false });
  },
  setToken: (v) => set({ token: v, paired: false }),
  log: (e) =>
    set((s) => ({
      logs: [{ ...e, id: ++seq, t: Date.now() }, ...s.logs].slice(0, MAX_LOGS),
      calls: e.kind === 'call' ? s.calls + 1 : s.calls,
    })),
  setStatus: (st, extra) => set({ status: st, ...(extra ?? {}) }),
  clearLogs: () => set({ logs: [], calls: 0 }),
}));

/** 연결된 브리지의 상태 스냅샷 — 연결 전이면 null */
export function consoleSnapshot(): unknown {
  return bridge?.snapshot() ?? null;
}

/**
 * URL fragment 로 전달된 페어링 정보를 읽고 주소창에서 즉시 지운다.
 * fragment 는 서버 로그·Referer 에 실리지 않고, 지우면 스크린샷·방문 기록에도 남지 않는다.
 * 토큰은 sessionStorage 에도 저장하지 않는다(탭을 닫으면 사라진다).
 */
export function readPairingFromLocation(): boolean {
  if (typeof location === 'undefined') return false;
  const raw = location.hash.replace(/^#/, '');
  if (!raw) return false;
  const q = new URLSearchParams(raw);
  const url = q.get('mcp');
  if (!url) return false;
  const token = q.get('t') ?? '';
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    /* file:// 등 — 주소만 못 지운다 */
  }
  useConsole.setState({ endpoint: url, token, paired: true });
  return true;
}

export interface BridgeHandlers {
  log: (e: Omit<McpLog, 'id' | 't'>) => void;
  status: (s: McpStatus, extra?: { session?: string | null; server?: string | null; error?: string | null }) => void;
}

/** bridge.ts 가 자기 자신을 등록한다(연결 성공 시 콘솔 UI 가 상태를 볼 수 있게) */
export function registerBridge(b: BridgeApi): void {
  bridge = b;
}
