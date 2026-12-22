import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null },
  define: { 'import.meta.env.VITE_SUPABASE_URL': '""', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '""' },
});
await server.listen();
const benchmark = process.env.FRACT_BENCH === '1';
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: benchmark ? ['--enable-gpu'] : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 480, height: 360 } });
  // Studio의 재생 시계와 독립된 프레임을 같은 WebGL2 렌더러에 넣는다.
  await page.route('**/effects.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' }));
  await page.goto(server.resolvedUrls.local[0] + 'effects.html');
  const dir = process.env.FRACT_CARDS;
  const result = await page.evaluate(async ({ saveCards, benchmark }) => {
    const { Renderer } = await import('/src/engine/renderer.ts');
    const { analyze } = await import('/src/engine/quadtree.ts');
    const { Tracker, toGray } = await import('/src/engine/tracker.ts');
    const { trackingParams } = await import('/src/engine/masks.ts');
    const { ZERO_SIGNALS } = await import('/src/engine/mods.ts');
    const { buildLook, LOOKS } = await import('/src/state/presets.ts');
    const { SHADER_DEFS } = await import('/src/state/shaderDefs.ts');
    const kinds = ['magpie', 'afterglow', 'slipstream', 'codeveil', 'opaline', 'tremor', 'risograph', 'linocut', 'slitscan', 'specimen'];
    const r = new Renderer(document.createElement('canvas'), { preserve: !benchmark });
    const img = new Image();
    img.src = '/samples/05-bokeh-bloom.jpg';
    await img.decode();
    let gray, analysis;
    function source(w) {
      const h = w * 3 / 4;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(w / img.width, h / img.height);
      ctx.drawImage(img, (w - img.width * scale) / 2, (h - img.height * scale) / 2, img.width * scale, img.height * scale);
      r.resize(w, h);
      const pixels = ctx.getImageData(0, 0, w, h);
      gray = toGray(pixels);
      analysis = analyze(pixels);
      r.setSource(canvas, w, h, { video: false, ...analysis });
    }
    const frame = {
      time: 1.3, loop: 0.21, bass: 0.6, treble: 0.4, reactGlow: 0.25, reactStretch: 1, reactHud: 0.2,
      cells: [], cellsVersion: 1, tracks: [], split: -1, liveStroke: null, signals: ZERO_SIGNALS,
    };
    function tracksOf(doc) {
      const tracker = new Tracker();
      tracker.prime(tracker.detect(gray, r.w, r.h, trackingParams(doc, analysis)));
      return tracker.visible(doc.hud.maxBlobs);
    }
    function render(doc) {
      const tracks = doc.pipeline[0].shader?.kind === 'specimen' ? tracksOf(doc) : [];
      r.render({ doc, ...frame, tracks });
      if (r.contextLost() || r.gl.getError()) throw Error('WebGL2 오류 ' + doc.pipeline[0].shader?.kind);
    }
    function pixels(doc) {
      render(doc);
      const data = new Uint8Array(r.w * r.h * 4);
      r.gl.readPixels(0, 0, r.w, r.h, r.gl.RGBA, r.gl.UNSIGNED_BYTE, data);
      return data;
    }
    const same = (a, b) => a.every((v, i) => v === b[i]);
    source(192);
    const bypass = buildLook({ nodes: [] });
    let original = pixels(bypass);
    const docs = {};
    let controls = 0;
    for (const kind of kinds) {
      // 계측선은 1px 아래로 가늘어지지 않으므로 굵기 차이가 보이는 크기에서 검사한다.
      if (kind === 'specimen') {
        source(960);
        original = pixels(bypass);
      }
      const doc = buildLook(LOOKS.find(l => l.id === kind) ?? { nodes: [{ shader: kind }] });
      docs[kind] = doc;
      const shader = doc.pipeline[0].shader;
      if (shader.kind !== kind) throw Error(kind + ' 룩 불일치');
      const initial = pixels(doc);
      if (same(initial, original) || !same(initial, pixels(doc))) throw Error(kind + ' 기본 출력 오류');
      const mix = shader.mix;
      shader.mix = 0;
      if (!same(original, pixels(doc))) throw Error(kind + ' Mix 0 오류');
      shader.mix = mix;
      // 각 선택값과 양 끝값이 서로 다른 결과를 내야 한다. 세 번째 잉크는 3도 인쇄에서만 사용한다.
      function check(target, key, values) {
        const saved = target[key];
        const seen = [];
        for (const value of values) {
          target[key] = value;
          const out = pixels(doc);
          if (seen.some(prev => same(prev, out))) throw Error(kind + '.' + key + ' 중복 출력 ' + value);
          if (['streakLength', 'amount', 'coverage'].includes(key) && value === 0 && !same(original, out)) {
            throw Error(kind + '.' + key + ' 0에서 원본이 바뀜');
          }
          seen.push(out);
        }
        target[key] = saved;
        controls++;
      }
      const def = SHADER_DEFS[kind];
      for (const { key, options, min, max } of def.params) {
        check(shader.p, key, options ? options.map((_, i) => i) : [min, max]);
      }
      const inks = shader.p.inks;
      if (kind === 'risograph') shader.p.inks = 1;
      for (const { key } of def.colors) check(shader.c, key, ['#ff00ff', '#00ff00']);
      if (kind === 'risograph') shader.p.inks = inks;
    }
    // Slit-Scan 은 영상에서만 지난 프레임을 읽는다. 검은 화면이 흰색으로 바뀐 직후라면 스캔 끝 쪽 슬릿에는 아직 검은 화면이 남는다.
    const flat = document.createElement('canvas');
    flat.width = 192;
    flat.height = 144;
    const flatCtx = flat.getContext('2d');
    const fill = (color) => {
      flatCtx.fillStyle = color;
      flatCtx.fillRect(0, 0, flat.width, flat.height);
      return flat;
    };
    function scan(video, p) {
      const doc = buildLook({ nodes: [{ shader: 'slitscan', mix: 1, p: { displace: 0, specular: 0, fxMask: 0, ...p } }] });
      doc.autoBalance = false;
      r.resize(flat.width, flat.height);
      r.setSource(fill('#000'), flat.width, flat.height, { ...analyze(flatCtx.getImageData(0, 0, 8, 8)), loLuma: 0, hiLuma: 1, video, hasAlpha: false });
      for (let i = 0; i < 24; i++) {
        if (i === 12) r.updateFrame(fill('#fff'));
        r.render({ ...frame, doc, time: i / 30 });
      }
      if (r.gl.getError()) throw Error('Slit-Scan 영상 경로 WebGL2 오류');
      // 슬릿 사이의 음영을 피하려고 구간 최댓값을 읽는다.
      const zone = (x) => {
        const data = new Uint8Array(16 * 4);
        r.gl.readPixels(x, 72, 16, 1, r.gl.RGBA, r.gl.UNSIGNED_BYTE, data);
        return Math.max(...data.filter((_, i) => i % 4 === 1));
      };
      return [zone(4), zone(172)];
    }
    const video = scan(true, { delay: 1 });
    if (video[0] < 200 || video[1] > 40) throw Error('Slit-Scan 시간 지연 오류 ' + video);
    for (const [name, still] of [['지연 0', scan(true, { delay: 0 })], ['정지 이미지', scan(false, { delay: 1 })]]) {
      if (still.some(v => v < 200)) throw Error('Slit-Scan ' + name + '에서 지난 프레임이 보임 ' + still);
    }
    // Specimen HUD 만 켜면 TrackingHUD 설정과 무관하게 임계값보다 밝은 영역과 그 최고점을 추적한다.
    fill('#202020');
    flatCtx.fillStyle = '#c0c0c0';
    flatCtx.fillRect(40, 30, 60, 50);
    flatCtx.fillStyle = '#fff';
    flatCtx.fillRect(70, 50, 14, 14);
    const heat = flatCtx.getImageData(0, 0, flat.width, flat.height);
    const tracker = new Tracker();
    const specimenDoc = buildLook({ nodes: [{ shader: 'specimen' }] });
    const found = tracker.detect(toGray(heat), flat.width, flat.height, trackingParams(specimenDoc, analyze(heat)));
    const { x, y, w: bw, h: bh, hot } = found[0] ?? {};
    const near = (a, b) => Math.abs(a - b) < 0.05;
    if (found.length !== 1 || !near(x, 40 / 192) || !near(y, 30 / 144) || !near(bw, 60 / 192) || !near(bh, 50 / 144)
      || !near(hot.x, 77 / 192) || !near(hot.y, 57 / 144)) throw Error('Specimen HUD 추적 오류 ' + JSON.stringify(found));
    const cards = {};
    if (saveCards || benchmark) source(480);
    if (saveCards) {
      for (const [kind, doc] of Object.entries(docs)) {
        render(doc);
        cards[kind] = r.canvas.toDataURL('image/webp', 0.94);
      }
    }
    // 실시간 측정에는 readPixels나 캔버스 보존을 사용하지 않는다. 장치에 따라 달라지므로 CI 합격 조건에서 제외한다.
    const timings = {};
    let renderer;
    if (benchmark) {
      document.body.style.margin = '0';
      r.canvas.style.display = 'block';
      document.body.appendChild(r.canvas);
      const ext = r.gl.getExtension('WEBGL_debug_renderer_info');
      renderer = r.gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : r.gl.RENDERER);
      const tick = () => new Promise(requestAnimationFrame);
      for (const [name, doc] of Object.entries({ bypass, ...docs })) {
        const durations = [];
        const tracks = name === 'specimen' ? tracksOf(doc) : [];
        let prev = await tick();
        for (let i = -20; i < 90; i++) {
          r.render({ ...frame, doc, tracks, time: prev / 1000, loop: (prev % 8000) / 8000 });
          const now = await tick();
          if (i >= 0) durations.push(now - prev);
          prev = now;
        }
        if (r.contextLost() || r.gl.getError()) throw Error(name + ' 벤치마크 실패');
        durations.sort((a, b) => a - b);
        const fps = 1000 * durations.length / durations.reduce((a, b) => a + b, 0);
        timings[name] = { fps: +fps.toFixed(1), p95_ms: +durations[Math.ceil(0.95 * durations.length) - 1].toFixed(1) };
      }
    }
    r.dispose();
    return { cards, controls, renderer, timings };
  }, { saveCards: !!dir, benchmark });
  if (benchmark) {
    console.log(result.renderer, '480×360');
    console.table(result.timings);
  }
  if (dir) {
    mkdirSync(dir, { recursive: true });
    for (const [kind, url] of Object.entries(result.cards)) {
      writeFileSync(join(dir, kind + '.webp'), Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  console.log('WebGL2 효과 10종 · 슬릿 시간 지연 · 열점 추적 · Mix · 파라미터 ' + result.controls + '개 픽셀 검사 통과');
} finally {
  await browser?.close();
  await server.close();
}
