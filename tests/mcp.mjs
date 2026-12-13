// MCP 브릿지 통합 테스트 — 진짜 FRACT 탭(Playwright) ↔ 로컬 fract-mcp 브릿지 ↔ MCP 도구 왕복.
// 사전: packages/fract-mcp 를 빌드해 두어야 한다 (cd packages/fract-mcp && npm run build).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { Client } from '../packages/fract-mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { InMemoryTransport } from '../packages/fract-mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js';
import { Bridge } from '../packages/fract-mcp/dist/bridge/ws.js';
import { createMcpServer } from '../packages/fract-mcp/dist/server.js';

const TOKEN = 'integration-token-abcdefghij';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
});
await server.listen();
const appUrl = server.resolvedUrls.local[0];

const bridge = new Bridge(TOKEN);
await bridge.listen({ port: 0 });
const mcp = createMcpServer(bridge);
const [ta, tb] = InMemoryTransport.createLinkedPair();
const client = new Client({ name: 'fract-bridge-it', version: '0.0.1' });
await Promise.all([mcp.connect(ta), client.connect(tb)]);

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('fract.entered', '1');
    localStorage.setItem('fract.v2.doc', JSON.stringify({ v: 2, doc: { pipeline: [] } }));
  });

  // ① 페어링 URL 로 진입 — 토큰은 주소창에서 지워지고 MCP 탭이 열린다
  const pairing = `${appUrl}#${new URLSearchParams({ mcp: bridge.url, t: TOKEN })}`;
  await page.goto(pairing);
  await page.waitForFunction(() => window.__fract?.store.getState().source?.kind === 'video');
  await page.locator('[data-console-root]').waitFor();
  assert.ok(!page.url().includes('t='), '주소창에서 토큰이 지워져야 한다');
  assert.equal(await page.getByRole('tab', { name: 'MCP', exact: true }).getAttribute('aria-selected'), 'true');

  // ② 사용자가 [Connect] 를 눌러야 소켓이 열린다
  const connectBtn = page.getByRole('button', { name: 'Connect', exact: true });
  await connectBtn.click();
  await page.getByText('Connected', { exact: false }).first().waitFor();
  await bridge.waitForSession(5000);

  const call = async (name, args = {}) => {
    const res = await client.callTool({ name, arguments: args });
    assert.ok(!res.isError, `${name} 실패: ${res.content[0].text}`);
    return JSON.parse(res.content[0].text);
  };

  // ③ 읽기
  const state = await call('fract_get_state');
  assert.equal(state.ok, true);
  assert.ok(state.chains[0].nodes.length > 0);

  const looks = await call('fract_list_looks', { cat: 'signature' });
  assert.ok(looks.total > 0);

  // ④ 룩 적용 → 노드 추가 → 파라미터
  await call('fract_apply_look', { lookId: 'duo-pop' });
  assert.equal(await page.evaluate(() => window.__fract.store.getState().lookId), 'duo-pop');

  const added = await call('fract_add_node', { type: 'shader', kind: 'bloom' });
  assert.ok(added.nodeId.startsWith('sh_'));
  assert.ok(
    await page.evaluate((id) => window.__fract.store.getState().doc.pipeline.some((n) => n.id === id && n.shader?.kind === 'bloom'), added.nodeId),
  );

  const set = await call('fract_set_param', { nodeId: added.nodeId, key: 'mix', value: 0.42 });
  assert.equal(set.value, 0.42);

  // 범위를 벗어난 값은 클램프된다
  const clamped = await call('fract_set_param', { nodeId: added.nodeId, key: 'mix', value: 9 });
  assert.equal(clamped.value, 1);

  // ⑤ 마스크 — Shape 마스크 + 브러시 패스
  const mask = await call('fract_set_mask', {
    nodeId: added.nodeId,
    mode: 'shape',
    params: { fxShape: 2, fxX: 0.4, fxY: 0.6, fxW: 0.3, fxH: 0.25 },
    feather: 0.2,
    brush: [[0.2, 0.3, 0.5, 0.6]],
  });
  assert.equal(mask.brushStrokes, 1);
  assert.ok(mask.controls.includes('fxBrush'));
  const rejected = await client.callTool({
    name: 'fract_set_mask', arguments: { nodeId: added.nodeId, mode: 'luma', brush: [[0, 0]] },
  });
  assert.equal(rejected.isError, true);
  const invalid = await client.callTool({
    name: 'fract_set_param', arguments: { nodeId: added.nodeId, key: 'mix', value: 'invalid' },
  });
  assert.equal(invalid.isError, true);
  const shader = await page.evaluate((id) => window.__fract.store.getState().doc.pipeline.find((n) => n.id === id)?.shader, added.nodeId);
  assert.equal(shader.p.fxMask, 4);
  assert.equal(shader.p.fxShape, 2);
  assert.equal(shader.mix, 1);
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate((id) => window.__fract.store.getState().doc.pipeline.find((n) => n.id === id)?.shader.brush?.length ?? 0, added.nodeId), 0);
  await page.keyboard.press('Control+Shift+z');
  const branch = await page.evaluate(() => window.__fract.store.getState().flowAddBranch());
  const child = await call('fract_add_node', { chain: branch, type: 'shader', kind: 'bloom' });
  assert.equal(child.chain, branch);
  assert.equal((await call('fract_set_param', { nodeId: 'stretch', key: 'enabled', value: false })).value, false);
  // 연결이 끊기면 새 세션으로 재접속한다.
  const previous = bridge.session;
  const closed = new Promise((resolve) => previous.ws.once('close', resolve));
  previous.ws.terminate();
  await closed;
  const next = await bridge.waitForSession(10000);
  assert.notEqual(next, previous);
  await call('fract_get_state');

  // ⑥ 신호 연결 · 자동 정렬
  const sig = await call('fract_connect_signal', { source: 'lfo', nodeId: added.nodeId, key: 'mix', amount: 0.3 });
  assert.ok(sig.modId);
  const arranged = await call('fract_auto_arrange');
  assert.equal(arranged.ok, true);

  // ⑦ 콘솔 로그에 호출이 쌓이고, 상태 인스펙터에 문서가 보인다
  const logRows = await page.locator('[data-console-root] >> text=/fract|state.get|shader.setParam|mask.set/i').count();
  assert.ok(logRows > 0, 'MCP 로그가 비어 있다');
  const snap = await page.locator('[data-console-state]').innerText();
  assert.match(snap, /docVersion/);

  // ⑧ 연결 끊기 → 도구는 BRIDGE_DISCONNECTED 로 안내
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('button', { name: 'Connect', exact: true }).waitFor();
  const offline = await client.callTool({ name: 'fract_get_state', arguments: {} });
  assert.equal(offline.isError, true);
  assert.match(offline.content[0].text, /BRIDGE_DISCONNECTED/);
  await page.getByLabel('Pairing token').fill('');
  await page.getByLabel('Bridge endpoint').fill(pairing);
  assert.equal(await page.getByLabel('Bridge endpoint').inputValue(), bridge.url);
  assert.equal(await page.getByLabel('Pairing token').inputValue(), TOKEN);

  assert.deepEqual(errors, []);
  console.log('MCP 브릿지 통합 테스트 통과');
} finally {
  await client.close().catch(() => undefined);
  await bridge.close().catch(() => undefined);
  await browser?.close();
  await server.close();
}
