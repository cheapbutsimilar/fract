// 브라우저 쪽 WebSocket 브릿지 — MCP 에서 [Connect] 를 누를 때만
// 동적 import 된다. 이 파일이 로드되지 않으면 소켓·타이머·폴링이 하나도 없다.
import { useStore } from '../state/store';
import { APP_VERSION } from '../version';
import { BRIDGE_CAPABILITIES, METHODS, reflectState, RpcError } from './methods';
import { registerBridge, useConsole, type BridgeApi, type McpLog } from './consoleStore';
import {
  BRIDGE_SUBPROTOCOL,
  CLOSE_REASON,
  PROTOCOL_VERSION,
  type BridgeEvent,
  type HelloMessage,
  type ReadyMessage,
  type RpcRequest,
  type RpcResponse,
} from './protocol';

const READY_TIMEOUT_MS = 8000;
const MAX_RETRIES = 5;

const isLoopback = (url: string): boolean => {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);
  } catch {
    return false;
  }
};

/**
 * Chrome holds a loopback WebSocket in CONNECTING, with no event, while its Local Network Access
 * prompt is on screen. A page that is itself on loopback is never prompted. Only the split permission
 * name is queried: a browser that does not know it rejects, and keeps the plain deadline.
 */
async function permissionPrompt(endpoint: string): Promise<boolean> {
  if (!isLoopback(endpoint) || isLoopback(location.href) || !navigator.permissions?.query) return false;
  try {
    const status = await navigator.permissions.query({ name: 'loopback-network' as PermissionName });
    return status.state === 'prompt';
  } catch {
    return false;
  }
}

function connectionError(message: string, code?: number): string {
  if (message.includes('ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS')) return CLOSE_REASON[1006];
  if (code === undefined) return message;
  return CLOSE_REASON[code] ?? (message || `Connection closed (code ${code}).`);
}

