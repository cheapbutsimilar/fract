// fract-mcp e2e — 가짜 탭과 실제 WS 브리지를 사용한다.
// 실행: node --test test/
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import WebSocket from 'ws';
import { TOOL_METHODS } from '../dist/protocol.js';
import { inputs } from '../dist/schemas.js';
import { Bridge } from '../dist/bridge/ws.js';
import { createMcpServer } from '../dist/server.js';

const TOKEN = 'test-token-1234567890';
let bridge;
let client;

/** 가짜 FRACT 탭 — 서버가 보낸 RPC 에 정해진 결과로 답한다 */
function fakeTab({ token = TOKEN, origin, onCall } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(bridge.url, ['fract-bridge.v1'], origin ? { headers: { origin } } : undefined);
    const calls = [];
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'hello', token, app: '2.6.0', protocol: 1, lang: 'ko' }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'ready') {
        resolve({ ws, ready: msg, calls, send: (m) => ws.send(JSON.stringify(m)) });
        return;
      }
      if (typeof msg.id === 'number') {
        calls.push({ method: msg.method, params: msg.params });
        const result = onCall?.(msg.method, msg.params) ?? { ok: true, method: msg.method, echoed: msg.params };
        ws.send(JSON.stringify({ id: msg.id, ok: true, result }));
      }
    });
    ws.on('error', reject);
    ws.on('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });
}

before(async () => {
  bridge = new Bridge(TOKEN);
  await bridge.listen({ port: 0 });
  const server = createMcpServer(bridge);
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'fract-mcp-test', version: '0.0.1' });
  await Promise.all([server.connect(a), client.connect(b)]);
});

after(async () => {
  await client?.close().catch(() => undefined);
  await bridge?.close().catch(() => undefined);
});

test('사용 중인 포트는 임의 포트로 재시도하고 연결 대기는 시간 초과 후 정리된다', async () => {
  const fallback = new Bridge(TOKEN);
  try {
    await fallback.listen({ port: bridge.port });
    assert.ok(fallback.port && fallback.port !== bridge.port);
    assert.equal(fallback.http.listenerCount('error'), 0);
    await assert.rejects(fallback.waitForSession(10), /FRACT/);
  } finally {
    await fallback.close();
  }
});

test('tools/list — 47개 도구와 브리지 입력 스키마 일치', async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 47);
  assert.deepEqual(tools.map((t) => t.name).sort(), Object.keys(TOOL_METHODS).sort());
  assert.deepEqual(new Set(Object.values(TOOL_METHODS)), new Set(Object.keys(inputs)));
  for (const t of tools) {
    assert.ok(t.description.includes('FRACT'));
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false);
  }
});

test('세 가지 프롬프트는 연결 전에도 사용 가능하다', async () => {
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((p) => p.name).sort(), ['fract/audio-reactive', 'fract/cinematic-grade', 'fract/cyberpunk-hud']);
  for (const { name } of prompts) {
    const result = await client.getPrompt({ name });
    assert.match(result.messages[0].content.text, /fract_apply_look_recipe/);
  }
});

test('연결이 없으면 BRIDGE_DISCONNECTED 로 안내한다', async () => {
  const res = await client.callTool({ name: 'fract_get_state', arguments: {} });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /BRIDGE_DISCONNECTED/);
});

test('잘못된 토큰은 4401 로 닫힌다', async () => {
  const ws = new WebSocket(bridge.url, ['fract-bridge.v1']);
  const code = await new Promise((resolve) => {
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: 'wrong-token-xxxxxxxx', protocol: 1 })));
    ws.on('close', (c) => resolve(c));
  });
  assert.equal(code, 4401);
});

test('허용되지 않은 Origin 은 업그레이드 전에 거절된다', async () => {
  await assert.rejects(() => fakeTab({ origin: 'https://evil.example' }), /HTTP 403/);
});

test('기본 Origin(라이브 FRACT)은 통과하고, 재접속은 세션 토큰으로 된다', async () => {
  const tab = await fakeTab({ origin: 'https://cheapbutsimilar.github.io' });
  assert.equal(tab.ready.type, 'ready');
  assert.ok(tab.ready.session);
  // 두 번째 탭은 동시 1세션 규칙에 걸린다
  const second = new WebSocket(bridge.url, ['fract-bridge.v1']);
  const code = await new Promise((resolve) => {
    second.on('open', () => second.send(JSON.stringify({ type: 'hello', token: TOKEN, protocol: 1 })));
    second.on('close', (c) => resolve(c));
  });
  assert.equal(code, 4409);
  // 같은 세션 토큰으로 재접속하면 교체된다
  const again = await fakeTab({ token: tab.ready.session });
  assert.equal(again.ready.type, 'ready');
  tab.ws.terminate();
  again.ws.terminate();
  await new Promise((r) => setTimeout(r, 50));
});

