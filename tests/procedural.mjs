// Run with FRACT_SCREENSHOTS=<directory> to retain both source and stacked snapshots.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-procedural',
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
});
await server.listen();
const dir = process.env.FRACT_SCREENSHOTS;
let browser;
try {
  if (dir) await mkdir(dir, { recursive: true });
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-accelerated-2d-canvas'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID/.test(m.text())) errors.push(m.text());
  });
  await page.addInitScript(() => sessionStorage.setItem('fract.entered', '1'));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__fract?.store.getState().source);
  const radio = name => page.getByRole('radio', { name, exact: true });
  const controls = page.locator('[data-source-controls]');
  const button = name => controls.getByRole('button', { name, exact: true });
  const settings = () => page.evaluate(() => window.__fract.store.getState().sources);
  const rpc = (method, params) =>
    page.evaluate(
      async ([method, params]) => (await import('/src/mcp/methods.ts')).METHODS[method](params),
      [method, params],
    );
  const settle = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const initial = await page.evaluate(async () => {
    const { engine, store } = window.__fract;
    const s = store.getState();
    s.ui({ playing: false });
    await document.fonts.ready;
    engine.seek(0);
    return { source: s.source, look: s.lookId, doc: s.doc };
  });
  assert.equal(initial.source.name, '06-monitor-garden.jpg');
  assert.equal(initial.look, 'thermal-magpie');
  assert.deepEqual(
    initial.doc.pipeline.filter(n => n.enabled).map(n => n.shader?.kind ?? n.type),
    ['magpie'],
  );
  // 아래 장면 추적 검사는 TrackingHUD 가 켜진 룩에서 진행한다
  initial.doc = await page.evaluate(() => {
    window.__fract.store.getState().applyLook('tracking-ascii');
    return window.__fract.store.getState().doc;
  });
  assert.equal((await settings()).mode, 'media');
  await settle();
  if (dir) await page.screenshot({ path: dir + '/studio.png' });
  // Studio shortcuts must work with either media or a generated source.
  const playing = () => page.evaluate(() => window.__fract.store.getState().playing);
  const checkHold = async () => {
    const before = await settings();
    await page.keyboard.down('Space');
    await settle();
    assert.equal(await page.evaluate(() => window.__fract.engine.lastFrame.split), 1);
    await page.keyboard.up('Space');
    await settle();
    assert.equal(await page.evaluate(() => window.__fract.engine.lastFrame.split), -1);
    assert.deepEqual(await settings(), before);
  };
  for (const mode of ['media', 'hypnotic', 'ascii3d']) {
    if (mode !== 'media') await rpc('set_procedural_source', { mode });
    await checkHold();
    await page.keyboard.press('k');
    assert.equal(await playing(), true);
    await page.keyboard.press('k');
    assert.equal(await playing(), false);
    for (const width of [72, 292]) {
      await page.keyboard.press('Backslash');
      await page.waitForFunction(w => document.querySelector('aside').offsetWidth === w, width);
    }
    await page.keyboard.press('?');
    await page.locator('[data-shortcuts-dialog]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('[data-shortcuts-dialog]').waitFor({ state: 'detached' });
  }
  console.log('Media, Hypnotic and 3D ASCII comparison, playback, rail and shortcuts passed');
  // Studio's cell menu only activates with Stretch enabled.
  await rpc('set_procedural_source', { mode: 'ascii3d' });
  await rpc('flow.toggleNode', { nodeId: 'stretch', enabled: true });
  await settle();
  const { x, y } = await page.evaluate(() => {
    const r = window.__fract.engine.canvas.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const cellMenu = () => page.evaluate(() => window.__fract.store.getState().cellMenu);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 6, y, { steps: 3 });
  await page.mouse.up();
  assert.notEqual((await settings()).ascii3d.turn, 0);
  assert.equal(await cellMenu(), null);
  await page.mouse.click(x, y);
  assert.ok(await cellMenu());
  await page.keyboard.press('Escape');
  await rpc('flow.toggleNode', { nodeId: 'stretch', enabled: false });
  await rpc('set_procedural_source', { mode: 'ascii3d', params: { turn: 0 } });
  await rpc('set_procedural_source', { mode: 'media' });
  await page.keyboard.press('3');
  await radio('3D ASCII').click();
  assert.equal((await settings()).duration, 5);

  async function checkScene(name) {
    await page.evaluate(() => window.__fract.engine.seek(0.3));
    await settle();
    const frame = await page.evaluate(() => {
      const { engine, store, runtime } = window.__fract;
      const src = engine.sourceElement;
      const sample = () => engine.snapshot(256).toDataURL();
      const current = sample();
      engine.seek(1.5);
      const later = sample();
      engine.seek(0.3);
      const same = current === sample();
      return {
        changed: current !== later,
        same,
        canvas: src instanceof HTMLCanvasElement,
        tracked: runtime.trackCount,
        length: runtime.duration,
        doc: store.getState().doc,
      };
    });
    assert.ok(frame.canvas && frame.changed && frame.same, name + ' must animate and seek deterministically');
    assert.deepEqual(frame.doc, initial.doc);
    assert.equal(frame.length, 5);
    assert.ok(frame.tracked > 0, 'TrackingHUD must receive ' + name);
    await settle();
    if (dir) {
      await page.screenshot({ path: dir + '/' + name + '.png' });
      const data = await page.evaluate(() => window.__fract.engine.snapshot(1200).toDataURL().split(',')[1]);
      await writeFile(dir + '/' + name + '-source.png', Buffer.from(data, 'base64'));
    }
    console.log(name, frame.tracked, 'tracks');
  }
  await checkScene('octopus');
  await button('Play').click();
  await page.waitForFunction(() => window.__fract.runtime.time > 0.35);
  await button('Pause').click();
  await radio('10s').click();
  assert.equal(await page.evaluate(() => window.__fract.runtime.duration), 10);
  await radio('5s').click();
  await controls.getByLabel('Scene', { exact: true }).selectOption('Text');
  await checkScene('text');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(async () => (await import('/src/engine/export.ts')).exportAscii('txt', true)),
  ]);
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(await file.path(), 'utf8');
  assert.equal(text, await page.evaluate(() => window.__fract.engine.procedural.ascii.text(true)));
  assert.ok(text.trim().length > 100);
  const canvas = page.locator('[data-media-workspace] canvas').first();
  const rect = await canvas.boundingBox();
  await page.mouse.move(rect.x + 40, rect.y + 40);
  await page.mouse.down();
  await page.mouse.move(rect.x + 100, rect.y + 65);
  await page.mouse.up();
  await page.mouse.wheel(0, -100);
  await page.waitForFunction(() => window.__fract.store.getState().sources.ascii3d.zoom > 1);
  assert.notEqual((await settings()).ascii3d.turn, 0);
  await button('Reset View').click();
  assert.equal((await settings()).ascii3d.turn, 0);
  await button('Scene / Style').click();
  await button('Palette / Color').click();
  const a = (await settings()).ascii3d;
  await checkHold();
  await controls.getByRole('button', { name: /^Shuffle/ }).click();
  const shuffled = (await settings()).ascii3d;
  for (const key of ['scene', 'charset', 'animation', 'palette', 'hue']) assert.equal(shuffled[key], a[key]);
  assert.notDeepEqual(shuffled, a);
  assert.equal(await page.evaluate(() => window.__fract.store.getState().playing), false);
  await button('Motion / Shape').click();
  await controls.getByRole('button', { name: /^Shuffle/ }).click();
  assert.deepEqual((await settings()).ascii3d, shuffled);
  await rpc('set_procedural_source', { mode: 'ascii3d', params: { scene: 'Image', cutOut: 0.1, particles: 0 } });
  const glyphCount = () =>
    page.evaluate(() => window.__fract.engine.procedural.ascii.text(true).replace(/\s/g, '').length);
  assert.ok((await glyphCount()) > 100);
  await rpc('set_procedural_source', { mode: 'ascii3d', params: { scene: 'SVG' } });
  assert.ok((await glyphCount()) > 10);
  const svgInput = controls.getByLabel('Load SVG');
  const svg = (await settings()).ascii3d.svg;
  await svgInput.setInputFiles({ name: 'star.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.waitForFunction(input => input.value === '', await svgInput.elementHandle());
  await assert.rejects(rpc('set_procedural_source', { mode: 'ascii3d', params: { zoom: 8 } }));
  await radio('Hypnotic').click();
  await checkScene('amethyst');
  const preset = controls.getByLabel('Starter Preset', { exact: true });
  const original = (await settings()).hypnotic;
  await preset.selectOption('Custom');
  assert.deepEqual((await settings()).hypnotic, { ...original, preset: 'Custom' });
  await preset.selectOption(original.preset);
  await controls.getByLabel('Tile Motif', { exact: true }).selectOption('Rings');
  assert.equal(await preset.inputValue(), 'Custom');
  await preset.selectOption('Amethyst Facets');
  assert.equal((await settings()).hypnotic.motif, 'Facets');
  const presetFields = ['motif', 'palette', 'color1', 'color2', 'color3', 'color4', 'tiles'];
  const samePreset = (a, b) => presetFields.every(key => a[key] === b[key]);
  // The ASCII lock checks above left all three groups locked, so Shuffle must change nothing.
  assert.equal((await settings()).locks.scene, true);
  await rpc('randomize_source', { remix: false });
  assert.equal((await settings()).hypnotic.preset, 'Amethyst Facets');
  // Style lock on: Shuffle/Remix still change palette or tiles, which must switch the preset to Custom.
  await rpc('set_procedural_source', {
    mode: 'hypnotic',
    params: { preset: 'Amethyst Facets' },
    locks: { scene: true, palette: false, motion: false },
  });
  const lockedStyle = (await settings()).hypnotic;
  let shuffledHypnotic = lockedStyle;
  for (let attempt = 0; attempt < 20 && samePreset(shuffledHypnotic, lockedStyle); attempt++) {
    await controls.getByRole('button', { name: /^Shuffle/ }).click();
    shuffledHypnotic = (await settings()).hypnotic;
  }
  assert.equal(samePreset(shuffledHypnotic, lockedStyle), false);
  assert.equal(shuffledHypnotic.preset, 'Custom');
  assert.equal(shuffledHypnotic.motif, lockedStyle.motif);
  assert.equal(await preset.inputValue(), 'Custom');
  await preset.selectOption('Amethyst Facets');
  assert.equal(await preset.inputValue(), 'Amethyst Facets');
  assert.deepEqual((await settings()).hypnotic, lockedStyle);
  let remixedHypnotic = lockedStyle;
  for (let attempt = 0; attempt < 20 && remixedHypnotic.tiles === lockedStyle.tiles; attempt++) {
    await controls.getByRole('button', { name: /^Remix/ }).click();
    remixedHypnotic = (await settings()).hypnotic;
  }
  assert.notEqual(remixedHypnotic.tiles, lockedStyle.tiles);
  assert.equal(remixedHypnotic.preset, 'Custom');
  assert.equal(remixedHypnotic.motif, lockedStyle.motif);
  assert.equal(remixedHypnotic.palette, lockedStyle.palette);
  assert.equal(await preset.inputValue(), 'Custom');
  await preset.selectOption('Amethyst Facets');
  assert.equal(await preset.inputValue(), 'Amethyst Facets');
  assert.deepEqual((await settings()).hypnotic, lockedStyle);
  // Unlocking Style still yields Custom after Shuffle.
  await button('Scene / Style').click();
  await rpc('randomize_source', { remix: false });
  assert.equal(await preset.inputValue(), 'Custom');
  await preset.selectOption('Amethyst Facets');
  const movie = await page.evaluate(async () => {
    const { renderMp4 } = await import('/src/engine/export.ts');
    const { engine } = window.__fract;
    const before = engine.snapshot(128).toDataURL();
    const result = await renderMp4({
      format: 'webm',
      seconds: 0.1,
      fps: 60,
      maxSide: 192,
      signal: new AbortController().signal,
      onProgress() {},
    });
    const video = document.createElement('video');
    video.src = URL.createObjectURL(result.blob);
    try {
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      return [result.frames, result.fps, result.blob.type, video.duration, before === engine.snapshot(128).toDataURL()];
    } finally {
      URL.revokeObjectURL(video.src);
    }
  });
  assert.deepEqual(movie, [6, 60, 'video/webm', 0.1, true]);
  await rpc('set_procedural_source', {
    mode: 'hypnotic',
    duration: 3,
    params: { preset: 'Op Art', photo: 'Gaps + Portal' },
    locks: { scene: false, palette: false, motion: false },
  });
  const before = (await settings()).hypnotic;
  await rpc('randomize_source', { remix: true });
  const after = (await settings()).hypnotic;
  assert.equal(before.motif, after.motif);
  assert.equal(before.palette, after.palette);
  assert.notDeepEqual(before, after);
  await page.keyboard.press('2');
  await page.locator('[data-node-id="source"]').waitFor({ state: 'attached' });
  await page.waitForFunction(async () => (await import('/src/engine/preview.ts')).previewStats.tiles > 0);
  await rpc('set_procedural_source', { mode: 'media' });
  assert.deepEqual(await page.evaluate(() => window.__fract.store.getState().source), initial.source);

  // Exercise the endpoints using both fractional motion and integer winding counts.
  const loop = await page.evaluate(async () => {
    const { ProceduralSource } = await import('/src/engine/generators/source.ts');
    const { initialSources, durations, asciiSchema, hypnoticSchema, editHypnotic } = await import(
      '/src/state/media.ts'
    );
    const generator = new ProceduralSource();
    const frame = (s, t) => {
      generator.render(s, t, 240, 136);
      return generator.canvas.toDataURL();
    };
    const scenes = new Set(),
      patterns = new Set();
    for (const scene of asciiSchema.shape.scene.options.slice(0, 10)) {
      scenes.add(frame({ ...initialSources, mode: 'ascii3d', ascii3d: { ...initialSources.ascii3d, scene } }, 0));
    }
    for (const preset of hypnoticSchema.shape.preset.options) {
      patterns.add(
        frame({ ...initialSources, mode: 'hypnotic', hypnotic: editHypnotic(initialSources.hypnotic, { preset }) }, 0),
      );
    }
    for (const mode of ['ascii3d', 'hypnotic'])
      for (const duration of durations) {
        const s = { ...initialSources, mode, duration, [mode]: { ...initialSources[mode], tempo: 1.37, spin: 0.73 } };
        if (frame(s, 0) !== frame(s, duration)) throw Error('Loop seam: ' + mode + duration);
      }
    return [scenes.size, patterns.size];
  });
  assert.deepEqual(loop, [10, 9]);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
