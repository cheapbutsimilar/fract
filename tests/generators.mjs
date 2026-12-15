// Real WebGL2 and WebCodecs smoke test. Set FRACT_CAPTURES to keep the rendered examples.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, watch: null },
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
  page.setDefaultTimeout(90000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' || /GL_INVALID|WebGL: INVALID/.test(m.text())) {
      errors.push(m.text());
      console.error(m.text());
    }
  });
  await page.addInitScript(() => sessionStorage.setItem('fract.entered', '1'));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__fract?.store.getState().source?.name === 'v4-prism-burst.mp4');
  await page.evaluate(() => {
    const { engine, store } = window.__fract;
    store.getState().ui({ playing: false, zoom: .25, tab: 'shader', leftOpen: true });
    engine.suspended = true;
  });
  await page.getByRole('tab', { name: /Generator/ }).click();
  await page.getByRole('button', { name: 'Particle Morph', exact: true }).first().click();
  const shape = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><path fill="black" d="M80 4L156 156H4Z"/></svg>';
  await page.getByLabel('Upload silhouette').setInputFiles({
    name: 'triangle.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(shape),
  });
  await page.waitForFunction(() => window.__fract.store.getState().doc.pipeline[0]?.shader?.mediaId);
  const { stats, captures } = await page.evaluate(async () => {
    const { engine, store } = window.__fract;
    const { Renderer } = await import('/src/engine/renderer.ts');
    const { defaultShader } = await import('/src/state/shaderDefs.ts');
    const { buildLook, LOOKS } = await import('/src/state/presets.ts');
    const { ZERO_SIGNALS } = await import('/src/engine/mods.ts');
    const { exportLayers } = await import('/src/engine/layers.ts');
    const { searchCatalog } = await import('/src/ui/flow/nodeCatalog.ts');
    const { lookFile } = await import('/src/state/lookFile.ts');
    const { serializeLook } = await import('/src/state/library.ts');
    const uploaded = structuredClone(store.getState().doc);
    await exportLayers(uploaded);
    await document.fonts.ready;
    const stats = {}, captures = {};
    const check = (condition, label) => { if (!condition) throw new Error(label); };
    check(searchCatalog('generator').flatMap(g => g.entries).length === 3, 'Flow Generator category');
    const r = new Renderer(document.createElement('canvas'), { preserve: true });
    const gl = r.gl;
    const draw = (doc, time, signals = ZERO_SIGNALS) => {
      r.render({ ...engine.lastFrame, doc, time, loop: time/8, signals, tracks: [], cells: [],
        split: -1, bypass: false, bass: 0, treble: 0, reactGlow: 0, reactHud: 0, liveStroke: null });
      const px = new Uint8Array(r.w*r.h*4);
      gl.readPixels(0, 0, r.w, r.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      check(gl.getError() === gl.NO_ERROR, 'WebGL error');
      return px;
    };
    const save = name => { captures[name] = r.canvas.toDataURL().split(',')[1]; };
    const diff = (a,b) => a.reduce((sum,v,i) => sum+Math.abs(v-b[i]),0)/(a.length*.75);
    const look = id => buildLook(LOOKS.find(l => l.id === id));
    const effect = (kind, p = {}) => ({ type: 'shader', id: kind, enabled: true, shader: defaultShader(kind, { p }) });
    try {
      r.resize(768, 432);
      for (const id of ['gen-mesh','gen-particles','gen-type']) {
        const doc = look(id);
        const a = draw(doc, .4);
        const b = draw(doc, 2.9);
        const delta = diff(a,b);
        check(delta > 1, id + ' motion ' + delta);
        check(diff(a,draw(doc,.4)) === 0, id + ' seek');
        stats[id] = delta.toFixed(2);
        draw(doc, id === 'gen-particles' ? .45 : 2.9);
        save(id);
      }
      const glyphs = look('gen-particles');
      Object.assign(glyphs.pipeline[0].shader.p, { timing: 1, progress: 1, count: 10000, turbulence: 0 });
      const letters = draw(glyphs, 0);
      save('particle-text');
      glyphs.pipeline[0].shader.text = 'B';
      check(diff(letters, draw(glyphs, 0)) > 1, 'particle text update');
      const particles = uploaded.pipeline[0].shader;
      particles.p = { ...particles.p, timing: 1, progress: 1, count: 40000, turbulence: 0 };
      check(particles.p.to === 3, 'upload target');
      const triangle = draw(uploaded,0);
      save('silhouette');
      const bright = (x,y) => triangle[(y*r.w+x)*4] > 50;
      let upper = 0, lower = 0;
      for (let y=0; y<r.h; y++) for (let x=0; x<r.w; x++) {
        if (bright(x,y)) y < r.h/2 ? lower++ : upper++;
      }
      check(lower > upper*2 && upper > 100, 'oriented alpha silhouette ' + [lower,upper]);
      const type = look('gen-type');
      const title = type.pipeline[0];
      title.shader.text = 'NEW\nFrontiers';
      title.shader.p.timing = 1;
      type.mods = [{ id: 'test', node: title.id, key: 'progress', src: 'lfo', amount: 1 }];
      check(diff(draw(type,1),draw(type,1,{ ...ZERO_SIGNALS, lfo: 1 })) > 10, 'wired progress');
      const file = serializeLook({ doc: type, name: 'Headline', thumbnail: 'data:image/jpeg;base64,AAAA', seconds: 6 });
      check(JSON.stringify(lookFile.parse(file)).includes('Frontiers'), 'text round trip');

      // Five tone bands. At 720p, 24px cells occupy exactly 16 pixels horizontally.
      const src = document.createElement('canvas');
      src.width = 960; src.height = 720;
      const ctx = src.getContext('2d');
      [12, 78, 128, 166, 241].forEach((value,i) => {
        ctx.fillStyle = `rgb(${value},${value},${value})`;
        ctx.fillRect(192*i,0,192,720);
      });
      r.resize(960,720);
      r.setSource(src,960,720,{ video: false,hasAlpha: false, balance: { retain: .6, shadow: .2, highlight: .2 } });
      const ascii = look('sparse-alphanum');
      const s = ascii.pipeline[0].shader;
      Object.assign(s.p,{ cell: 24, padding: .25, threshold: .2, noiseAmt: .88, noiseSpeed: 0,
        autolevel: 0, contrast: 1, gamma: 1, bright: 0 });
      const image = draw(ascii,0);
      save('alphanum');
      check(diff(image,draw(ascii,4)) === 0, 'frozen noise');
      const masks = new Set();
      const countCells = pixels => {
        const cells = new Set();
        for (let y=0; y<720; y++) for (let x=0; x<960; x++) {
          const j = (y*960+x)*4;
          if (pixels[j] === 4 && pixels[j+1] === 5 && pixels[j+2] === 7) continue;
          check(x >= 192, 'cutoff left ink in the dark band');
          check(x%16 >= 3 && x%16 < 13, 'insufficient horizontal margin');
          const fy = ((y+.5)*3/64)%1;
          check(fy > .15 && fy < .85, 'insufficient vertical margin');
          if (x < 576) cells.add(Math.floor(x/16)+60*Math.floor((y+.5)*3/64));
        }
        return cells.size;
      };
      const sparse = countCells(image);
      for (let row=0; row<33; row+=3) for (let x=576; x<768; x+=16) {
        let bits = '';
        for (let y=row*64/3; y<row*64/3+21; y++) for (let j=0; j<16; j++) {
          bits += Number(image[(y*960+x+j)*4] > 50);
        }
        if (bits.includes('1')) masks.add(bits);
      }
      check(masks.size >= 6, 'too few glyphs on flat gray');
      s.p.noiseSpeed = 3;
      check(diff(image,draw(ascii,1)) > 1, 'animated noise');
      s.p.noiseAmt = 0;
      const dense = countCells(draw(ascii,1));
      stats.ascii = { sparse, dense, glyphs: masks.size };
      check(sparse > 0 && sparse < dense*.7, 'stochastic dropout');

      r.resize(480, 360);
      const mesh = look('gen-mesh');
      const base = mesh.pipeline[0];
      base.shader.p.palette = 1;
      const coral = draw(mesh, 1);
      save('coral');
      base.shader.p.palette = 2;
      const slate = draw(mesh, 1);
      check(slate.every((v,i) => i%4 !== 0 || (v === slate[i+1] && v === slate[i+2])), 'slate is monochrome');
      check(diff(coral, slate) > 10, 'mesh palettes');
      base.shader.p.palette = 3;
      mesh.mods = [{ id: 'audio', node: base.id, key: 'warp', src: 'bass', amount: .5 }];
      check(diff(draw(mesh,1), draw(mesh,1,{ ...ZERO_SIGNALS, bass: 1 })) > 2, 'audio warp');
      const stack = look('gen-mesh');
      stack.pipeline.push(effect('glass'),effect('feedback'),effect('bloom'),effect('halftone'),
        { id:'tracking',type:'hud',enabled:true });
      stack.branches.push({ id:'layer', name:'Layer', pipeline:[effect('gen-type'),effect('ascii')],
        blend:{ mode:'screen', opacity:.4 } });
      const composite = draw(stack,1);
      draw(stack,1+1/60);
      r.clearHistory();
      check(diff(composite,draw(stack,1)) === 0, 'repeat composite');
      stack.branches = [];
      r.clearHistory();
      check(diff(composite,draw(stack,1)) > 1, 'branch contribution');
    } finally { r.dispose(); }
    return { stats, captures };
  });
  console.log(stats);
  if (process.env.FRACT_CAPTURES) {
    await mkdir(process.env.FRACT_CAPTURES, { recursive: true });
    for (const [name, b64] of Object.entries(captures)) {
      await writeFile(process.env.FRACT_CAPTURES+'/'+name+'.png', Buffer.from(b64,'base64'));
    }
  }
  const exported = await page.evaluate(async () => {
    const { engine, store, runtime } = window.__fract;
    const { exportImage, exportSvg, renderMp4 } = await import('/src/engine/export.ts');
    const { buildLook } = await import('/src/state/presets.ts');
    const still = document.createElement('canvas');
    still.width = 480; still.height = 270;
    const image = await new Promise(resolve => still.toBlob(resolve));
    await engine.loadFile(new File([image], 'canvas.png', { type: 'image/png' }));
    store.getState().mutate(() => buildLook({ nodes: [
      { shader: 'gen-mesh', p: { palette: 2 } },
      { shader: 'ascii', mix: 1, p: { colorMode: 1, charset: 5, cell: 32, noiseAmt: .53, noiseSpeed: 4,
        threshold: .1, padding: .2, fxMask: 0, bright: 0, pulse: 0 } },
    ] }));
    runtime.time = 1.125;
    // Capture the real download blobs and compare lossless pixel payloads.
    const blobs = [];
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => { blobs.push(blob); return create(blob); };
    try {
      await exportImage('png',1);
      await exportSvg();
    } finally { URL.createObjectURL = create; }
    const png = blobs.find(b => b.type === 'image/png');
    const svg = await blobs.find(b => b.type === 'image/svg+xml').text();
    const raster = await fetch(svg.match(/href="(data:image\/png;[^"]+)"/)[1]).then(r => r.blob());
    const sample = async blob => {
      const img = await createImageBitmap(blob);
      const ctx = still.getContext('2d');
      ctx.drawImage(img,0,0);
      img.close();
      return ctx.getImageData(0,0,480,270).data;
    };
    const a = await sample(png), b = await sample(raster);
    const equal = a.every((value,i) => value === b[i]) && a.some((value,i) => i%4===0 && value > 200);
    const movie = await renderMp4({ seconds: .2, fps: 60, maxSide: 320,
      signal: new AbortController().signal, onProgress() {} });
    const video = document.createElement('video');
    video.src = create(movie.blob);
    await new Promise((resolve,reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(Error('MP4 decode'));
    });
    const duration = video.duration;
    URL.revokeObjectURL(video.src);
    return { equal, frames: movie.frames, fps: movie.fps, duration };
  });
  console.log(exported);
  assert.ok(exported.equal && Math.abs(exported.duration-.2) < .02);
  assert.equal(exported.frames,12);
  assert.equal(exported.fps,60);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
