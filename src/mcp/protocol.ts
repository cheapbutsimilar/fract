// FRACT ↔ fract-mcp 브릿지 프로토콜 (버전 1).
// 서버(packages/fract-mcp)는 이 파일의 구조를 zod 로 검증한다 — 여기 상수를 바꾸면 PROTOCOL_VERSION 도 올린다.
export const PROTOCOL_VERSION = 1;
export const BRIDGE_SUBPROTOCOL = 'fract-bridge.v1';
export const BRIDGE_PATH = '/bridge';
export const DEFAULT_PORT = 7317;

/** 브라우저 → 서버: 연결 직후 1회. 토큰은 URL fragment 로만 받는다 */
export interface HelloMessage {
  type: 'hello';
  token: string;
  app: string;
  protocol: number;
  docV: number;
  lang: string;
  viewport: { w: number; h: number };
}

/** 서버 → 브라우저: 토큰 검증 성공 */
export interface ReadyMessage {
  type: 'ready';
  session: string;
  server: string;
  capabilities: string[];
  /** true 면 hello 의 1회용 토큰을 session 토큰으로 회전했다 */
  rotated?: boolean;
}

/** 서버 → 브라우저: RPC 요청 */
export interface RpcRequest {
  id: number;
  method: string;
  params?: unknown;
}

/** 브라우저 → 서버: RPC 응답 */
export type RpcResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: { code: string; message: string } };

/** 브라우저 → 서버: 비동기 이벤트(10Hz 이하로 스로틀) */
export interface BridgeEvent {
  type: 'event';
  event: 'doc.changed' | 'busy' | 'export.progress' | 'log';
  data?: unknown;
}

export type BridgeMessage = HelloMessage | ReadyMessage | RpcRequest | RpcResponse | BridgeEvent;

/** 닫힘 코드 — 서버가 이유를 알려 준다 */
export const CLOSE_CODES = {
  token: 4401,
  origin: 4403,
  busy: 4409,
  protocol: 4426,
} as const;

export const CLOSE_REASON: Record<number, string> = {
  4401: '페어링 토큰이 맞지 않습니다. fract-mcp 를 다시 실행하고 새 URL 로 연결하세요.',
  4403: '허용되지 않은 출처입니다. fract-mcp 의 --allowed-origin 을 확인하세요.',
  4409: '이미 다른 탭이 연결되어 있습니다. 기존 탭에서 연결을 끊거나 fract-mcp 를 재시작하세요.',
  4426: '프로토콜 버전이 맞지 않습니다. FRACT 와 fract-mcp 를 같은 버전으로 맞추세요.',
};

/** MCP 도구 이름 → 브리지 메서드 (도구 이름이 바뀌어도 브릿지는 그대로) */
export const TOOL_METHODS = {
  fract_get_state: 'state.get',
  fract_list_looks: 'looks.list',
  fract_load_sample: 'source.loadSample',
  fract_apply_look: 'look.apply',
  fract_add_node: 'flow.addNode',
  fract_set_param: 'shader.setParam',
  fract_set_mask: 'mask.set',
  fract_connect_signal: 'signal.connect',
  fract_auto_arrange: 'flow.autoArrange',
} as const;

export type ToolName = keyof typeof TOOL_METHODS;
