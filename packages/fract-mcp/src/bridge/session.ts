// 한 브라우저 탭과의 RPC 세션 — 서버가 요청을 보내고 브라우저가 응답한다.
import type { WebSocket } from 'ws';
import { responseSchema, type ReadyInfo, type RpcResponse } from '../protocol.js';

export class BridgeError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  method: string;
  started: number;
}

const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

export class BridgeSession {
  private seq = 1;
  private pending = new Map<number, Pending>();
  ready: ReadyInfo | null = null;
  /** 마지막으로 받은 이벤트(콘솔 로그·상태 갱신용) — 지금은 참고용으로만 보관한다 */
  lastEvent: { event: string; data: unknown; at: number } | null = null;

  constructor(
    public ws: WebSocket,
    public app: string | undefined,
  ) {}

  get alive(): boolean {
    return this.ws.readyState === this.ws.OPEN;
  }

  send(msg: unknown): void {
    if (!this.alive) return;
    this.ws.send(JSON.stringify(msg));
  }

  /** 브라우저에 RPC 요청을 보내고 응답을 기다린다 */
  call(method: string, params: unknown = {}, timeoutMs = 12_000): Promise<unknown> {
    if (!this.alive) return Promise.reject(new BridgeError('BRIDGE_DISCONNECTED', 'No FRACT tab is connected.'));
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError('BRIDGE_TIMEOUT', `FRACT did not respond to ${method} within ${timeoutMs} ms.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method, started: Date.now() });
      this.send({ id, method, params });
    });
  }

  /** 브라우저 → 서버 메시지 처리. ready 이면 ReadyInfo 를 돌려준다 */
  handle(raw: string): { kind: 'ready'; info: ReadyInfo } | { kind: 'response' } | { kind: 'event' } | { kind: 'unknown' } {
    if (raw.length > MAX_MESSAGE_BYTES) return { kind: 'unknown' };
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return { kind: 'unknown' };
    }
    if (!msg || typeof msg !== 'object') return { kind: 'unknown' };
    const m = msg as Record<string, unknown>;

    if (m.type === 'ready') {
      const info: ReadyInfo = {
        session: String(m.session ?? ''),
        server: String(m.server ?? 'unknown'),
        capabilities: Array.isArray(m.capabilities) ? m.capabilities.map(String) : [],
        app: typeof m.app === 'string' ? m.app : this.app,
      };
      this.ready = info;
      return { kind: 'ready', info };
    }

    if (m.type === 'event') {
      this.lastEvent = { event: String(m.event), data: m.data, at: Date.now() };
      return { kind: 'event' };
    }

    const parsed = responseSchema.safeParse(m);
    if (!parsed.success) return { kind: 'unknown' };
    const res = parsed.data as RpcResponse;
    const p = this.pending.get(res.id);
    if (!p) return { kind: 'response' };
    this.pending.delete(res.id);
    clearTimeout(p.timer);
    if (res.ok) p.resolve(res.result);
    else p.reject(new BridgeError(res.error.code, res.error.message));
    return { kind: 'response' };
  }

  /** 대기 중인 요청을 모두 실패로 끝낸다(연결 끊김) */
  fail(reason: string, code = 'BRIDGE_DISCONNECTED'): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new BridgeError(code, reason));
    }
    this.pending.clear();
  }

  close(code = 1000, reason = 'bye'): void {
    this.fail('The FRACT tab disconnected.');
    try {
      this.ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }
}
