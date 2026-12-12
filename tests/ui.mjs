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

  // ① 모드 탭 3개 + 툴팁에 단축키
  for (const [name, key] of [
    ['Studio', '1'],
    ['Flow', '2'],
    ['Console', '3'],
  ]) {
    const tab = page.getByRole('tab', { name, exact: true });
    await tab.waitFor();
    const title = await tab.getAttribute('title');
    assert.ok(title.includes(key), `${name} 툴팁에 단축키 ${key} 가 없다: ${title}`);
  }
  await page.keyboard.press('3');
  await page.locator('[data-console-root]').waitFor();
  await page.keyboard.press('1');

  // ② ? 단축키 안내 — 열리고 Esc 로 닫힌다
  await page.keyboard.press('?');
  await page.locator('[data-shortcuts-dialog]').waitFor();
  assert.ok(await page.locator('[data-shortcuts-body]').getByText('Smaller brush').count());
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
  const stage = page.locator('[data-brush-slider]').locator('..');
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
  void stage;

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
  });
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

  assert.deepEqual(errors, []);
  console.log('모드 탭 · 단축키 안내 · 브러시 크기([, ], Alt+우클릭) · 멀티 컬러 바 · 게스트 새로고침 초기화 통과');
} finally {
  await browser?.close();
  await server.close();
}
