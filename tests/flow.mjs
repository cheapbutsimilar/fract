import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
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
  let workers = 0;
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e.message); });
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID/.test(m.text())) {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  page.on('worker', (w) => { if (w.url().includes('subject.worker')) workers++; });
  await page.addInitScript(() => {
    sessionStorage.setItem('fract.entered', '1');
    localStorage.setItem('fract.v2.doc', JSON.stringify({ v: 2, doc: { pipeline: [] } }));
  });
  await page.goto(server.resolvedUrls.local[0]);
  // 첫 진입 샘플은 06-monitor-garden.jpg(이미지) — 소스가 올라오면 된다
  await page.waitForFunction(() => window.__fract?.store.getState().source);
  // AI 피사체 누끼는 정지 이미지 전용 — 영상으로 바꿔 끄기는 상태를 확인한다
  await page.evaluate(async () => {
    const { SAMPLES } = await import('/src/state/presets.ts');
    const { loadSample } = await import('/src/ui/actions.ts');
    await loadSample(SAMPLES.findIndex((s) => s.file === 'v1-drift-tokyo.mp4'));
  });
  await page.waitForFunction(() => window.__fract?.store.getState().source?.kind === 'video');
  await page.evaluate(() => {
    const s = window.__fract.store.getState();
    s.ui({ playing: false, zoom: 0.25, tab: 'shader' });
    s.applyLook('duo-pop');
  });
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const doc = () => page.evaluate(() => window.__fract.store.getState().doc);
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  assert.ok(await btn('Subject Mask').isDisabled());
  assert.equal(workers, 0);
  await page.keyboard.press('2');
  const flow = page.locator('[data-flow-root]');
  await flow.waitFor();
  await settle();
  const full = (await flow.boundingBox()).width;
  // 첫 진입 기본 프리뷰 모드는 Backdrop — Tab 순환은 Graph Only → Split View → Backdrop
  const modeButton = page.getByTitle('Output preview (Tab)');
  await modeButton.filter({ hasText: 'Backdrop' }).waitFor();
  for (const mode of ['Graph Only', 'Split View', 'Backdrop']) {
    await page.keyboard.press('Tab');
    await modeButton.filter({ hasText: mode }).waitFor();
    await settle();
    const width = (await flow.boundingBox()).width;
    assert.ok(Math.abs(width - full / (mode === 'Split View' ? 2 : 1)) <= 1);
    assert.ok(await page.evaluate((mode) => {
      const host = mode === 'Graph Only' ? '[data-node-id="output"]' : '[data-flow-output]';
      return document.querySelector(host).contains(window.__fract.engine.canvas);
    }, mode));
    if (mode === 'Backdrop') {
      await page.getByLabel('Backdrop opacity').fill('0.65');
      assert.equal(await page.locator('[data-flow-output]').evaluate((el) => el.style.opacity), '0.65');
    }
  }
  // Split View 경계선 드래그 — 좌측 프리뷰 폭이 실제로 바뀌고, 비율이 저장되며, 더블클릭하면 50% 로 돌아온다.
  await page.keyboard.press('Tab'); // Backdrop → Graph Only
  await modeButton.filter({ hasText: 'Graph Only' }).waitFor();
  await page.keyboard.press('Tab'); // Graph Only → Split View
  await modeButton.filter({ hasText: 'Split View' }).waitFor();
  await settle();
  const output = page.locator('[data-flow-output]');
  const splitHandle = page.locator('[data-flow-split]');
  const preview = () => output.evaluate((el) => el.getBoundingClientRect().width);
  const splitView = () => page.evaluate(() => {
    const host = document.querySelector('[data-flow-output]');
    return { engine: window.__fract.engine.vw, host: host.clientWidth };
  });
  // 프리뷰 엔진 뷰포트가 좌측 패널의 새 폭을 따라갔는지 (보더 1px 제외)
  const previewFollows = async (w) => {
    const v = await splitView();
    assert.equal(v.engine, v.host);
    assert.ok(Math.abs(v.host - w) <= 2, `엔진 ${v.host} vs 패널 ${w}`);
  };
  const dragSplit = async (dx) => {
    const h = await splitHandle.boundingBox();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 + dx, h.y + h.height / 2, { steps: 10 });
    await page.mouse.up();
    await settle();
  };
  assert.equal(await splitHandle.evaluate((el) => getComputedStyle(el).cursor), 'col-resize');
  const half = await preview();
  assert.ok(Math.abs(half - full / 2) <= 1);
  await previewFollows(half);
  await dragSplit(-200);
  const narrow = await preview();
  assert.ok(Math.abs(narrow - (half - 200)) <= 2, `드래그 후 프리뷰 ${narrow} vs ${half - 200}`);
  assert.ok(Math.abs((await flow.boundingBox()).width - (full - narrow)) <= 2);
  // 좌측 프리뷰 엔진과 우측 Flow 뷰포트가 새 폭을 따라간다
  await previewFollows(narrow);
  assert.ok(Math.abs(await page.evaluate(() => window.__fractFlow.vp.size().w) - (full - narrow)) <= 1);
  assert.ok(Math.abs((await page.evaluate(() => Number(localStorage.getItem('fract.flow.split')))) - narrow / full) < 0.01);
  // 모드를 나갔다 Split View 로 돌아와도 마지막 비율 유지
  await page.keyboard.press('Tab'); // Split View → Backdrop
  await modeButton.filter({ hasText: 'Backdrop' }).waitFor();
  await page.keyboard.press('Tab'); // Backdrop → Graph Only
  await modeButton.filter({ hasText: 'Graph Only' }).waitFor();
  await page.keyboard.press('Tab'); // Graph Only → Split View
  await modeButton.filter({ hasText: 'Split View' }).waitFor();
  await settle();
  assert.ok(Math.abs((await preview()) - narrow) <= 2);
  // 최대 75% 클램프 — 그 이상 끌어도 더 넓어지지 않는다
  await dragSplit(full * 0.6);
  assert.ok(Math.abs((await preview()) - full * 0.75) <= 2);
  // 드래그한 핸들은 포커스를 유지 — 방향키로 2%씩 미세 조절
  await page.keyboard.press('ArrowLeft');
  await settle();
  assert.ok(Math.abs((await preview()) - full * 0.73) <= 2);
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-flow-split')), true);
  // 더블클릭 → 50% 복귀
  await splitHandle.dblclick();
  await settle();
  assert.ok(Math.abs((await preview()) - half) <= 1);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('fract.flow.split'))), 0.5);
  await page.keyboard.press('Tab'); // Split View → Backdrop (이어지는 검사는 기존과 같은 모드에서)
  await modeButton.filter({ hasText: 'Backdrop' }).waitFor();
  await settle();
  console.log('Split View 경계선 드래그 · 비율 저장 · 75% 클램프 · 더블클릭 50% 복귀 통과');
  const dirty = () => page.evaluate(() => window.__fract.store.getState().flowSetPos('output', { x: 8500, y: 230 }));
  const checkLayout = async () => {
    await settle();
    assert.deepEqual((await doc()).layout, {});
    assert.ok(await page.evaluate(() => {
      const d = window.__fract.store.getState().doc;
      const ids = ['source', ...d.pipeline.map((n) => n.id), 'output'];
      const el = (id) => document.querySelector('[data-node-id="' + id + '"]');
      return ids.slice(1).every((id, i) => Number(el(id).dataset.x) - Number(el(ids[i]).dataset.x) - el(ids[i]).offsetWidth === 96)
        && +el('lfo').dataset.y === +el('audio').dataset.y + el('audio').offsetHeight + 56;
    }));
  };
  await dirty();
  await btn('Looks').click();
  const search = page.locator('aside input').first();
  await search.fill('r');
  await search.press('r');
  assert.equal((await doc()).layout.output.x, 8500);
  await search.blur();
  await page.keyboard.press('r');
  await checkLayout();
  // Auto Arrange(R)는 노드 좌표만 정리하고 사용자의 줌/패닝 뷰포트는 그대로 둔다. Fit(F)만 화면을 맞춘다.
  const view = () => page.evaluate(() => {
    const vp = window.__fractFlow.vp;
    return { x: vp.x, y: vp.y, z: vp.z };
  });
  await page.evaluate(() => window.__fractFlow.vp.set(-320, -180, 0.62));
  const kept = await view();
  await dirty();
  await page.keyboard.press('r');
  await checkLayout();
  assert.deepEqual(await view(), kept);
  await page.keyboard.press('f');
  await settle();
  assert.notDeepEqual(await view(), kept);
  await dirty();
  await page.evaluate(() => window.__fract.store.getState().applyLook('luminous-ascii'));
  await checkLayout();
  await dirty();
  const beforeShuffle = await doc();
  await btn('Shuffle').click();
  assert.deepEqual((await doc()).layout, beforeShuffle.layout);
  assert.deepEqual((await doc()).pipeline.map(n => n.id), beforeShuffle.pipeline.map(n => n.id));
  await btn('Remix').click();
  await checkLayout();
  await dirty();
  await page.evaluate(async () => (await import('/src/ui/actions.ts')).inspire());
  await checkLayout();
  console.log('Tab 3단계, R, 검색 입력 예외, Look 전환과 카드 실측 통과');

  await btn('Nodes').click();
  // 겹치지 않는 빈 영역에서 75% 줌 기준으로 드롭과 그룹 이동을 검증한다.
  const library = page.locator('aside[aria-label="Nodes"]');
  const riso = library.getByRole('button', { name: 'Risograph', exact: true });
  await riso.click();
  assert.equal((await doc()).loose.length, 0);
  await page.evaluate(() => window.__fractFlow.vp.set(3000, 3000, 0.75));
  await riso.dblclick();
  await settle();
  const first = await doc();
  assert.equal(first.loose.length, 1);
  const origin = first.layout[first.loose[0].id];
  await page.evaluate(p => window.__fractFlow.vp.set(130 - p.x * 0.75, 160 - p.y * 0.75, 0.75), origin);
  await library.getByRole('button', { name: 'Linocut', exact: true }).dragTo(flow, { targetPosition: { x: 550, y: 177 } });
  await settle();
  const pair = await doc();
  assert.equal(pair.loose.length, 2);
  const second = pair.layout[pair.loose.find(n => n.id !== first.loose[0].id).id];
  assert.ok(Math.abs(second.x - origin.x - 410) < 2 && Math.abs(second.y - origin.y) < 2);

  const selected = flow.locator('[data-selected]');
  const area = await flow.boundingBox();
  const drag = async (x, y, dx, dy, button = 'left') => {
    await page.mouse.move(area.x + x, area.y + y);
    await page.mouse.down({ button });
    await page.mouse.move(area.x + x + dx, area.y + y + dy);
    await page.mouse.up({ button });
    await settle();
  };
  const startView = await view();
  await drag(90, 110, 520, 210);
  assert.equal(await selected.count(), 2);
  assert.deepEqual(await view(), startView);
  await drag(190, 176, 60, 45);
  const moved = await doc();
  for (const { id } of pair.loose) {
    assert.deepEqual(moved.layout[id], { x: pair.layout[id].x + 80, y: pair.layout[id].y + 60 });
  }
  await drag(90, 110, -40, 30, 'middle');
  assert.equal((await view()).x, startView.x - 40);
  await page.keyboard.down('Space');
  await drag(90, 110, 20, 25);
  await page.keyboard.up('Space');
  assert.equal((await view()).y, startView.y + 55);
  await page.keyboard.press('Escape');
  assert.equal(await selected.count(), 0);
  await drag(100, 175, 100, 120);
  assert.equal(await selected.count(), 1);
  await page.keyboard.down('Shift');
  await drag(420, 175, 100, 120);
  await page.keyboard.up('Shift');
  assert.equal(await selected.count(), 2);
  await page.keyboard.press('Delete');
  assert.equal((await doc()).loose.length, 0);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await doc()).loose, pair.loose);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await doc()).layout, pair.layout);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('f');
  await settle();
  console.log('카드 더블클릭 · 드롭 좌표 · 박스 선택 · 다중 이동과 삭제 · 팬 통과');

  const palette = page.locator('aside[aria-label="Nodes"] button').filter({ hasText: 'Exposure / Contrast' });
  const before = await doc();
  await palette.dragTo(flow, { targetPosition: { x: 32, y: 145 } });
  assert.equal((await doc()).loose.length, 1);
  assert.deepEqual((await doc()).pipeline, before.pipeline);
  const wire = page.locator('[data-wire-from="source"] circle').first();
  await wire.click();
  const quick = page.locator('[data-flow-menu] input');
  await quick.fill('feedback loop');
  assert.equal(await quick.evaluate(el => getComputedStyle(el).outlineStyle), 'none');
  await page.locator('[data-qa-idx="0"]').click();
  assert.equal(await quick.evaluate(el => document.activeElement === el), true);
  await quick.press('ArrowDown');
  await quick.press('ArrowUp');
  await page.keyboard.press('Enter');
  await settle();
  assert.equal((await doc()).pipeline[0].shader.kind, 'feedback');
  await palette.dragTo(wire);
  await settle();
  assert.equal((await doc()).pipeline[0].shader.kind, 'exposure');
  assert.equal((await doc()).loose.length, 1);
  console.log('빈 캔버스와 와이어 드롭, + 삽입 통과');
  const sig = page.locator('[data-sig="lfo"]');
  const target = page.locator('[data-mod-drop]').first();
  await sig.dragTo(target);
  await page.locator('[data-flow-menu]').getByText('Exposure EV', { exact: true }).click();
  assert.ok((await doc()).mods.some((m) => m.src === 'lfo' && m.key === 'ev'));
  await page.keyboard.press('1');
  await page.evaluate(async () => {
    const { engine, store } = window.__fract;
    await engine.loadUrl('./samples/10-fractured-face.jpg', 'portrait.jpg');
    store.getState().ui({ playing: false, zoom: 0.25, tab: 'shader' });
    store.getState().applyLook('duo-pop');
  });
  await btn('Subject Mask').click();
  await btn('Subject Mask ✓').waitFor();
  const range = await page.evaluate(async () => {
    const { mask } = (await import('/src/engine/subject.ts')).useSubject.getState();
    return mask && [mask.some((v) => v < 25), mask.some((v) => v > 220)];
  });
  assert.deepEqual(range, [true,true]);
  await page.getByLabel('Mask Mode').selectOption('0');
  await btn('Subject Mask').click();
  assert.equal(workers, 1);
  console.log('정지 이미지 피사체 추론 및 재사용 통과');
  await page.getByLabel('Mask Mode').selectOption('4');
  await page.getByLabel('Shape', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: /Paint Mask/ }).click();
  const brush = page.getByRole('dialog').locator('canvas');
  const box = await brush.boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.65, { steps: 6 });
  await page.mouse.up();
  await btn('Done').click();
  assert.ok((await doc()).pipeline.find((n) => n.shader).shader.brush[0].length > 4);
  await btn('Image / Video Overlay').click();
  assert.equal(await page.getByLabel('Mask Mode').inputValue(), '4');
  assert.ok((await doc()).pipeline.find((n) => n.shader).shader.brush.length);
  const upload = page.getByLabel('Upload overlay');
  await upload.setInputFiles('public/samples/thumbs/01-pink-field.jpg');
  const waitLayer = () => page.waitForFunction(() => window.__fract.store.getState().doc.pipeline.some((n) => n.shader?.mediaId));
  await waitLayer();

  const render = await page.evaluate(async () => {
    const { engine, store } = window.__fract;
    const { SHADER_ORDER, defaultShader } = await import('/src/state/shaderDefs.ts');
    const { Renderer } = await import('/src/engine/renderer.ts');
    const { exportLayers } = await import('/src/engine/layers.ts');
    const { lfoValue } = await import('/src/engine/mods.ts');
    const { WAVEFORMS } = await import('/src/state/types.ts');
    const doc = store.getState().doc;
    await exportLayers(doc);
    const mediaId = doc.pipeline.find((n) => n.shader?.mediaId).shader.mediaId;
    const src = document.createElement('canvas');
    src.width = src.height = 64;
    const ctx = src.getContext('2d');
    ctx.fillStyle = '#222222';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#dddddd';
    ctx.fillRect(32, 0, 32, 64);
    const r = new Renderer(document.createElement('canvas'), { preserve: true });
    r.setSource(src, 64, 64, { video: false, hasAlpha: false });
    r.resize(64, 64);
    const gl = r.gl;
    const check = (shader, tracks = []) => {
      const pipeline = [{ id: 'effect', type: 'shader', enabled: true, shader }];
      r.render({ ...engine.lastFrame, split: -1, tracks, doc: { ...doc, autoBalance: false, pipeline } });
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL ' + shader.kind);
    };
    const pixel = (x, y) => {
      const p = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p);
      return p[1];
    };
    try {
      for (const k of SHADER_ORDER) {
        const s = { ...defaultShader(k), mediaId };
        check(s);
        check({ ...s, p: { ...s.p, fxMask: 4 } });
      }
      const masked = (p) => defaultShader('duotone', { mix: 1, p: { fxFeather: 0, ...p },
        c: { shadow: '#ff0000', mid: '#ff0000', high: '#ff0000' } });
      check(masked({ fxMask: 1, fxMin: 0.5 }));
      const luma = [pixel(8,32),pixel(56,32)];
      check(masked({ fxMask: 4, fxInvert: 1 }));
      const inverted = [pixel(32,32),pixel(56,32)];
      check(masked({ fxMask: 3 }), [{ x: 0, y: 0, w: 0.5, h: 0.5 }]);
      const track = [pixel(8,56),pixel(8,8)];
      check({ ...masked({ fxMask: 4, fxShape: 2 }), brush: [[0.1,0.25,0.6,0.25]] });
      const stroke = [pixel(16,48),pixel(16,16)];
      check(masked({ fxMask: 2, fxColor: 1 }));
      const edge = [pixel(31,32),pixel(8,32)];
      const lfo = WAVEFORMS.every((wave) => {
        const osc = { wave, speed: 1.5, phase: 0.25 };
        const samples = Array.from({ length: 100 }, (_, i) => lfoValue(i / 60, osc));
        return new Set(samples).size > 1 && samples.every((v, i) => v >= 0 && v <= 1 && v === lfoValue(i / 60, osc));
      });
      return { count: SHADER_ORDER.length, luma, inverted, track, stroke, edge, lfo };
    } finally { r.dispose(); }
  });
  console.log(render);
  assert.equal(render.count, 43);
  assert.ok(render.lfo);
  assert.deepEqual(render.luma, [34,0]);
  assert.deepEqual(render.inverted, [221,0]);
  for (const v of [render.track, render.stroke, render.edge]) assert.deepEqual(v, [0,34]);

  const oldId = (await doc()).pipeline.find((n) => n.shader?.mediaId).shader.mediaId;
  await upload.setInputFiles('public/samples/v4-prism-burst.mp4');
  await page.waitForFunction((id) => window.__fract.store.getState().doc.pipeline.some((n) => n.shader?.mediaId && n.shader.mediaId !== id), oldId);
  const movie = await page.evaluate(async () => {
    const { store } = window.__fract;
    const { renderMp4 } = await import('/src/engine/export.ts');
    const { defaultShader } = await import('/src/state/shaderDefs.ts');
    const s = store.getState();
    s.mutate((d) => {
      const make = (kind, p) => ({ id: kind, type: 'shader', enabled: true, shader: defaultShader(kind, { p }) });
      return { ...d, pipeline: [...d.pipeline, make('exposure', { fxMask: 5 }), make('displace'), make('feedback')],
        lfo: { wave: 'Sine', speed: 2, phase: 0 }, mods: [{ id: 'test', node: 'displace', key: 'strengthX', src: 'lfo', amount: 0.1 }] };
    });
    const { lookFile } = await import('/src/state/lookFile.ts');
    const { doc } = store.getState();
    const parsed = lookFile.parse({ format: 'fract-look', version: 1, name: 'Flow', doc, seconds: 1,
      thumbnail: 'data:image/jpeg;base64,AAAA' }).doc;
    const layer = (d) => d.pipeline.find((n) => n.shader?.kind === 'overlay').shader;
    if (layer(parsed).mediaId !== layer(doc).mediaId || layer(parsed).brush[0].length !== layer(doc).brush[0].length ||
        parsed.lfo.speed !== doc.lfo.speed || parsed.mods[0].src !== 'lfo') throw Error('룩 JSON 복원 오류');
    const result = await renderMp4({ seconds: 1, fps: s.exp.fps, maxSide: 640, signal: new AbortController().signal, onProgress() {} });
    const video = document.createElement('video');
    video.src = URL.createObjectURL(result.blob);
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    URL.revokeObjectURL(video.src);
    return { frames: result.frames, fps: result.fps, duration: video.duration, codec: result.codec,
      data: [...new Uint8Array(await result.blob.arrayBuffer())] };
  });
  assert.equal(movie.frames, 60);
  assert.equal(movie.fps, 60);
  assert.ok(Math.abs(movie.duration - 1) < 0.01);
  if (process.env.FRACT_MOVIE) await writeFile(process.env.FRACT_MOVIE, Buffer.from(movie.data));
  console.log('MP4', movie.frames, movie.fps, movie.duration, movie.codec);
  assert.equal(workers, 1);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
