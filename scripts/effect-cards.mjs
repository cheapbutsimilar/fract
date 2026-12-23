// Rebuild the cached 2x cards from FRACT's own samples and WebGL passes.
// Use a clean, temporary browser profile so the overlay never touches a user's library.
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage();
  // Load just the modules below, without starting the studio's animation loop.
  const url = server.resolvedUrls.local[0];
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(url);
  const cards = await page.evaluate(async () => {
    const { Renderer } = await import('/src/engine/renderer.ts');
    const { analyze, buildCells } = await import('/src/engine/quadtree.ts');
    const { Tracker, toGray } = await import('/src/engine/tracker.ts');
    const { trackingParams } = await import('/src/engine/masks.ts');
    const { ZERO_SIGNALS } = await import('/src/engine/mods.ts');
    const { buildLook } = await import('/src/state/presets.ts');
    const { SHADER_ORDER } = await import('/src/state/shaderDefs.ts');
    const { startLayers, exportLayers } = await import('/src/engine/layers.ts');
    const { useStore } = await import('/src/state/store.ts');
    const { importMedia } = await import('/src/state/library.ts');
    const stop = startLayers();
    const overlay = await (await fetch('./samples/23-rainbow-tower.jpg')).blob();
    const [media] = await importMedia([new File([overlay], 'tower.jpg', { type: overlay.type })]);
    const source = new Image();
    source.src = './samples/27-pink-halo.jpg';
    await source.decode();
    const canvas = document.createElement('canvas');
    const w = canvas.width = 288;
    const h = canvas.height = 216;
    const ctx = canvas.getContext('2d');
    const scale = Math.max(w / source.width, h / source.height);
    ctx.drawImage(source, (w - source.width * scale) / 2, (h - source.height * scale) / 2, source.width * scale, source.height * scale);
    const pixels = ctx.getImageData(0, 0, w, h);
    const analysis = analyze(pixels);
    const tracker = new Tracker();
    const renderer = new Renderer(document.createElement('canvas'), { preserve: true });
    renderer.resize(w, h);
    renderer.setSource(canvas, w, h, { ...analysis, video: false });
    // Representative settings for neutral adjustments, static inputs and small-scale detail.
    const settings = {
      transform: { scale: 0.46, rotation: 24 }, feedback: { scale: 0.92, rotation: 5, hue: 12 },
      hueSat: { hue: 125 }, exposure: { ev: 1.3 }, levels: { curve: 0.8, gamma: 0.65 },
      overlay: { mode: 2 }, blurGrain: { radius: 13 }, glitch: { freq: 0.8 }, ascii: { cell: 24 },
      slitscan: { slits: 34, displace: 0.6 }, specimen: { ticks: 48, weight: 5 }, magpie: { lineWidth: 5 },
    };
    const result = {};
    for (const kind of [...SHADER_ORDER, 'stretch', 'typo', 'hud']) {
      const node = SHADER_ORDER.includes(kind) ? { shader: kind, mix: 1, p: settings[kind] } : kind;
      const doc = buildLook({ nodes: [node] });
      if (kind === 'hud') doc.hud.lineWidth = 5;
      if (kind === 'overlay') {
        doc.pipeline[0].shader.mediaId = media.id;
        useStore.setState({ doc });
        await exportLayers(doc);
      }
      tracker.prime(tracker.detect(toGray(pixels), w, h, trackingParams(doc, analysis)));
      const frame = {
        doc, cells: buildCells(analysis, doc.stretch, w / h), cellsVersion: 1,
        tracks: tracker.visible(doc.hud.maxBlobs), signals: ZERO_SIGNALS, split: -1, liveStroke: null,
        time: 1.3, loop: 0.21, bass: 0.6, treble: 0.4, reactGlow: 0.25, reactStretch: 1, reactHud: 0.2,
      };
      renderer.clearHistory();
      const frames = ['feedback', 'thermal', 'mosh'].includes(kind) ? 10 : 1;
      for (let i = 0; i < frames; i++) renderer.render({ ...frame, time: frame.time + i / 30 });
      if (renderer.contextLost() || renderer.gl.getError()) throw Error('Render failed for ' + kind);
      result[kind] = renderer.canvas.toDataURL('image/webp', 0.9).split(',')[1];
    }
    renderer.dispose();
    stop();
    return result;
  });
  await mkdir('public/effects', { recursive: true });
  for (const [kind, data] of Object.entries(cards)) await writeFile(`public/effects/${kind}.webp`, Buffer.from(data, 'base64'));
  console.log('Rendered %d effect cards', Object.keys(cards).length);
} finally {
  await browser?.close();
  await server.close();
}
