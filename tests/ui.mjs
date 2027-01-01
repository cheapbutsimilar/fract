// UI 회귀 — 모드 탭·단축키 안내·브러시 크기(키/Alt+우클릭 드래그)·멀티 컬러 바·게스트 새로고침 초기화.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
});
await server.listen();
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
  await page.addInitScript(() => sessionStorage.setItem('fract.entered', '1'));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__fract?.store.getState().source);
  const settle = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
  const doc = () => page.evaluate(() => window.__fract.store.getState().doc);
  // 첫 진입(게스트 기본 화면)의 노드 구성 — 새로고침 뒤 이 상태로 돌아와야 한다
  const shapeOf = (d) => d.pipeline.map((n) => (n.shader ? `shader:${n.shader.kind}` : n.type));
  const bootShape = shapeOf(await doc());

  // Card grid, filtering, compact rail and focus-safe shortcuts.
  await page.evaluate(() => window.__fract.store.getState().ui({ playing: false, zoom: 0.25 }));
  const rail = page.locator('aside').first();
  await rail.getByRole('button', { name: 'Effects' }).click();
  const cards = rail.locator('.effect-card');
  const count = await page.evaluate(async () => (await import('/src/state/shaderDefs.ts')).SHADER_ORDER.length);
  assert.equal(await cards.count(), count);
  const first = await cards.first().boundingBox();
  assert.ok(Math.abs(first.width / first.height - 4 / 3) < 0.01);
  assert.ok(await cards.locator('img').evaluateAll(async imgs => {
    await Promise.all(imgs.map(i => { i.loading = 'eager'; return i.decode(); }));
    return imgs.every(i => i.naturalWidth >= 232 && i.naturalWidth * 3 === i.naturalHeight * 4);
  }));
  const beforeCards = await doc();
  for (const kind of ['magpie', 'afterglow', 'slipstream', 'codeveil', 'opaline', 'tremor', 'risograph', 'linocut', 'slitscan', 'specimen', 'pentone']) {
    const card = cards.filter({ has: page.locator(`img[src$="/${kind}.webp"]`) });
    await card.click();
    await settle();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.equal((await doc()).pipeline[0].shader.kind, kind);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await doc(), beforeCards);
  }
  await rail.getByRole('tab', { name: 'Color' }).click();
  const search = rail.getByRole('textbox');
  await search.fill('duotone');
  assert.equal(await cards.count(), 1);
  const initialDoc = await doc();
  await search.press('Space');
  await search.press('Shift+s');
  await search.press('Shift+r');
  await search.press('Backslash');
  assert.deepEqual(await doc(), initialDoc);
  assert.ok((await search.inputValue()).toUpperCase().endsWith(' SR\\'));
  await search.fill('duotone');
  await cards.first().click();
  assert.equal((await doc()).pipeline[0].shader.kind, 'duotone');
  assert.equal(await cards.first().getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Backslash');
  await page.waitForFunction(() => document.querySelector('aside').offsetWidth === 72);
  assert.equal(await cards.first().innerText(), '');
  assert.ok(await cards.first().getAttribute('title'));
  const square = await cards.first().boundingBox();
  assert.deepEqual([square.width, square.height], [52, 52]);
  await rail.getByRole('button', { name: /Show the look browser/ }).click();
  await page.waitForFunction(() => document.querySelector('aside').offsetWidth === 292);
  assert.equal(await search.inputValue(), 'duotone');

  // The wipe and a held preview affect only the live presentation, even across focus changes.
  const compare = page.getByRole('button', { name: /Compare split/ });
  await compare.click();
  const handle = page.getByRole('separator', { name: /Before/ });
  await handle.waitFor();
  await handle.press('ArrowRight');
  await settle();
  const split = () => page.evaluate(() => window.__fract.engine.lastFrame.split);
  const position = await split();
  assert.ok(position > 0.5 && position < 1);
  await page.keyboard.down('Space');
  await settle();
  assert.equal(await split(), 1);
  assert.ok(!await handle.count());
  await search.focus();
  await page.keyboard.up('Space');
  await settle();
  assert.equal(await split(), position);
  assert.equal(await page.evaluate(() => window.__fract.store.getState().playing), false);
  await compare.click();
  await page.keyboard.down('Space');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await settle();
  assert.equal(await split(), -1);
  await page.keyboard.up('Space');

  // A held key toggles once. Auto-repeat must not flip Bypass or the Audio panel back, or keep loading samples.
  const flag = (key) => page.evaluate((key) => window.__fract.store.getState()[key], key);
  for (const [key, state] of [['b', 'bypass'], ['a', 'timelineOpen']]) {
    const before = await flag(state);
    for (let i = 0; i < 4; i++) await page.keyboard.down(key);
    await page.keyboard.up(key);
    assert.equal(await flag(state), !before, key);
    await page.keyboard.press(key);
    assert.equal(await flag(state), before, key);
  }

  // Each creative action is one undo step, including two actions inside the drag merge window.
  const snapshot = () => page.evaluate(() => {
    const { doc, lookId, shaderSel, past } = window.__fract.store.getState();
    return { doc, lookId, shaderSel, edits: past.length };
  });
  const original = await snapshot();
  await page.keyboard.press('Shift+s');
  const shuffled = await snapshot();
  assert.equal(shuffled.edits, original.edits + 1);
  assert.deepEqual(shapeOf(shuffled.doc), shapeOf(original.doc));
  assert.notDeepEqual(shuffled.doc.pipeline[0].shader, original.doc.pipeline[0].shader);
  assert.deepEqual(shuffled.doc.stretch, original.doc.stretch);
  assert.deepEqual(shuffled.doc.mods, original.doc.mods);
  await page.keyboard.press('Shift+r');
  const remixed = await snapshot();
  assert.equal(remixed.edits, shuffled.edits + 1);
  assert.notEqual(remixed.lookId, shuffled.lookId);
  const enabled = remixed.doc.pipeline.filter(n => n.enabled).length;
  assert.ok(enabled >= 1 && enabled <= 3);
  await page.evaluate(() => window.__fract.store.getState().setStretch({ strength: 37 }));
  await page.keyboard.press('Control+z');
  assert.deepEqual(await snapshot(), remixed);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await snapshot(), shuffled);
  await page.keyboard.press('Meta+z');
  assert.deepEqual(await snapshot(), original);
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual(await snapshot(), shuffled);
  await page.keyboard.press('Control+y');
  assert.deepEqual(await snapshot(), remixed);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await doc(), initialDoc);
  await page.evaluate(() => window.__fract.store.getState().ui({ zoom: 1, playing: true }));
  console.log('Effect cards, rail, hold/split comparison, shuffle and remix history passed');

  // ① 화면에 표시된 탭 순서와 단축키가 일치해야 한다.
  const workspaceTabs = page.getByRole('tablist', { name: 'Workspace' }).getByRole('tab');
  for (const [index, name] of ['Studio', 'Flow', 'Media', 'MCP'].entries()) {
    const key = String(index + 1);
    const tab = workspaceTabs.nth(index);
    await tab.waitFor();
    assert.equal(await tab.textContent(), name);
    assert.equal(await tab.getAttribute('aria-keyshortcuts'), key);
    const title = await tab.getAttribute('title');
    assert.ok(title.startsWith(name));
    assert.ok(title.includes(key), `${name} 툴팁에 단축키 ${key} 가 없다: ${title}`);
  }
  const logo = await page.getByAltText('FRACT').evaluate(async (img) => {
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let opaque = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] && (data[i] !== 255 || data[i + 1] !== 255 || data[i + 2] !== 255)) throw Error('Tinted logo');
      if (data[i + 3] === 255) opaque++;
    }
    return [canvas.width, canvas.height, opaque];
  });
  assert.deepEqual(logo.slice(0, 2), [486, 120]);
  assert.ok(logo[2] > 18000 && logo[2] < 30000);
  await page.keyboard.press('2');
  await page.locator('[data-flow-root]').waitFor();
  await page.evaluate(() => window.__fract.store.getState().ui({ tool: 'pen' }));
  await page.keyboard.press('4');
  assert.equal(await page.evaluate(() => window.__fract.store.getState().tool), 'select');
  await page.locator('[data-console-root]').waitFor();
  await page.evaluate(() => window.__fract.engine.setViewport(300, 240));
  // Setup never establishes a connection or includes a token in copied configuration.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const setup = page.locator('[data-console-root]');
  const button = (name) => setup.getByRole('button', { name, exact: true });
  const copy = async (name) => {
    await button(name).click();
    await setup.getByRole('status').getByText(/Copied!/).waitFor();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  await setup.getByRole('heading', { name: 'Create & control FRACT directly from Claude, Codex & AI clients' }).waitFor();
  assert.ok(await setup.getByText('fract-mcp is published on npm.').isVisible());
  assert.ok(await setup.getByText('npx -y fract-mcp', { exact: true }).isVisible());
  await setup.getByText('Build from source').click();
  assert.ok(await setup.getByText(/npm ci --prefix/).isVisible());
  await setup.getByText('Build from source').click();
  assert.equal(await copy('Claude Code'), 'claude mcp add fract -- npx -y fract-mcp');
  await button('Use local build for Claude Code').click();
  assert.equal(await copy('Claude Code'), 'claude mcp add fract -- node packages/fract-mcp/dist/cli.js');
  assert.equal(await copy('Codex'), 'codex mcp add fract -- npx -y fract-mcp');
  const config = await copy('Claude Desktop');
  assert.deepEqual(JSON.parse(config), { mcpServers: { fract: { command: 'npx', args: ['-y', 'fract-mcp'] } } });
  await button('Cursor / Windsurf / Other').click();
  assert.equal(await copy('Copy JSON'), config);
  assert.match(await setup.locator('#mcp-clients').innerText(), /127\.0\.0\.1:7317/);
  await page.evaluate(() => window.__fract.store.getState().setLang('ko'));
  await setup.getByRole('heading', { name: 'Claude · Codex · 다른 AI에서 FRACT 바로 제어하기' }).waitFor();
  await page.setViewportSize({ width: 390, height: 820 });
  assert.ok(await setup.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.__fract.store.getState().setLang('en'));
  await setup.getByText('Disconnected', { exact: true }).waitFor();
  await page.keyboard.press('1');

  // ② ? 단축키 안내 — 열리고 Esc 로 닫힌다
  await page.keyboard.press('?');
  await page.locator('[data-shortcuts-dialog]').waitFor();
  assert.ok(await page.locator('[data-shortcuts-body]').getByText('Smaller brush').count());
  assert.match(await page.locator('[data-shortcuts-body]').innerText(), /MCP — local fract-mcp/);
  await page.keyboard.press('?');
  await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'detached' });
  await page.keyboard.press('?');
  await page.keyboard.press('Escape');
  await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'detached' });
  // TopBar 버튼으로도 열린다
  await page.getByRole('button', { name: /Keyboard shortcuts/ }).click();
  await page.locator('[data-shortcuts-dialog]').waitFor();
  await page.mouse.click(20, 20);
  await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'detached' });

  // ③ 펜 브러시 크기 — ] 키로 커지고 [ 키로 작아진다
  await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.applyLook('duo-pop');
    s.ui({ tool: 'pen', tab: 'shader' });
  });
  await settle();
  const pen0 = await page.evaluate(() => window.__fract.store.getState().doc.pen.width);
  await page.keyboard.press(']');
  const pen1 = await page.evaluate(() => window.__fract.store.getState().doc.pen.width);
  assert.equal(pen1, pen0 + 1);
  await page.keyboard.press('[');
  assert.equal(await page.evaluate(() => window.__fract.store.getState().doc.pen.width), pen0);
  // 펜 모드 슬라이더가 캔버스 위에 있다
  assert.equal(await page.locator('[data-brush-slider]').count(), 1);

  // ④ Alt + 우클릭 좌우 드래그 — 펜 두께가 늘고 커서 원 가이드가 뜬다
  const canvasBox = await page.evaluate(() => {
    const r = window.__fract.engine.canvas.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.move(canvasBox.x, canvasBox.y);
  await page.keyboard.down('Alt');
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(canvasBox.x + 60, canvasBox.y, { steps: 5 });
  const dragging = await page.locator('[data-brush-cursor]').count();
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Alt');
  const pen2 = await page.evaluate(() => window.__fract.store.getState().doc.pen.width);
  assert.ok(pen2 > pen0, `드래그로 펜 두께가 늘어야 한다 (${pen0} → ${pen2})`);
  assert.equal(dragging, 1);
  const pill = await page.locator('[data-brush-slider]').boundingBox();
  const actions = await page.getByRole('navigation', { name: 'Primary actions' }).boundingBox();
  assert.ok(pill.y + pill.height < actions.y);
  const beforeLook = await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.applyLook('luminous-ascii');
    s.undo();
    return window.__fract.store.getState().lookId;
  });
  assert.equal(beforeLook, 'duo-pop');
  await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.ui({ tool: 'select', maskEdit: s.doc.pipeline.find((n) => n.shader).id });
  });
  const editor = page.getByRole('dialog', { name: 'Mask Editor' });
  await editor.getByRole('button', { name: 'Brush', exact: true }).click();
  const size = () => page.evaluate(() => window.__fract.store.getState().doc.pipeline.find((n) => n.shader).shader.p.fxBrush ?? 0.1);
  const initial = await size();
  await page.keyboard.press(']');
  assert.ok(await size() > initial);
  await page.keyboard.press('Escape');
  await editor.waitFor({ state: 'detached' });

  // ⑤ 멀티 컬러 바 — 팔레트를 켜면 바 색이 2가지 이상으로 갈린다
  const colors = await page.evaluate(async () => {
    const { layoutTypo } = await import('/src/engine/typo.ts');
    const { defaultTypo } = await import('/src/state/presets.ts');
    const cells = Array.from({ length: 40 }, (_, i) => ({
      x0: (i % 5) / 5, y0: Math.floor(i / 5) / 8, x1: (i % 5) / 5 + 0.2, y1: Math.floor(i / 5) / 8 + 0.12,
      r: 0.1, phase: (i * 0.17) % 1, anchor: (i * 0.37) % 1, dir: 0, ox: 0, oy: 0, level: 0,
    }));
    const measure = (t, f) => t.length * parseInt(f.match(/(\d+)px/)[1], 10) * 0.6;
    const one = layoutTypo(cells, { ...defaultTypo(), barDensity: 1, barMulti: false }, 1200, 800, measure);
    const many = layoutTypo(cells, { ...defaultTypo(), barDensity: 1, barMulti: true }, 1200, 800, measure);
    return { one: new Set(one.bars.map((b) => b.color)).size, many: new Set(many.bars.map((b) => b.color)).size };
  });
  assert.equal(colors.one, 1);
  assert.ok(colors.many >= 2, `멀티 컬러 바 색이 2가지 이상이어야 한다: ${colors.many}`);

  // ⑥ 게스트 새로고침 → 문서 초기화 (My Looks·언어는 유지)
  const before = await doc();
  await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.flowAdd({ type: 'shader', kind: 'bloom' });
    s.setTypo({ bars: false });
    s.setLang('ko');
    // 한국어에서는 셀렉트 제목도 Flow 카드와 Studio 인스펙터 모두에서 번역된다
    s.flowAdd({ type: 'shader', kind: 'specimen' });
    const node = window.__fract.store.getState().doc.pipeline.find((n) => n.shader?.kind === 'specimen');
    s.ui({ shaderSel: node.id, tab: 'shader' });
  });
  for (const [key, scope] of [['2', '[data-flow-scroll]'], ['1', 'aside']]) {
    await page.keyboard.press(key);
    for (const name of ['열화상 팔레트', '열화상 적용']) {
      await page.locator(scope).getByRole('combobox', { name, exact: true }).waitFor({ timeout: 5000 });
    }
  }
  // Magpie 연결선: 이전 프리셋(파라미터 없음)은 Straight + Chain 으로 열리고, 두 언어·두 화면에서 모든 선택지를 고를 수 있다
  const magpieId = await page.evaluate(() => {
    const s = window.__fract.store.getState();
    if (!s.doc.pipeline.some((n) => n.shader?.kind === 'magpie')) s.flowAdd({ type: 'shader', kind: 'magpie' });
    const { id } = window.__fract.store.getState().doc.pipeline.find((n) => n.shader?.kind === 'magpie');
    s.mutate((d) => ({
      ...d,
      pipeline: d.pipeline.map((n) => {
        if (n.id !== id) return n;
        const { connectors, linkStyle, lineWidth, ...p } = n.shader.p;
        return { ...n, shader: { ...n.shader, p, c: {} } };
      }),
    }));
    s.ui({ shaderSel: id, tab: 'shader' });
    return id;
  });
  const magpie = async () => (await doc()).pipeline.find((n) => n.id === magpieId).shader;
  const magpieUi = {
    en: {
      connectors: ['Connector Lines', ['Chain', 'To source', 'Hub', 'None']],
      linkStyle: ['Link Style', ['Straight', 'Elbow', 'Chamfer', 'Curve', 'Bolt']],
      width: 'Line Width', color: 'Line Color',
    },
    ko: {
      connectors: ['연결선', ['순서대로', '원본 지점으로', '중심으로', '없음']],
      linkStyle: ['연결선 모양', ['직선', '직각', '모따기 (45°)', '곡선', '번개']],
      width: '선 두께', color: '선 색상',
    },
  };
  for (const [lang, labels] of Object.entries(magpieUi)) {
    await page.evaluate((lang) => window.__fract.store.getState().setLang(lang), lang);
    for (const [key, scope] of [['2', '[data-flow-scroll]'], ['1', 'aside']]) {
      await page.keyboard.press(key);
      // 다른 노드에도 같은 이름의 선 두께·색상 설정이 있다
      const section = page.locator(scope).locator('section').filter({ has: page.getByRole('combobox', { name: labels.linkStyle[0], exact: true }) });
      for (const param of ['connectors', 'linkStyle']) {
        const [name, options] = labels[param];
        const select = section.getByRole('combobox', { name, exact: true });
        await select.waitFor({ timeout: 5000 });
        assert.deepEqual(await select.locator('option').allTextContents(), options);
        assert.equal(await select.evaluate((el) => el.selectedOptions[0].textContent), options[0]);
        for (const i of [...options.keys()].reverse()) {
          await select.selectOption({ label: options[i] });
          assert.equal((await magpie()).p[param], i);
        }
        await select.blur();
      }
      await section.getByRole('slider', { name: labels.width, exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await section.getByLabel(labels.color, { exact: true }).inputValue(), '#dbff40');
    }
  }
  // 숫자 칸: 직접 입력(Enter·포커스 이동)·Esc 취소·범위와 눈금 맞춤·방향키·▲▼ 버튼(누르고 있으면 반복)
  const inspector = page.locator('aside').last();
  const field = (name) => inspector.getByRole('spinbutton', { name: `${name} 값`, exact: true });
  const param = async (key) => (await magpie()).p[key];
  const type = async (name, text, key) => {
    await field(name).click();
    await field(name).fill(text);
    await page.keyboard.press(key);
  };
  for (const [name, key, text, press, expected] of [
    ['상자 수', 'count', '7', 'Enter', 7],
    ['상자 수', 'count', '99', 'Tab', 10],
    ['상자 수', 'count', '3.6', 'Enter', 4],
    ['상자 수', 'count', 'abc', 'Enter', 4],
    ['상자 수', 'count', '9', 'Escape', 4],
    ['확대 배율', 'magnify', '3,42×', 'Enter', 3.4],
    ['상자 크기', 'boxSize', '-1', 'Enter', 0.05],
  ]) {
    await type(name, text, press);
    assert.equal(await param(key), expected, `${name} ${text} ${press}`);
  }
  assert.equal(await field('확대 배율').inputValue(), '3.40×');
  const bypass = await flag('bypass');
  await field('상자 수').click();
  await page.keyboard.press('b');
  assert.equal(await flag('bypass'), bypass, '입력 중에는 단축키가 동작하지 않는다');
  await page.keyboard.press('Escape');
  await field('상자 수').click();
  await page.keyboard.press('ArrowUp');
  assert.equal(await param('count'), 5);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await field('상자 수').inputValue(), '3');
  await page.keyboard.press('Enter');
  assert.equal(await param('count'), 3);
  const nudge = (name, dir) => inspector.getByRole('button', { name: `${name} ${dir}`, exact: true });
  await nudge('상자 크기', '올리기').click();
  assert.equal(await param('boxSize'), 0.06);
  await nudge('상자 크기', '내리기').click();
  assert.equal(await param('boxSize'), 0.05);
  assert.ok(await nudge('상자 크기', '내리기').isDisabled());
  await nudge('상자 수', '올리기').hover();
  await page.mouse.down();
  await page.waitForFunction((id) => window.__fract.store.getState().doc.pipeline.find((n) => n.id === id).shader.p.count === 10, magpieId);
  await page.mouse.up();
  // 끝값까지 반복한 뒤에는 슬라이더로 내린 값이 다시 올라가지 않는다
  await inspector.getByRole('slider', { name: '상자 수', exact: true }).fill('2');
  await page.waitForTimeout(300);
  assert.equal(await param('count'), 2);

  await settle();
  await page.reload();
  await page.waitForFunction(() => window.__fract?.store.getState().source);
  const after = await doc();
  assert.notDeepEqual(after, before);
  assert.deepEqual(shapeOf(after), bootShape, '게스트 새로고침 뒤에는 편집한 노드가 남으면 안 된다');
  assert.equal(after.typo.bars, true, '편집한 옵션도 기본값으로 돌아간다');
  assert.equal(await page.evaluate(() => window.__fract.store.getState().lang), 'ko', '언어 설정은 유지된다');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.equal(await page.evaluate(() => !!localStorage.getItem('fract.v2.doc')), false, `게스트 문서는 저장되지 않는다: ${keys.join(',')}`);

  assert.ok(!keys.some((k) => k.startsWith('fract.v2.doc.')));
  await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.setLang('en');
    s.ui({ playing: false, zoom: 0.25, timelineOpen: true });
  });
  for (const [width, height] of [[1440, 900], [1280, 720], [390, 844], [320, 568], [740, 360]]) {
    await page.setViewportSize({ width, height });
    await settle();
    const layout = await page.evaluate(() => {
      const header = document.querySelector('#root > div > header');
      const timeline = document.querySelector('[data-timeline-body]');
      const nav = document.querySelector('[aria-label="Primary actions"]');
      return {
        overflow: Math.max(header.scrollWidth - innerWidth, document.body.scrollWidth - innerWidth, timeline.scrollWidth - timeline.clientWidth),
        actions: nav.getBoundingClientRect().top >= header.getBoundingClientRect().bottom,
        stage: document.querySelector('main').clientWidth,
      };
    });
    assert.ok(layout.overflow <= 1 && layout.actions && layout.stage >= 260, `${width}: ${JSON.stringify(layout)}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('2');
  await page.getByTitle('Output preview (Tab)').click();
  await page.keyboard.press('4');
  await page.locator('[data-console-root]').waitFor();
  await page.keyboard.press('?');
  const dialog = page.locator('[data-shortcuts-dialog]');
  await dialog.waitFor();
  for (const el of [dialog, page.locator('[data-console-root]')]) {
    assert.ok(await el.evaluate((e) => e.scrollWidth <= e.clientWidth));
  }
  // Holding I loads one sample. This runs last because Inspire replaces the source and the look.
  await page.keyboard.press('Escape');
  await page.keyboard.press('1');
  await page.evaluate(() => {
    window.sourceChanges = 0;
    window.__fract.store.subscribe((s, prev) => {
      if (s.source !== prev.source) window.sourceChanges++;
    });
  });
  await page.keyboard.down('i');
  await page.waitForFunction(() => window.sourceChanges === 1);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('i');
    await page.waitForTimeout(250);
  }
  await page.keyboard.up('i');
  assert.equal(await page.evaluate(() => window.sourceChanges), 1);
  assert.deepEqual(errors, []);
  console.log('모드 탭 · 단축키 안내 · 브러시 크기([, ], Alt+우클릭) · 멀티 컬러 바 · 게스트 새로고침 초기화 통과');
} finally {
  await browser?.close();
  await server.close();
}
