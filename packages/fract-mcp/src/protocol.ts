// FRACT 브릿지 프로토콜 v1 — 브라우저(src/mcp/protocol.ts)와 같은 구조.
// 저장소를 공유하지 않고 복사본을 두되 PROTOCOL_VERSION 으로 어긋남을 감지한다.
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
export const BRIDGE_SUBPROTOCOL = 'fract-bridge.v1';
export const BRIDGE_PATH = '/bridge';
export const DEFAULT_PORT = 7317;
export const SERVER_VERSION = '0.1.0';

export const CLOSE = {
  token: 4401,
  origin: 4403,
  busy: 4409,
  protocol: 4426,
} as const;

export const hello = z.object({
  type: z.literal('hello'),
  token: z.string().min(8).max(256),
  app: z.string().max(32).optional(),
  protocol: z.number().int().optional(),
  docV: z.number().optional(),
  lang: z.string().max(8).optional(),
  viewport: z.object({ w: z.number(), h: z.number() }).optional(),
});

export const responseSchema = z.union([
  z.object({ id: z.number().int(), ok: z.literal(true), result: z.unknown() }),
  z.object({
    id: z.number().int(),
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

export const eventSchema = z.object({
  type: z.literal('event'),
  event: z.string(),
  data: z.unknown().optional(),
});

export type Hello = z.infer<typeof hello>;
export type RpcResponse = z.infer<typeof responseSchema>;

/** MCP 도구 이름 → 브리지 메서드 */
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

export interface ReadyInfo {
  session: string;
  server: string;
  capabilities: string[];
  app?: string;
}