const brief = (v: unknown, max = 140): string => {
  if (v === undefined) return '';
  if (v && typeof v === 'object' && 'type' in v && v.type === 'image' && 'mimeType' in v) {
    return `Image · ${v.mimeType}`;
  }
  let text: string;
  try {
    text = typeof v === 'string' ? v : JSON.stringify(v);
  } catch {
    text = String(v);
  }
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

class Bridge implements BridgeApi {
  private ws: WebSocket | null = null;
  private token = '';
  private endpoint = '';
  private session: string | null = null;
  private server: string | null = null;
  private ready = false;
  private closedByUser = false;
  private retries = 0;
  private retryTimer = 0;
  private attempt = 0;

  info() {
    return { server: this.server, protocol: this.ready ? PROTOCOL_VERSION : null };
  }

  snapshot(): unknown {
    return reflectState();
  }

  connect({ endpoint, token }: { endpoint: string; token: string }): Promise<void> {
    this.endpoint = normalizeEndpoint(endpoint);
    this.session = null;
    this.token = token;
    this.closedByUser = false;
    this.retries = 0;
    return this.open();
  }

  private async open(): Promise<void> {
    const log = useConsole.getState().log;
    const status = useConsole.getState().setStatus;
    status('connecting', { session: null, server: null });
    const attempt = ++this.attempt;
    const prompted = await permissionPrompt(this.endpoint);
    if (attempt !== this.attempt || this.closedByUser) throw new Error('Disconnected');
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.endpoint, [BRIDGE_SUBPROTOCOL]);
      } catch (e) {
        reject(new Error(connectionError(e instanceof Error ? e.message : String(e))));
        return;
      }
      this.ws = ws;
      let timer = 0;
      let prompting = prompted;
      let hinted = false;
      const arm = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(expire, READY_TIMEOUT_MS);
      };
      const expire = () => {
        if (settled) return;
        if (prompting && ws.readyState === WebSocket.CONNECTING) {
          // Closing the socket would cancel a prompt the user is still answering, so look again instead.
          void permissionPrompt(this.endpoint).then((still) => {
            if (settled || ws !== this.ws) return;
            prompting = still;
            if (still && !hinted) {
              hinted = true;
              log({ kind: 'info', method: 'permission', detail: "Waiting for the browser's Local Network Access prompt. Choose Allow to connect." });
            }
            arm();
          });
          return;
        }
        settled = true;
        this.ws = null;
        ws.close();
        reject(new Error('fract-mcp did not respond within 8 seconds. Check that the bridge is running on the configured port.'));
      };
      arm();

      ws.onopen = () => {
        // The time spent on the prompt does not count against the bridge.
        if (prompted) arm();
        const st = useStore.getState();
        const hello: HelloMessage = {
          type: 'hello',
          token: this.session ?? this.token,
          app: APP_VERSION,
          protocol: PROTOCOL_VERSION,
          docV: 2,
          lang: st.lang,
          viewport: { w: window.innerWidth, h: window.innerHeight },
        };
        ws.send(JSON.stringify(hello));
      };

      ws.onmessage = (ev) => {
        if (ws !== this.ws) return;
        let msg: unknown;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        const m = msg as Record<string, unknown>;
        if (m.type === 'ready') {
          if (settled || typeof m.session !== 'string' || typeof m.server !== 'string' || !Array.isArray(m.capabilities)) return;
          const r = m as unknown as ReadyMessage;
          this.ready = true;
          this.retries = 0;
          this.session = r.session;
          this.server = r.server;
          useConsole.setState({ session: r.session, server: r.server, status: 'connected', error: null });
          log({ kind: 'info', method: 'connected', detail: `fract-mcp ${r.server} · ${r.capabilities.join(', ')}` });
          settled = true;
          window.clearTimeout(timer);
          resolve();
          return;
        }
        if (this.ready && typeof m.id === 'number' && typeof m.method === 'string') {
          void this.dispatch(m as unknown as RpcRequest, ws);
        }
      };

      // Browsers usually hide the network error and follow it with close code 1006.
      ws.onclose = (ev) => {
        window.clearTimeout(timer);
        if (ws !== this.ws) {
          if (!settled) reject(new Error('Disconnected'));
          return;
        }
        this.ready = false;
        this.server = null;
        status('disconnected', { session: null, server: null });
        this.ws = null;
        const reason = connectionError(ev.reason, ev.code);
        if (!settled && !this.session) {
          settled = true;
          useConsole.setState({ status: 'error', error: reason });
          reject(new Error(reason));
          return;
        }
        if (!settled) reject(new Error(reason));
        // 끊겼다 — 세션 토큰으로 조용히 다시 붙어 본다(탭 새로고침·절전 복귀)
        if (ev.code === 4401 || ev.code === 4403 || ev.code === 4409 || ev.code === 4426 || this.retries >= MAX_RETRIES) {
          status('error', { error: reason });
          return;
        }
        const wait = Math.min(15000, 1000 * 2 ** this.retries);
        this.retries++;
        status('connecting', { error: reason });
        useConsole.getState().log({ kind: 'info', method: 'reconnect', detail: `Reconnecting in ${Math.round(wait / 1000)}s (${this.retries}/${MAX_RETRIES})` });
        this.retryTimer = window.setTimeout(() => {
          this.retryTimer = 0;
          void this.open().catch((e: Error) => {
            if (!this.closedByUser && !this.ws && useConsole.getState().status === 'connecting' && !this.retryTimer) {
              status('error', { error: e.message });
            }
          });
        }, wait);
      };
    });
  }

  private async dispatch(req: RpcRequest, ws: WebSocket): Promise<void> {
    const started = performance.now();
    const log = useConsole.getState().log;
    const fn = Object.hasOwn(METHODS, req.method) ? METHODS[req.method] : undefined;
    const params = req.params === undefined ? {} : req.params;
    const reply = (res: RpcResponse) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(res));
    };
    if (!fn) {
      log({ kind: 'error', method: req.method, detail: 'Method not allowed', ok: false });
      reply({ id: req.id, ok: false, error: { code: 'METHOD_NOT_FOUND', message: `Method not allowed: ${req.method}` } });
      return;
    }
    try {
      const result = await fn(params);
      const ms = Math.round(performance.now() - started);
      const entry: Omit<McpLog, 'id' | 't'> = {
        kind: 'call',
        method: req.method,
        detail: `${brief(req.params)} → ${brief(result)}`,
        ms,
        ok: true,
      };
      log(entry);
      reply({ id: req.id, ok: true, result });
    } catch (e) {
      const ms = Math.round(performance.now() - started);
      const code = e instanceof RpcError ? e.code : 'INTERNAL';
      const message = e instanceof Error ? e.message : String(e);
      log({ kind: 'call', method: req.method, detail: `${brief(req.params)} → ${code}: ${message}`, ms, ok: false });
      reply({ id: req.id, ok: false, error: { code, message } });
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    this.attempt++;
    window.clearTimeout(this.retryTimer);
    try {
      this.ws?.close(1000, 'user');
    } catch {
      /* 이미 닫힘 */
    }
    this.ws = null;
    this.token = '';
    this.session = null;
    this.server = null;
    this.ready = false;
    useConsole.setState({ status: 'disconnected', session: null, server: null, error: null });
  }
}

/** 입력이 http(s) 페이지 주소나 #mcp= 붙은 URL 이어도 ws 주소로 맞춰 준다 */
export function normalizeEndpoint(raw: string): string {
  let v = raw.trim();
  const frag = v.indexOf('#mcp=');
  if (frag >= 0) v = decodeURIComponent(v.slice(frag + 5).split('&')[0]);
  else if (v.includes('?mcp=')) v = decodeURIComponent(v.split('?mcp=')[1].split('&')[0]);
  if (!v) return 'ws://127.0.0.1:7317/bridge';
  if (/^wss?:\/\//i.test(v)) return v;
  if (/^https:\/\//i.test(v)) return v.replace(/^https/i, 'wss');
  if (/^http:\/\//i.test(v)) return v.replace(/^http/i, 'ws');
  if (/^[^/]+:\d+/.test(v)) return `ws://${v}`;
  return v;
}

let singleton: Bridge | null = null;

export function createBridge(): BridgeApi {
  if (!singleton) {
    singleton = new Bridge();
    registerBridge(singleton);
  }
  return singleton;
}

/** 브리지가 문서 변화를 알리지 않도록(콘솔이 직접 스냅샷을 읽는다) 이벤트 타입만 노출한다 */
export type { BridgeEvent };
export const capabilities = BRIDGE_CAPABILITIES;