test('도구 호출이 브릿지 메서드로 왕복한다', async () => {
  const calls = [];
  const tab = await fakeTab({
    onCall: (method, params) => {
      calls.push({ method, params });
      if (method === 'state.get') return { ok: true, app: '2.6.0', docVersion: 42, chains: [{ id: 'main', nodes: [] }] };
      if (method === 'looks.list') return { ok: true, total: 1, looks: [{ id: 'luminous-ascii' }] };
      if (method === 'shader.setParam') return { ok: true, nodeId: params.nodeId, key: params.key, value: params.value };
      if (method === 'flow.addBranch') return { ok: true, branchId: 'br_new' };
      if (method === 'flow.addNode') return { ok: true, nodeId: 'sh_new', chain: 'main' };
      if (method === 'mask.set') return { ok: true, nodeId: params.nodeId, mask: params.mode };
      if (method === 'signal.connect') return { ok: true, modId: 'mod_1' };
      return { ok: true };
    },
  });

  const state = await client.callTool({ name: 'fract_get_state', arguments: { verbose: false } });
  assert.equal(state.isError, undefined);
  assert.equal(JSON.parse(state.content[0].text).docVersion, 42);

  const looks = await client.callTool({ name: 'fract_list_looks', arguments: { cat: 'signature' } });
  assert.equal(JSON.parse(looks.content[0].text).total, 1);

  for (const [name, args] of [
    ['set_procedural_source', { mode: 'ascii3d', params: { scene: 'Text', text: 'FRACT' }, duration: 5 }],
    ['randomize_source', { remix: true }],
  ]) {
    const result = await client.callTool({ name: 'fract_' + name, arguments: args });
    assert.equal(result.isError, undefined);
    assert.deepEqual(calls.at(-1), { method: name, params: args });
  }

  const param = await client.callTool({
    name: 'fract_set_param',
    arguments: { nodeId: 'sh_1', key: 'cell', value: 12 },
  });
  assert.equal(param.isError, undefined);
  assert.deepEqual(calls.find((c) => c.method === 'shader.setParam').params, { nodeId: 'sh_1', key: 'cell', value: 12 });

  const branch = await client.callTool({ name: 'fract_add_branch', arguments: {} });
  assert.equal(JSON.parse(branch.content[0].text).branchId, 'br_new');

  const added = await client.callTool({
    name: 'fract_add_node',
    arguments: { type: 'shader', kind: 'bloom', after: 'sh_1' },
  });
  assert.equal(JSON.parse(added.content[0].text).nodeId, 'sh_new');

  const mask = await client.callTool({
    name: 'fract_set_mask',
    arguments: { nodeId: 'sh_1', mode: 'shape', params: { fxShape: 2 }, brush: [[0.1, 0.2, 0.3, 0.4]] },
  });
  assert.equal(JSON.parse(mask.content[0].text).mask, 'shape');

  const sig = await client.callTool({
    name: 'fract_connect_signal',
    arguments: { source: 'lfo', nodeId: 'sh_1', key: 'mix', amount: 0.4 },
  });
  assert.equal(JSON.parse(sig.content[0].text).modId, 'mod_1');

  // 잘못된 인자는 SDK 입력 스키마 단계에서 도구 오류로 막힌다(브릿지로 가지 않는다)
  const before = calls.length;
  const bad = await client.callTool({ name: 'fract_set_mask', arguments: { nodeId: 'sh_1', mode: 'nope' } });
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /mode|invalid/i);
  assert.equal(calls.length, before, '잘못된 인자는 브릿지로 전달되지 않는다');

  tab.ws.terminate();
});

test('리소스와 렌더링 응답 형식, 레시피 검증', async () => {
  const png = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
  const tab = await fakeTab({
    onCall(method, params) {
      if (method.startsWith('render.')) return params.scale === 2 ? { data: 'not an image' } : png;
      return { method, params };
    },
  });
  try {
    const { resources } = await client.listResources();
    assert.deepEqual(resources.map((r) => r.uri).sort(), ['fract://catalog', 'fract://looks', 'fract://state']);
    for (const [key, method] of [['state', 'state.get'], ['looks', 'looks.list'], ['catalog', 'shader.catalog']]) {
      const { contents } = await client.readResource({ uri: 'fract://' + key });
      assert.equal(contents[0].mimeType, 'application/json');
      assert.equal(JSON.parse(contents[0].text).method, method);
    }
    const call = (name, args) => client.callTool({ name: 'fract_' + name, arguments: args });
    const recipe = {
      nodes: [{ id: 'light', kind: 'bloom', params: { intensity: 1 }, mask: { mode: 'luma' } }],
      modulators: [{ source: 'mid', nodeId: 'light', key: 'mix', amount: 0.3 }], hud: { link: 'line' },
    };
    const applied = await call('apply_look_recipe', recipe);
    assert.deepEqual(JSON.parse(applied.content[0].text), { method: 'look.applyRecipe', params: recipe });
    assert.deepEqual((await call('render_still', { scale: 1 })).content, [png]);
    assert.deepEqual((await call('render_look_comparison', { looks: ['duo-pop', { label: 'Light', recipe }] })).content, [png]);
    assert.equal((await call('render_still', { scale: 2 })).isError, true);
    const count = tab.calls.length;
    for (const [name, args] of [
      ['apply_look_recipe', { ...recipe, hud: { maxBlobs: -1 } }],
      ['apply_look_recipe', { nodes: [{ kind: 'fake' }] }],
      ['add_modulator', { ...recipe.modulators[0], amount: 2 }],
      ['render_look_comparison', { looks: [] }],
      ['render_look_comparison', { looks: Array(5).fill('duo-pop') }],
      ['render_still', { scale: 0 }],
      ['render_still', { format: 'gif' }],
      ['set_lfo', { wave: 'square' }],
      ['add_pen_stroke', { points: [0, 1, 0] }],
      ['set_grid_stretch', { params: { wrongKey: 1 } }],
      ['toggle_node', { nodeId: 'constructor' }],
      ['set_flow_preview_mode', { mode: 'preview' }],
    ]) assert.equal((await call(name, args)).isError, true, name);
    assert.equal(tab.calls.length, count);
  } finally {
    tab.ws.terminate();
  }
});
