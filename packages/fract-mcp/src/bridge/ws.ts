import { capabilities } from '../schemas.js';
// 로컬 WebSocket 브릿지 서버 — 127.0.0.1 에만 열고, Origin·1회용 토큰·동시 1세션으로 보호한다.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  BRIDGE_PATH,
  BRIDGE_SUBPROTOCOL,
  CLOSE,
  DEFAULT_PORT,
  PROTOCOL_VERSION,
  SERVER_VERSION,
  hello,
} from '../protocol.js';
import { BridgeSession } from './session.js';

export interface BridgeOptions {
  port?: number;
  host?: string;
  /** 추가로 허용할 Origin (기본: 라이브 FRACT + localhost/127.0.0.1 아무 포트) */
  allowedOrigins?: string[];
}

const DEFAULT_ALLOWED = ['https://cheapbutsimilar.github.io', 'http://localhost', 'http://127.0.0.1'];

const sha256 = (s: string): Buffer => createHash('sha256').update(s).digest();

const sameHash = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);

function originAllowed(origin: string | undefined, extra: string[]): boolean {
  if (!origin) return true; // 브라우저 외 클라이언트(테스트·CLI)는 Origin 을 안 보낸다
  if (extra.includes(origin)) return true;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]') return true;
  return DEFAULT_ALLOWED.includes(u.origin);
}

export class Bridge {
  readonly http: Server;
  readonly wss: WebSocketServer;
  session: BridgeSession | null = null;
  /** 1회용 페어링 토큰의 해시 — 원문은 기동 시 한 번만 출력한다 */
  private tokenHash: Buffer;
  /** hello 성공 뒤 재접속(새로고침·절전 복귀)에 쓰는 세션 토큰 */
  private sessionHash: Buffer | null = null;
  port = 0;
  private waiters: ((s: BridgeSession) => void)[] = [];
  private extraOrigins: string[];

  constructor(token: string, opts: BridgeOptions = {}) {
    this.tokenHash = sha256(token);
    this.extraOrigins = opts.allowedOrigins ?? [];
    this.http = createServer((req, res) => {
      // 헬스 체크만 — 미디어 전송(HTTP)은 2단계에서 붙인다
      if (req.url === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            server: SERVER_VERSION,
            protocol: PROTOCOL_VERSION,
            connected: !!this.session?.alive,
            bridge: this.url,
          }),
        );
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('fract-mcp bridge — connect with ws://127.0.0.1:' + String(this.port) + BRIDGE_PATH + '\n');
    });
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: 8 * 1024 * 1024,
      handleProtocols: (protocols) => (protocols.has(BRIDGE_SUBPROTOCOL) ? BRIDGE_SUBPROTOCOL : false),
    });

    this.http.on('upgrade', (req: IncomingMessage, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== BRIDGE_PATH) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!originAllowed(req.headers.origin, this.extraOrigins)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
    });

    this.wss.on('connection', (ws) => this.onConnection(ws));
  }

  get url(): string {
    return `ws://127.0.0.1:${this.port}${BRIDGE_PATH}`;
  }

  /** 앱 주소(fragment 페어링 URL) — 사용자가 열면 MCP 에 자동으로 채워진다 */
  pairingUrl(appBase = 'https://cheapbutsimilar.github.io/fract/', token: string): string {
    const frag = new URLSearchParams({ mcp: this.url, t: token });
    return `${appBase}#${frag.toString()}`;
  }

  async listen(opts: BridgeOptions = {}): Promise<void> {
    const host = opts.host ?? '127.0.0.1';
    const port = opts.port ?? DEFAULT_PORT;
    const listen = (port: number) => new Promise<void>((resolve, reject) => {
      const ready = () => {
        this.http.off('error', failed);
        resolve();
      };
      const failed = (error: Error) => {
        this.http.off('listening', ready);
        reject(error);
      };
      this.http.once('error', failed);
      this.http.listen(port, host, ready);
    });
    try {
      await listen(port);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || port === 0) throw e;
      await listen(0);
    }
    const addr = this.http.address();
    this.port = typeof addr === 'object' && addr ? addr.port : port;
  }

  private onConnection(ws: WebSocket): void {
    ws.on('error', () => ws.terminate());
    let authed = false;
    const fail = (code: number, reason: string) => {
      try {
        ws.close(code, reason);
      } catch {
        /* already closed */
      }
    };

    // hello 는 연결 직후 5초 안에 와야 한다
    const grace = setTimeout(() => {
      if (!authed) fail(CLOSE.token, 'hello timeout');
    }, 5000);

    ws.once('close', () => clearTimeout(grace));
    ws.once('message', (raw) => {
      clearTimeout(grace);
      let payload: unknown;
      try {
        payload = JSON.parse(String(raw));
      } catch {
        fail(CLOSE.token, 'bad hello');
        return;
      }
      const parsed = hello.safeParse(payload);
      if (!parsed.success) {
        fail(CLOSE.token, 'bad hello');
        return;
      }
      const h = parsed.data;
      if (h.protocol !== undefined && h.protocol !== PROTOCOL_VERSION) {
        fail(CLOSE.protocol, `protocol ${h.protocol} != ${PROTOCOL_VERSION}`);
        return;
      }
      const offered = sha256(h.token);
      const isPairing = sameHash(offered, this.tokenHash);
      const isSession = !!this.sessionHash && sameHash(offered, this.sessionHash);
      if (!isPairing && !isSession) {
        fail(CLOSE.token, 'bad token');
        return;
      }
      // 동시에 한 탭만 — 살아 있는 세션이 있으면 새 연결을 거절한다(재접속 토큰은 예외)
      if (this.session?.alive && !isSession) {
        fail(CLOSE.busy, 'another tab is connected');
        return;
      }
      authed = true;

      // 기존 소켓(재접속)은 정리
      if (this.session && this.session.ws !== ws) this.session.close(1000, 'replaced');

      const sessionToken = randomBytes(24).toString('base64url');
      this.sessionHash = sha256(sessionToken);
      const session = new BridgeSession(ws, h.app);
      this.session = session;
      session.send({
        type: 'ready',
        session: sessionToken,
        server: SERVER_VERSION,
        capabilities,
        rotated: isPairing,
      });
      for (const w of this.waiters.splice(0)) w(session);

      ws.on('message', (data) => {
        const r = session.handle(String(data));
        if (r.kind === 'ready') session.ready = r.info;
      });
      ws.on('close', () => {
        session.fail('The FRACT tab disconnected.');
        if (this.session === session) this.session = null;
      });
    });
  }

  /** 다음 세션이 붙을 때까지 기다린다(테스트·도구 대기용) */
  waitForSession(timeoutMs = 30_000): Promise<BridgeSession> {
    if (this.session?.alive) return Promise.resolve(this.session);
    return new Promise((resolve, reject) => {
      const ready = (s: BridgeSession) => {
        clearTimeout(timer);
        resolve(s);
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== ready);
        reject(new Error('Timed out waiting for a FRACT tab to connect.'));
      }, timeoutMs);
      this.waiters.push(ready);
    });
  }

  async close(): Promise<void> {
    this.session?.close(1001, 'server shutdown');
    for (const c of this.wss.clients) c.terminate();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
    await new Promise<void>((resolve) => this.http.close(() => resolve()));
  }
}
