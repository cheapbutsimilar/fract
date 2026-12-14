#!/usr/bin/env node
// fract-mcp — FRACT 를 AI 에이전트의 손으로.
//
//   npx fract-mcp                 stdio MCP + 로컬 브릿지(ws://127.0.0.1:7317/bridge) 기동
//   npx fract-mcp --port 7400     포트 지정 (막혀 있으면 임의 포트로 자동)
//   npx fract-mcp --token <값>    페어링 토큰 고정(테스트·자동화용)
//
// stdout 은 MCP 프로토콜 전용이므로 안내·로그는 전부 stderr 로 나간다.
import { randomBytes } from 'node:crypto';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { Bridge } from './bridge/ws.js';
import { createMcpServer } from './server.js';
import { DEFAULT_PORT, PROTOCOL_VERSION, SERVER_VERSION } from './protocol.js';

interface Args {
  port: number;
  host: string;
  token: string;
  allowedOrigins: string[];
  app: string;
  quiet: boolean;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    port: DEFAULT_PORT,
    host: '127.0.0.1',
    token: randomBytes(32).toString('base64url'),
    allowedOrigins: [],
    app: 'https://cheapbutsimilar.github.io/fract/',
    quiet: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? '';
    if (a === '--port' || a === '-p') out.port = Number(next()) || DEFAULT_PORT;
    else if (a === '--host') out.host = next();
    else if (a === '--token') out.token = next();
    else if (a === '--allowed-origin') out.allowedOrigins.push(next());
    else if (a === '--app') out.app = next();
    else if (a === '--quiet' || a === '-q') out.quiet = true;
    else if (a === '--help' || a === '-h') {
      process.stderr.write(
        `fract-mcp ${SERVER_VERSION} — FRACT MCP bridge\n\n` +
          `사용법: npx fract-mcp [옵션]\n` +
          `  --port <n>              브릿지 포트 (기본 ${DEFAULT_PORT}, 막히면 임의 포트)\n` +
          `  --host <addr>           바인딩 주소 (기본 127.0.0.1)\n` +
          `  --token <str>           페어링 토큰 고정 (기본: 매 실행 32바이트 랜덤)\n` +
          `  --allowed-origin <url>  추가 허용 Origin (여러 번 사용 가능)\n` +
          `  --app <url>             앱 주소 (기본 라이브 FRACT)\n` +
          `  --quiet                 안내 출력 최소화\n\n` +
          `Claude Code: claude mcp add fract -- npx -y fract-mcp\n`,
      );
      process.exit(0);
    }
  }
  return out;
}

const log = (s: string): void => {
  process.stderr.write(`${s}\n`);
};

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const bridge = new Bridge(args.token, { allowedOrigins: args.allowedOrigins });
  await bridge.listen({ port: args.port, host: args.host });
  const pairing = bridge.pairingUrl(args.app, args.token);

  if (!args.quiet) {
    log(`fract-mcp ${SERVER_VERSION} · protocol v${PROTOCOL_VERSION}`);
    log(`bridge  ${bridge.url}`);
    log(`token   ${args.token.slice(0, 6)}… (fragment only — never logged in full)`);
    log('');
    log('1) FRACT 를 열고 MCP 탭에서 이 주소로 연결하세요:');
    log(`   ${pairing}`);
    log('');
    log('2) MCP 클라이언트에 등록:');
    log('   claude mcp add fract -- npx -y fract-mcp');
    log('');
    log('MCP     stdio ready — 이 프로세스를 종료하면 브릿지도 닫힙니다.');
  }

  const server = createMcpServer(bridge);
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async (signal: string) => {
    if (!args.quiet) log(`\n${signal} — fract-mcp 를 종료합니다.`);
    await server.close().catch(() => undefined);
    await bridge.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((e: unknown) => {
  log(`Failed to start fract-mcp: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
