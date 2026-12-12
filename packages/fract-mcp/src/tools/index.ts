// MCP 도구 9종(1단계) — 전부 브릿지 메서드로 위임하는 얇은 층.
// 도구 설명에 "이 도구는 사용자의 로컬 FRACT 탭을 바꾼다"를 넣어, 에이전트가 함부로 부르지 않게 한다.
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Bridge } from '../bridge/ws.js';
import { BridgeError } from '../bridge/session.js';
import { TOOL_METHODS } from '../protocol.js';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const ok = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }] });
const fail = (code: string, message: string): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ ok: false, code, message }, null, 2) }],
  isError: true,
});

const SHADER_KINDS = [
  // 코어 8
  'rim', 'shadow', 'threshold', 'dualbit', 'chrome', 'thermal', 'acid', 'crt',
  // 확장 25 (src/fx/index.ts EXT_ORDER)
  'ascii', 'halftone', 'dither', 'pixelsort', 'mosh', 'glass', 'chroma', 'bloom', 'blend',
  'glitch', 'duotone', 'kaleido', 'sketch', 'mosaic', 'lego', 'disco', 'exposure', 'levels',
  'hueSat', 'grade', 'overlay', 'transform', 'blurGrain', 'feedback', 'displace',
] as const;

export function registerFractTools(server: McpServer, bridge: Bridge): void {
  const run = async (method: string, params: unknown, timeoutMs?: number): Promise<ToolResult> => {
    const session = bridge.session;
    if (!session?.alive) {
      return fail(
        'BRIDGE_DISCONNECTED',
        'FRACT 탭이 연결되어 있지 않습니다. 사용자에게 FRACT 의 Console 탭에서 [Connect] 를 눌러 달라고 하세요 (npx fract-mcp 가 출력한 페어링 URL).',
      );
    }
    try {
      const result = await session.call(method, params, timeoutMs);
      return ok(result);
    } catch (e) {
      if (e instanceof BridgeError) return fail(e.code, e.message);
      return fail('BRIDGE_ERROR', e instanceof Error ? e.message : String(e));
    }
  };

  const note = '(사용자의 로컬 FRACT 스튜디오 탭 상태를 실제로 읽고 바꿉니다.)';

  server.registerTool(
    'fract_get_state',
    {
      title: 'Read FRACT state',
      description: `현재 FRACT 문서·소스·UI·런타임 요약을 돌려줍니다. 기본은 compact 이고 verbose:true 면 파라미터까지 포함합니다. ${note}`,
      inputSchema: {
        nodeId: z.string().optional().describe('이 노드만 자세히 보고 싶을 때'),
        verbose: z.boolean().optional().describe('파라미터·색까지 전체 포함'),
      },
    },
    async (args) => run(TOOL_METHODS.fract_get_state, { nodeId: args.nodeId, verbose: args.verbose }),
  );

  server.registerTool(
    'fract_list_looks',
    {
      title: 'List FRACT looks',
      description: `내장 룩 카탈로그(id·name·cat·tags·노드 구성)를 돌려줍니다. query·cat 으로 걸러 볼 수 있습니다. ${note}`,
      inputSchema: {
        query: z.string().optional(),
        cat: z
          .enum(['signature', 'stretch', 'track', 'color', 'print', 'glitch', 'optic', 'combo'])
          .optional(),
      },
    },
    async (args) => run(TOOL_METHODS.fract_list_looks, { query: args.query, cat: args.cat }),
  );

  server.registerTool(
    'fract_load_sample',
    {
      title: 'Load a sample image or video',
      description: `내장 샘플(이미지 34 · 영상 4)을 소스로 올립니다. file(예: "01-pink-field.jpg") 또는 index(0~37). lookId 를 주면 이어서 룩을 적용합니다. ${note}`,
      inputSchema: {
        file: z.string().optional(),
        index: z.number().int().min(0).max(200).optional(),
        lookId: z.string().optional(),
      },
    },
    async (args) => run(TOOL_METHODS.fract_load_sample, args, 30_000),
  );

  server.registerTool(
    'fract_apply_look',
    {
      title: 'Apply a look',
      description: `룩 id 로 문서 전체(노드·파라미터)를 교체합니다. 적용 가능한 id 는 fract_list_looks 로 확인하세요. ${note}`,
      inputSchema: { lookId: z.string() },
    },
    async (args) => run(TOOL_METHODS.fract_apply_look, args),
  );

  server.registerTool(
    'fract_add_node',
    {
      title: 'Add a node',
      description: `Flow 그래프에 노드를 추가합니다. type: stretch | typo | hud | shader, shader 면 kind(33종)를 지정합니다. after 로 특정 노드 뒤에 끼울 수 있습니다. ${note}`,
      inputSchema: {
        type: z.enum(['stretch', 'typo', 'hud', 'shader']),
        kind: z.enum(SHADER_KINDS).optional(),
        chain: z.string().optional().describe('기본 "main" 또는 브랜치 id'),
        after: z.string().optional().describe('이 노드 id 뒤에 삽입 (기본: 체인 끝)'),
        pos: z.object({ x: z.number(), y: z.number() }).optional(),
        enabled: z.boolean().optional(),
      },
    },
    async (args) => run(TOOL_METHODS.fract_add_node, args),
  );

  server.registerTool(
    'fract_set_param',
    {
      title: 'Set a parameter',
      description: `한 노드의 파라미터 하나를 바꿉니다(nodeId, key, value). mix·kind·enabled·색(#rrggbb)·숫자 파라미터를 모두 처리하고 숫자는 스튜디오의 허용 범위로 클램프합니다. ${note}`,
      inputSchema: {
        nodeId: z.string(),
        key: z.string(),
        value: z.union([z.number(), z.string(), z.boolean()]),
      },
    },
    async (args) => run(TOOL_METHODS.fract_set_param, args),
  );

  server.registerTool(
    'fract_set_mask',
    {
      title: 'Set an effect mask',
      description: `셰이더 노드의 Effect Mask 를 설정합니다. mode: off | luma | color | track | shape | subject, params 로 fxMin·fxX·fxShape 같은 마스크 파라미터, brush 로 정규화 좌표 패스([[x,y,x,y,…]])를 넣습니다. subject 는 정지 이미지 전용. ${note}`,
      inputSchema: {
        nodeId: z.string(),
        mode: z.enum(['off', 'luma', 'color', 'track', 'shape', 'subject']),
        params: z.record(z.string(), z.number()).optional(),
        invert: z.boolean().optional(),
        feather: z.number().min(0).max(1).optional(),
        brush: z.array(z.array(z.number()).min(2)).optional(),
      },
    },
    async (args) => run(TOOL_METHODS.fract_set_mask, args),
  );

  server.registerTool(
    'fract_connect_signal',
    {
      title: 'Wire a signal to a parameter',
      description: `LFO·오디오·트래킹 신호를 노드 파라미터에 연결합니다(source, nodeId, key, amount −1..1). 허용 key 는 그 노드의 mix·파라미터·마스크 파라미터입니다. ${note}`,
      inputSchema: {
        source: z.enum(['lfo', 'bass', 'treble', 'level', 'motion', 'trackX', 'trackY']),
        nodeId: z.string(),
        key: z.string(),
        amount: z.number().min(-1).max(1).default(0.5),
      },
    },
    async (args) => run(TOOL_METHODS.fract_connect_signal, args),
  );

  server.registerTool(
    'fract_auto_arrange',
    {
      title: 'Auto arrange the Flow graph',
      description: `Flow 노드 좌표를 비워 자동 배치로 되돌립니다(R 과 동일). 캔버스 줌·패닝은 건드리지 않습니다. ${note}`,
      inputSchema: {},
    },
    async () => run(TOOL_METHODS.fract_auto_arrange, {}),
  );
}
