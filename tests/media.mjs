// Multi-source import, folder persistence, frame selection, GPU mixing and MP4 export.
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
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => sessionStorage.setItem('fract.entered', '1'));
  await page.goto(server.resolvedUrls.local[0]);
  const ready = async () => {
    await page.waitForFunction(() => window.__fract?.store.getState().source);
    await page.evaluate(() => {
      const s = window.__fract.store.getState();
      s.ui({ playing: false, zoom: 0.25 });
      s.setExp({ fps: 24 });
    });
    await page.keyboard.press('3');
    await page.locator('[data-media-workspace]').waitFor();
  };
  await ready();
  const button = name => page.getByRole('button', { name, exact: true });
  const doc = () => page.evaluate(() => window.__fract.store.getState().doc);
  const base = await page.evaluate(() => window.__fract.store.getState().source.id);
  const colors = await page.evaluate(() =>
    ['red', 'blue'].map(color => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      c.getContext('2d').fillStyle = color;
      c.getContext('2d').fillRect(0, 0, 128, 128);
      return c.toDataURL().split(',')[1];
    }),
  );
  const files = colors.map((v, i) => ({
    name: ['red.png', 'blue.png'][i],
    mimeType: 'image/png',
    buffer: Buffer.from(v, 'base64'),
  }));
  page.on('dialog', d => d.accept('Shots'));
  await button('New folder').click();
  await page.getByRole('heading', { name: 'Shots' }).waitFor();
  await page.getByLabel('Import media').setInputFiles(files);
  await button('red.png').waitFor();
  assert.equal(await page.evaluate(() => window.__fract.store.getState().source.id), base);
  await page.getByLabel('Move to folder').selectOption('/');
  await page.getByRole('heading', { name: 'Unfiled' }).waitFor();
  await button('Select all').click();
  await page.getByLabel('Move to folder').selectOption('/Shots');
  await page.getByRole('heading', { name: 'Shots' }).waitFor();
  await page.reload();
  await ready();
  await page.getByRole('button', { name: /Shots.*2/ }).click();
  await button('red.png').click();
  await button('Set as base').click();
  await page.waitForFunction(() => window.__fract.store.getState().source.name === 'red.png');
  await button('blue.png').click();
  const original = await doc();
  await button('Mix').click();
  const layers = (await doc()).pipeline.slice(-2);
  assert.ok(layers.every(n => n.shader.kind === 'overlay' && n.shader.mix === 0.5));
  assert.notEqual(layers[0].shader.mediaId, layers[1].shader.mediaId);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await doc(), original);
  await button('Texture').click();
  assert.equal((await doc()).pipeline.at(-1).shader.p.fit, 2);
  await page.keyboard.press('Control+z');
  await page.getByLabel('Frames per image').fill('6');
  await button('Sequence').click();
  const seq = (await doc()).pipeline.at(-1).shader.sequence;
  assert.deepEqual(
    seq.clips.map(c => c.frames),
    [6, 6],
  );
  const result = await page.evaluate(async () => {
    const { store, engine } = window.__fract;
    const { onFrame } = await import('/src/state/runtime.ts');
    const { mediaAt } = await import('/src/state/media.ts');
    const { documentSchema } = await import('/src/state/lookFile.ts');
    const { renderMp4 } = await import('/src/engine/export.ts');
    const { exportLayers } = await import('/src/engine/layers.ts');
    const d = documentSchema.parse(JSON.parse(JSON.stringify(store.getState().doc)));
    const shader = d.pipeline.at(-1).shader;
    const ids = shader.sequence.clips.map(c => c.mediaId);
    const timed = { ...shader, sequence: { ...shader.sequence, start: 3, loop: false } };
    const order = [2, 3, 8, 9, 14, 15].map(f => ids.indexOf(mediaAt(timed, f / 24)));
    const sample = el => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(el, 0, 0, 8, 8);
      return [...ctx.getImageData(4, 4, 1, 1).data].slice(0, 3);
    };
    await exportLayers(d);
    const live = [];
    for (const frame of [5, 6, 12]) {
      engine.seek(frame / 24);
      await new Promise(resolve => {
        const off = onFrame(() => {
          off();
          live.push(sample(engine.canvas));
          resolve();
        });
      });
    }
    const movie = await renderMp4({ seconds: 0.5, fps: 24, maxSide: 128, signal: new AbortController().signal, onProgress() {} });
    const video = document.createElement('video');
    video.src = URL.createObjectURL(movie.blob);
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    const offline = [];
    for (const frame of [5.5, 6.5]) {
      await new Promise(resolve => {
        video.onseeked = resolve;
        video.currentTime = frame / 24;
      });
      offline.push(sample(video));
    }
    URL.revokeObjectURL(video.src);
    return { live, offline, order };
  });
  console.log(result);
  assert.deepEqual(result.order, [-1, 0, 0, 1, 1, -1]);
  for (const [red, blue] of [result.live, result.offline])
    assert.ok(red[0] > 220 && blue[2] > 220 && red[2] < 30 && blue[0] < 30);
  assert.deepEqual(result.live[0], result.live[2]);
  await button('Move later').first().click();
  assert.equal((await doc()).pipeline.at(-1).shader.sequence.clips[0].mediaId, seq.clips[1].mediaId);
  await button('Parallel branches').click();
  await page.locator('[data-flow-root]').waitFor();
  const branches = (await doc()).branches.filter(b => b.pipeline[0]?.shader?.mediaId);
  assert.equal(branches.length, 2);
  const [first, second] = branches;
  await page.evaluate(({ id, pipeline }) => {
    const s = window.__fract.store.getState();
    s.flowSetPos('out:' + id, { x: 20, y: 50 });
    s.modAdd('lfo', pipeline[0].id, 'mix', 0.5);
    s.flowDelete(pipeline[0].id);
  }, first);
  const cleaned = await doc();
  assert.ok(!cleaned.branches.some(b => b.id === first.id));
  assert.deepEqual(cleaned.branches.find(b => b.id === second.id), second);
  assert.ok(!('out:' + first.id in cleaned.layout));
  assert.ok(!cleaned.mods.some(m => m.node === first.pipeline[0].id));
  await page.evaluate(() => window.__fract.store.getState().undo());
  assert.deepEqual((await doc()).branches.find(b => b.id === first.id), first);
  await page.getByTitle('Add Node', { exact: true }).waitFor();
  await page.evaluate(() => window.__fract.store.getState().setLang('ko'));
  await page.getByTitle('노드', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Media library, folders, source branches, Mix, texture, frame timing and export passed');
} finally {
  await browser?.close();
  await server.close();
}
