// stdio MCP 서버 — stdout 은 MCP 전용이고, 모든 로그는 stderr 로 보낸다.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Bridge } from './bridge/ws.js';
import { SERVER_VERSION } from './protocol.js';
import { registerFractTools } from './tools/index.js';

export function createMcpServer(bridge: Bridge): McpServer {
  const server = new McpServer(
    { name: 'fract', version: SERVER_VERSION },
    {
      instructions:
        'FRACT 스튜디오를 조작하는 도구입니다. 먼저 fract_get_state 로 현재 문서를 읽고, fract_list_looks 로 룩 id 를 확인한 뒤 변경하세요. 모든 도구는 사용자가 열어 둔 로컬 브라우저 탭의 실제 상태를 바꿉니다. 연결이 없으면(BRIDGE_DISCONNECTED) 사용자에게 FRACT Console 탭에서 Connect 를 눌러 달라고 안내하세요.',
    },
  );
  registerFractTools(server, bridge);
  return server;
}
