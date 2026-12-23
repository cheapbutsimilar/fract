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
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, allowedHosts: ['fract.test'] },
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
    // fract.test stands in for the deployed site: a page on loopback is never asked for Local Network Access.
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--host-resolver-rules=MAP fract.test 127.0.0.1'],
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
  // 첫 진입 샘플은 06-monitor-garden.jpg(이미지)
  await page.waitForFunction(() => window.__fract?.store.getState().source);
  await page.locator('[data-console-root]').waitFor();
  assert.ok(!page.url().includes('t='), '주소창에서 토큰이 지워져야 한다');
  assert.equal(await page.getByRole('tab', { name: 'MCP', exact: true }).getAttribute('aria-selected'), 'true');

  // Keep the background preview light on CPU-only WebGL runners. Capture scale still uses source dimensions.
  await page.evaluate(() => window.__fract.engine.setViewport(300, 240));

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
  const { branchId: branch } = await call('fract_add_branch');
  assert.ok(branch.startsWith('br_'));
  const readBranch = async () => (await call('fract_get_state')).chains.find((c) => c.id === branch);
  assert.deepEqual((await readBranch()).nodes, []);
  const child = await call('fract_add_node', { chain: branch, type: 'shader', kind: 'bloom' });
  assert.equal(child.chain, branch);
  const sibling = await call('fract_add_node', { chain: branch, type: 'shader', kind: 'rim' });
  await call('fract_remove_node', { nodeId: sibling.nodeId });
  assert.deepEqual((await readBranch()).nodes.map((n) => n.id), [child.nodeId]);
  await call('fract_remove_node', { nodeId: child.nodeId });
  assert.equal(await readBranch(), undefined);
  await call('fract_undo');
  assert.equal((await readBranch()).nodes[0].id, child.nodeId);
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

  const tool = (name, args) => call('fract_' + name, args);
  const reject = async (name, args) => {
    const res = await client.callTool({ name: 'fract_' + name, arguments: args });
    assert.equal(res.isError, true, name);
  };
  const snapshot = () => page.evaluate(() => {
    const { doc, lookId, past, future, shaderSel, stillSeconds } = window.__fract.store.getState();
    return { doc, lookId, past: past.length, future: future.length, shaderSel, stillSeconds };
  });
  const render = async (name, args) => {
    const res = await client.callTool({ name: 'fract_' + name, arguments: args });
    assert.ok(!res.isError, res.content[0].text);
    assert.equal(res.content.length, 1);
    const content = res.content[0];
    assert.equal(content.type, 'image');
    assert.equal(content.mimeType, 'image/' + args.format);
    return page.evaluate(async ({ mimeType, data }) => {
      const img = new Image();
      img.src = 'data:' + mimeType + ';base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      const { width, height } = img;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const pixels = (x, y, w, h) => ctx.getImageData(x, y, w, h).data;
      const sum = (x, y) => pixels(x, y, width / 2, height / 3).reduce((a, b) => a + b, 0);
      return {
        width, height, sums: [sum(0, 0), sum(width / 2, 0), sum(0, height / 2), sum(width / 2, height / 2)],
        label: pixels(0, height - 24, width, 24).some((v, i) => i % 4 === 1 && v > 180),
      };
    }, content);
  };

  // Browser revalidates even a direct call from the WebSocket server.
  await assert.rejects(bridge.session.call('constructor'), { code: 'METHOD_NOT_FOUND' });
  await assert.rejects(bridge.session.call('flow.setNodeMix', { nodeId: added.nodeId, mix: 7 }), { code: 'BAD_PARAMS' });
  const resource = async (key) => JSON.parse((await client.readResource({ uri: 'fract://' + key })).contents[0].text);
  await page.evaluate(() => window.__fract.store.getState().setLang('ko'));
  const catalog = await tool('list_shader_catalog');
  await page.evaluate(() => window.__fract.store.getState().setLang('en'));
  // Typography's default word list is multilingual artwork, independent of the catalog language.
  for (const item of [...catalog.shaders, ...catalog.engines, catalog.mask]) {
    const { label, description, category, params, colors } = item;
    assert.doesNotMatch(JSON.stringify({ label, description, category, colors }), /[가-힣]/);
    for (const p of params) assert.doesNotMatch(JSON.stringify([p.description, p.options]), /[가-힣]/);
  }
  assert.equal(catalog.shaders.find((s) => s.kind === 'bloom').category, 'Light · Glow');
  const { inputs, blendModes } = await import('../packages/fract-mcp/dist/schemas.js');
  assert.deepEqual(catalog.shaders.map((s) => s.kind).sort(), [...inputs['flow.addNode'].shape.kind.unwrap().options].sort());
  assert.deepEqual(blendModes, await page.evaluate(async () => (await import('/src/state/types.ts')).BLEND_MODES));
  const signal = await page.evaluate(async () => {
    const { Spectrum, FFT_SIZE } = await import('/src/engine/audio.ts');
    const spectrum = new Spectrum();
    const samples = Float32Array.from({ length: FFT_SIZE }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 750 * i / 48000));
    spectrum.process(samples, 48000, window.__fract.store.getState().doc.reactive, 1 / 30);
    return { rms: spectrum.rms, mid: spectrum.mid, bass: spectrum.bass, treble: spectrum.treble };
  });
  assert.ok(Math.abs(signal.rms - Math.sqrt(0.125)) < 1e-5);
  assert.ok(signal.mid > signal.bass && signal.mid > signal.treble);
  assert.deepEqual(await resource('catalog'), catalog);
  assert.equal(catalog.total, 43);
  const effects = ['magpie', 'afterglow', 'slipstream', 'codeveil', 'opaline', 'tremor', 'risograph', 'linocut'];
  const presets = (await resource('looks')).looks;
  for (const kind of effects) {
    const single = await tool('list_shader_catalog', { kind });
    assert.deepEqual(single.shaders, [catalog.shaders.find(s => s.kind === kind)]);
    assert.deepEqual(presets.find(l => l.id === kind)?.nodes, [kind]);
  }
  assert.deepEqual(catalog.engines.map((e) => e.kind), ['stretch', 'hud', 'typo']);
  assert.equal(catalog.engines[1].params.find((p) => p.key === 'maxBlobs').max, 16);
  for (const { params } of [...catalog.shaders, ...catalog.engines, catalog.mask]) {
    for (const p of params) for (const key of ['key', 'min', 'max', 'default', 'step', 'description']) assert.ok(key in p);
  }
  assert.equal((await resource('state')).chains.length, 2);
  assert.ok((await resource('looks')).looks.length > 0);
  const { nodeId } = added;
  const before = await snapshot();
  await reject('set_shader_params', { nodeId, params: { intensity: 0.1, nonexistent: 5 } });
  await reject('set_shader_params', { nodeId, params: { threshold: 9 } });
  assert.deepEqual(await snapshot(), before);
  await tool('set_shader_params', { nodeId, params: { threshold: 0.65, intensity: 0.8, tint: '#abcdef' } });
  assert.equal((await snapshot()).past, before.past + 1);
  assert.equal((await tool('get_state', { verbose: true, nodeId })).node.colors.tint, '#abcdef');
  await tool('undo');
  assert.deepEqual((await snapshot()).doc, before.doc);
  await tool('redo');
  await tool('set_mask_params', { nodeId, params: { fxX: 0.33 } });
  assert.equal((await tool('invert_mask', { nodeId })).params.fxInvert, 1);
  const copy = await tool('duplicate_node', { nodeId });
  await tool('reorder_node', { nodeId: copy.nodeId, index: 0 });
  assert.equal((await snapshot()).doc.pipeline[0].id, copy.nodeId);
  assert.equal((await tool('toggle_node', { nodeId: copy.nodeId })).enabled, false);
  await tool('set_node_mix', { nodeId: copy.nodeId, mix: 0.6 });
  assert.equal((await snapshot()).doc.pipeline[0].shader.mix, 0.6);
  await tool('remove_node', { nodeId: copy.nodeId });
  assert.equal((await snapshot()).doc.mods.some((m) => m.node === copy.nodeId), false);
  await tool('auto_arrange_flow');
  await tool('set_flow_preview_mode', { mode: 'split' });
  assert.equal((await tool('get_state')).ui.flowPreviewMode, 'split');
  await tool('set_grid_stretch', { enabled: true, params: { density: 0.2, split: ['0.1/2'] } });
  const past = (await snapshot()).past;
  assert.equal((await tool('set_grid_stretch')).params.density, 0.2);
  assert.equal((await snapshot()).past, past);
  await tool('set_tracking_hud', { params: { shape: 'cross', link: 'curve', showConf: false } });
  await tool('set_typography', { params: { words: true, wordList: 'FRACT', barColors: ['#aabbcc', '#ff00ff'] } });
  assert.equal((await tool('set_typography')).params.wordList, 'FRACT');
  await tool('set_lfo', { wave: 'Triangle', speed: 3, phase: 0.5 });
  const mid = await tool('add_modulator', { source: 'mid', nodeId, key: 'intensity', amount: 0.5 });
  await tool('add_modulator', { source: 'rms', nodeId, key: 'mix', amount: -0.1 });
  assert.ok((await tool('list_modulators')).modulators.some((m) => m.modId === mid.modId));
  await tool('remove_modulator', { modId: mid.modId });
  await reject('add_modulator', { source: 'bass', nodeId, key: 'tint' });
  await tool('play_pause', { playing: false });
  await tool('seek', { seconds: 0.5 });
  assert.equal(await page.evaluate(() => window.__fract.engine.video?.seeking ?? false), false);
  const { source } = await tool('load_sample', { index: 0 });
  assert.equal((await tool('play_pause', { playing: false })).playing, false);
  await tool('set_still_duration', { seconds: 7 });
  await reject('set_still_duration', { seconds: 'match_audio' });
  await page.evaluate(() => window.__fract.store.getState().ui({ audio: { name: 'test', duration: 9, fromVideo: false } }));
  assert.equal((await tool('set_still_duration', { seconds: 'match_audio' })).seconds, 9);
  assert.equal((await tool('seek', { seconds: 2 })).seconds, 2);
  await tool('add_look_marker', { name: 'Pop', lookId: 'duo-pop' });
  await tool('add_look_marker', { name: 'First', at: 0 });
  assert.deepEqual((await tool('list_look_markers')).markers.map((m) => m.at), [0, 2]);
  await tool('remove_look_marker', { at: 0 });
  await tool('remove_look_marker', { at: 2 });
  assert.equal((await tool('add_pen_stroke', { points: [0.2, 0.1, 0.8, 0.9], width: 4 })).strokes, 1);
  await tool('clear_pen_strokes');

  const recipe = {
    nodes: [
      { kind: 'duotone', id: 'grade', params: { shadow: '#112244' } },
      { kind: 'bloom', id: 'light', mix: 0.6, params: { intensity: 0.9 }, mask: { mode: 'luma', params: { fxMin: 0.55 } } },
    ],
    lfo: { wave: 'Pulse', speed: 2 }, modulators: [{ nodeId: 'light', key: 'mix', source: 'bass', amount: 0.3 }],
    hud: { shape: 'reticle', link: 'chamfer', showId: true },
  };
  const original = await snapshot();
  await reject('apply_look_recipe', { ...recipe, modulators: [{ ...recipe.modulators[0], nodeId: 'unknown' }] });
  await reject('apply_look_recipe', { ...recipe, nodes: [...recipe.nodes, { kind: 'crt', params: { bogus: 1 } }] });
  assert.deepEqual(await snapshot(), original);
  const applied = await tool('apply_look_recipe', recipe);
  const built = await snapshot();
  assert.equal(built.past, original.past + 1);
  assert.equal(built.doc.mods[0].node, applied.nodeIds.light);
  assert.equal(built.doc.pipeline[1].shader.p.fxMin, 0.55);
  assert.equal(built.doc.pipeline.find((n) => n.type === 'hud').enabled, true);
  assert.equal(built.doc.hud.shape, 'reticle');
  await tool('undo');
  assert.deepEqual((await snapshot()).doc, original.doc);
  await tool('redo');
  assert.deepEqual(await snapshot(), built);

  const options = { scale: 0.2, format: 'png' };
  const frame = await render('render_still', options);
  assert.equal(frame.width, Math.round(source.w * options.scale));
  assert.equal(frame.height, Math.round(source.h * options.scale));
  await tool('set_branch_blend', { branchId: branch, mode: 'difference', opacity: 1 });
  assert.notDeepEqual((await render('render_still', options)).sums, frame.sums);
  await tool('undo');
  const preCompare = await snapshot();
  const sheet = await render('render_look_comparison', {
    ...options, looks: ['duo-pop', { lookId: 'sunset-poster', label: 'Sunset' }, 'acid-bath', { label: 'HUD', recipe }],
  });
  assert.equal(sheet.width, frame.width * 2);
  assert.ok(sheet.height > frame.height * 2 && sheet.label);
  assert.equal(new Set(sheet.sums).size, 4);
  await reject('render_look_comparison', { looks: ['duo-pop', 'does-not-exist'] });
  assert.deepEqual(await snapshot(), preCompare);
  await tool('redo');
  await render('render_still', { scale: 0.1, format: 'jpeg' });
  await tool('add_look_marker', { at: 3, name: 'Saved' });
  const saved = await tool('save_my_look', { name: 'MCP test' });
  assert.ok(await page.evaluate(async (id) => (await import('/src/state/library.ts')).useLibrary.getState().items.some((x) => x.id === id && x.thumbnail.startsWith('data:image/jpeg')), saved.lookId));
  const { json } = await tool('export_document_json');
  const exported = await snapshot();
  await tool('apply_look', { lookId: 'acid-bath' });
  await tool('set_still_duration', { seconds: 4 });
  const edited = await snapshot();
  await reject('import_document_json', { json: '{"doc":null}' });
  const badDoc = JSON.parse(json);
  badDoc.doc.markers[0].look.pipeline[1].shader.p.intensity = -100;
  await reject('import_document_json', { json: JSON.stringify(badDoc) });
  assert.deepEqual(await snapshot(), edited);
  await tool('import_document_json', { json });
  assert.deepEqual((await snapshot()).doc, exported.doc);
  assert.equal((await snapshot()).stillSeconds, 9);
  await tool('undo');
  assert.deepEqual((await snapshot()).doc, edited.doc);
  assert.equal((await snapshot()).stillSeconds, 4);

  // 새 이펙트의 선택값·수치·색상을 한 레시피로 편집하고, JSON 및 한 단계 undo/redo를 확인한다.
  const params = [
    { count: 10, mode: 5 }, { echoes: 8, preset: 2 }, { fibers: 1600, direction: 2 },
    { character: 2, colorMode: 3 }, { lines: 320, colorMode: 4 }, { waveform: 2, amount: 0.125 },
    { inks: 1, inkC: '#ffaa00' }, { angle: 55, paper: '#ffffee', ink: '#112233' },
  ];
  await tool('apply_look_recipe', { nodes: effects.map((kind, i) => ({ kind, params: params[i], enabled: false })) });
  const effectsDoc = (await snapshot()).doc;
  effects.forEach((kind, i) => {
    const shader = effectsDoc.pipeline[i].shader;
    assert.equal(shader.kind, kind);
    for (const [key, value] of Object.entries(params[i])) assert.equal(shader.p[key] ?? shader.c[key], value);
  });
  const effectsJson = (await tool('export_document_json')).json;
  await tool('undo');
  assert.deepEqual((await snapshot()).doc, edited.doc);
  await tool('redo');
  assert.deepEqual((await snapshot()).doc, effectsDoc);
  await tool('apply_look', { lookId: 'magpie' });
  await tool('import_document_json', { json: effectsJson });
  assert.deepEqual((await snapshot()).doc, effectsDoc);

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
  const alert = page.locator('[data-console-root] [role="alert"]');
  await page.getByLabel('Pairing token').fill('');
  await connectBtn.click();
  assert.equal(await alert.innerText(), 'No pairing token provided. Copy the URL from your client logs.');
  await page.getByLabel('Bridge endpoint').fill(pairing);
  assert.equal(await page.getByLabel('Bridge endpoint').inputValue(), bridge.url);
  assert.equal(await page.getByLabel('Pairing token').inputValue(), TOKEN);

  // Chrome typically hides LNA failures behind 1006. Also cover explicit blocking errors.
  const guidance = "Connection blocked or closed. If using Chrome on HTTPS, please allow 'Local Network Access' in browser permissions or check if the local bridge is running.";
  for (const code of [1006, 'ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS', 4401, 4403, 4409, 4426]) {
    await page.evaluate((code) => {
      const original = window.WebSocket;
      window.WebSocket = class {
        constructor() {
          window.WebSocket = original;
          if (typeof code === 'string') throw new Error(code);
          queueMicrotask(() => this.onclose(new CloseEvent('close', { code })));
        }
      };
    }, code);
    await connectBtn.click();
    await page.locator('[data-console-root]').getByText('Error', { exact: true }).waitFor();
    const message = await alert.innerText();
    if (code === 1006 || typeof code === 'string') assert.equal(message, guidance);
    else assert.match(message, { 4401: /pairing token/, 4403: /--allowed-origin/, 4409: /Another tab/, 4426: /Protocol version/ }[code]);
  }
  assert.deepEqual(errors, []);

  // Chrome holds the socket in CONNECTING while its Local Network Access prompt is open.
  // The 8 second deadline must not cancel the prompt, and starts once the user has allowed it.
  const site = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  site.on('pageerror', (e) => errors.push(e.message));
  await site.addInitScript(() => sessionStorage.setItem('fract.entered', '1'));
  await site.goto(pairing.replace('127.0.0.1', 'fract.test'));
  const panel = site.locator('[data-console-root]');
  await panel.waitFor();
  await site.evaluate(() => {
    window.permission = 'prompt';
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async ({ name }) => {
          if (name !== 'loopback-network') throw new TypeError(name);
          return { state: window.permission };
        },
      },
    });
    const original = window.WebSocket;
    window.WebSocket = class {
      readyState = 0;
      sent = [];
      constructor() {
        window.WebSocket = original;
        window.socket = this;
      }
      send(data) {
        this.sent.push(data);
      }
      close() {
        window.cancelled = true;
      }
    };
  });
  await site.clock.install();
  await site.getByRole('button', { name: 'Connect', exact: true }).click();
  await site.waitForFunction(() => window.socket);
  const waiting = panel.getByText("Waiting for the browser's Local Network Access prompt", { exact: false });
  await site.clock.fastForward(9000);
  await waiting.waitFor();
  await site.clock.fastForward(9000);
  await site.clock.fastForward(9000);
  assert.equal(await waiting.count(), 1);
  assert.equal(await panel.getByRole('alert').count(), 0);
  assert.equal(await site.evaluate(() => window.cancelled), undefined);
  await panel.getByRole('button', { name: 'Connecting…' }).waitFor();
  // Allow: the socket opens, and a bridge that never answers hello still times out 8 seconds later.
  await site.evaluate(() => {
    window.permission = 'granted';
    window.socket.readyState = 1;
    window.socket.onopen();
  });
  assert.equal(await site.evaluate(() => JSON.parse(window.socket.sent[0]).type), 'hello');
  await site.clock.fastForward(7000);
  assert.equal(await panel.getByRole('alert').count(), 0);
  await site.clock.fastForward(2000);
  assert.match(await panel.getByRole('alert').innerText(), /did not respond within 8 seconds/);
  assert.equal(await site.evaluate(() => window.cancelled), true);
  assert.deepEqual(errors, []);
  console.log('MCP 브릿지 통합 테스트 통과');
} finally {
  await client.close().catch(() => undefined);
  await bridge.close().catch(() => undefined);
  await browser?.close();
  await server.close();
}
