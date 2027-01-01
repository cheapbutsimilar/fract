import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': '""',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
  },
});
await server.listen();
const url = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Renamed' : undefined));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const mine = () => page.getByRole('tab', { name: /My Looks/ }).click();
  await page.goto(url);
  await button('ENTER. — enter the studio').click();
  await button('Sign In').waitFor();
  await button('Sign In').click();
  for (const provider of ['Google', 'Apple', 'GitHub', 'X (Twitter)', 'Facebook', 'Password', 'Magic Link']) {
    assert.equal(await page.getByRole('dialog').getByText(provider, { exact: true }).count(), 1);
  }
  await button('Continue as guest').click();
  await page.waitForFunction(async () => (await import('/src/state/store.ts')).useStore.getState().source);
  assert.equal(await page.evaluate(async () => (await import('/src/engine/engine.ts')).engine.error), null);

  // ── 첫 화면: 06-monitor-garden + 열화상 Magpie(Chamfer 연결선) ──
  const entry = await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const s = useStore.getState();
    const shader = s.doc.pipeline.find((n) => n.shader);
    return {
      file: s.source?.name,
      lookId: s.lookId,
      chain: s.doc.pipeline.map((n) => `${n.type}:${n.enabled}`),
      shader: shader?.shader && { kind: shader.shader.kind, mix: shader.shader.mix, p: shader.shader.p, c: shader.shader.c },
    };
  });
  assert.deepEqual(entry, {
    file: '06-monitor-garden.jpg',
    lookId: 'thermal-magpie',
    chain: ['shader:true', 'stretch:false', 'typo:false', 'hud:false'],
    shader: {
      kind: 'magpie',
      mix: 0.8,
      p: { count: 5, boxSize: 0.21, magnify: 3.4, shuffle: 53, mode: 3, connectors: 0, linkStyle: 2, lineWidth: 2, readout: 0 },
      c: { lineColor: '#f0f4ff' },
    },
  });
  // 아래 추적·편집 검사는 TrackingHUD 가 켜진 룩과 인물 사진에서 진행한다
  await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const { engine } = await import('/src/engine/engine.ts');
    await engine.loadUrl('./samples/05-bokeh-bloom.jpg', '05-bokeh-bloom.jpg', {});
    useStore.getState().applyLook('tracking-ascii');
  });
  await page.evaluate(async () => (await import('/src/state/store.ts')).useStore.getState().ui({ playing: false, zoom: 0.25 }));

  // ── 정지 화면 트래킹: 표시용 HUD 값은 재검출하지 않고, 검출 값은 되돌리면 같은 박스로 돌아온다 ──
  const still = await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const { engine } = await import('/src/engine/engine.ts');
    const { onFrame } = await import('/src/state/runtime.ts');
    const { defaultShader } = await import('/src/state/shaderDefs.ts');
    const { doc, past, future, lastEdit } = useStore.getState();
    const { tracker } = engine;
    let detects = 0;
    tracker.detect = (...args) => (detects++, Object.getPrototypeOf(tracker).detect.apply(tracker, args));
    const frame = () => new Promise((resolve) => {
      const off = onFrame(() => {
        off();
        resolve();
      });
    });
    const boxes = () => JSON.stringify(tracker.visible(24).map((t) => [t.id, t.tx, t.ty, t.tw, t.th, t.conf]));
    const apply = async (edit) => {
      detects = 0;
      edit();
      await frame();
      return { detects, boxes: boxes() };
    };
    const hud = (p) => apply(() => useStore.getState().setHud(p));
    const display = async () => {
      const seen = [];
      for (const lineWidth of [0.5, 0.7, 1, 1.2, 1.5, 1.7, 2, 2.2, 2.5, 3]) seen.push(await hud({ lineWidth }));
      for (const p of [{ color: '#ff0000' }, { glow: 1.4 }, { textScale: 2 }, { shape: 'rect' }, { link: 'none' }, { showId: false }, { showCoords: false }, { showConf: false }, { smoothing: 0.1 }]) seen.push(await hud(p));
      return { detects: seen.reduce((n, r) => n + r.detects, 0), boxes: [...new Set(seen.map((r) => r.boxes))] };
    };
    await frame();
    const initial = boxes();
    const shown = await display();
    const inputs = {};
    for (const [key, value] of Object.entries({ mode: 'edge', threshold: 0.5, invert: true, minArea: 2, maxBlobs: 1 })) {
      const changed = await hud({ [key]: value });
      const back = await hud({ [key]: doc.hud[key] });
      inputs[key] = { detects: [changed.detects, back.detects], back: back.boxes === initial };
    }
    // Specimen HUD 만 켜면 이 노드의 임계값이 검출 입력이 된다
    const node = { id: 'specimen-still', type: 'shader', enabled: true, shader: defaultShader('specimen') };
    await apply(() => useStore.setState({ doc: { ...doc, pipeline: [node] } }));
    const specimen = { initial: boxes(), shown: await display() };
    specimen.threshold = (await apply(() => useStore.getState().setShaderParam(node.id, 'threshold', 0.8))).detects;
    delete tracker.detect;
    useStore.setState({ doc, past, future, lastEdit });
    await frame();
    return { initial, shown, inputs, specimen, restored: boxes() };
  });
  assert.ok(JSON.parse(still.initial).length > 0);
  assert.deepEqual(still.shown, { detects: 0, boxes: [still.initial] });
  for (const [key, r] of Object.entries(still.inputs)) assert.deepEqual(r, { detects: [1, 1], back: true }, key);
  assert.ok(JSON.parse(still.specimen.initial).length > 0);
  assert.deepEqual(still.specimen.shown, { detects: 0, boxes: [still.specimen.initial] });
  assert.equal(still.specimen.threshold, 1);
  assert.equal(still.restored, still.initial);
  console.log('정지 화면 트래킹: 표시용 HUD 값 재검출 없음 · 검출 값 왕복 통과');

  await button('Media Library').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button('+ Upload').click()]);
  await chooser.setFiles(['public/samples/v1-drift-tokyo.mp4', 'public/samples/thumbs/01-pink-field.jpg']);
  await page.getByText('01-pink-field.jpg', { exact: true }).first().waitFor();
  await page.getByRole('dialog').getByText('01-pink-field.jpg').click();
  await page.getByRole('navigation', { name: 'Primary actions' }).getByText('Audio / Motion').click();

  // ── 오디오 패널: 기본값 · 프레임 표시 · 휠 룩 전환 · 마커 트랙 · 리사이즈 · 방향키 ──
  const reactive = await page.evaluate(async () => (await import('/src/state/store.ts')).useStore.getState().doc.reactive);
  assert.deepEqual(
    { lfoShape: reactive.lfoShape, loopSec: reactive.loopSec, steps: reactive.steps, glow: reactive.glow, stretch: reactive.stretch },
    { lfoShape: 'sine', loopSec: 8, steps: 4, glow: { src: 'level', amount: 1 }, stretch: { src: 'treble', amount: 0.73 } },
  );
  assert.equal(await page.getByRole('radio', { name: 'Sine Wave' }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('radio', { name: '4', exact: true }).getAttribute('aria-checked'), 'true');
  assert.equal(await page.getByRole('spinbutton', { name: 'Kinetic Loop Length value' }).inputValue(), '8.0s');
  assert.equal(await page.getByRole('spinbutton', { name: 'Stretch Strength value' }).inputValue(), '73%');

  // 상단 가운데 현재 / 끝 프레임 (Export FPS 기준)
  const frames = await page.evaluate(async () => {
    const { engine } = await import('/src/engine/engine.ts');
    const { runtime } = await import('/src/state/runtime.ts');
    const { useStore } = await import('/src/state/store.ts');
    engine.seek(2);
    const fps = useStore.getState().exp.fps;
    const want = `${Math.round(runtime.time * fps)} / ${Math.round(runtime.duration * fps)}`;
    const read = () => document.querySelector('[data-fract-frames]')?.textContent?.trim();
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (read() === want) break;
    }
    return { got: read(), want, fps };
  });
  assert.equal(frames.fps, 60);
  assert.equal(frames.got, frames.want);
  assert.equal(frames.got.split(' / ')[0], '120');

  // 룩 드롭다운: 열지 않고 휠 업/다운으로 이전·다음 룩
  const lookSelect = page.getByLabel('Marker look');
  assert.equal(await lookSelect.inputValue(), '');
  await lookSelect.hover();
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(80);
  assert.equal(await lookSelect.inputValue(), 'thermal-magpie');
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(80);
  assert.equal(await lookSelect.inputValue(), '');

  // 마커 전용 트랙: 스크러버 밖에 그려지고, 끌어서 위치를 옮긴다
  await page.getByLabel('Marker time (seconds)').fill('4');
  await button('+ Marker').click();
  const lane = page.locator('[data-marker-track]');
  const laneBox = await lane.boundingBox();
  const duration = await page.evaluate(async () => (await import('/src/state/runtime.ts')).runtime.duration);
  const tick = page.locator('[data-marker-at="4"]');
  const tickBox = await tick.boundingBox();
  await page.mouse.move(tickBox.x + tickBox.width / 2, tickBox.y + tickBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(laneBox.x + (5.2 / duration) * laneBox.width, tickBox.y + tickBox.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const moved = await page.evaluate(async () => (await import('/src/state/store.ts')).useStore.getState().doc.markers.map((m) => m.at));
  assert.equal(moved.length, 1);
  assert.ok(Math.abs(moved[0] - 5.2) < 0.1, `드래그한 마커 ${moved[0]}`);
  assert.equal(await page.getByLabel('Timeline scrub').locator('[data-marker-at]').count(), 0);
  assert.equal(await page.locator('[data-marker-track] [data-marker-at]').count(), 1);
  // 이어지는 검사(마커 JSON)를 위해 임시 마커를 지운다
  await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    useStore.getState().mutate((d) => ({ ...d, markers: d.markers.filter((m) => m.at < 3) }), { fresh: true });
  });

  // 패널 높이 · 좌우 폭 드래그(+저장, 더블클릭 기본값)
  const panel = page.locator('section[aria-label="Audio / Motion"]');
  const panelSize = () =>
    panel.evaluate((el) => ({
      panel: Math.round(el.getBoundingClientRect().height),
      body: el.querySelector('[data-timeline-body]').clientHeight,
      left: Math.round(el.querySelector('[data-timeline-col="left"]').getBoundingClientRect().width),
      right: Math.round(el.querySelector('[data-timeline-col="right"]').getBoundingClientRect().width),
    }));
  const before = await panelSize();
  assert.deepEqual(before, { panel: 375, body: 306, left: 210, right: 240 });
  const dragHandle = async (name, dx, dy) => {
    const box = await page.locator(`[data-timeline-resize="${name}"]`).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  await dragHandle('height', 0, -70);
  const tall = await panelSize();
  assert.ok(Math.abs(tall.body - (before.body + 70)) <= 1, `높이 ${tall.body}`);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('fract.timeline.height'))), tall.body);
  await dragHandle('left', 60, 0);
  const wideLeft = await panelSize();
  assert.ok(Math.abs(wideLeft.left - (before.left + 60)) <= 1, `좌 ${wideLeft.left}`);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('fract.timeline.left'))), wideLeft.left);
  await dragHandle('right', -30, 0);
  const wideRight = await panelSize();
  assert.ok(Math.abs(wideRight.right - (before.right + 30)) <= 1, `우 ${wideRight.right}`);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('fract.timeline.right'))), wideRight.right);
  for (const name of ['height', 'left', 'right']) await page.locator(`[data-timeline-resize="${name}"]`).dblclick();
  await page.waitForTimeout(200);
  assert.deepEqual(await panelSize(), before);
  assert.deepEqual(
    await page.evaluate(() => [
      Number(localStorage.getItem('fract.timeline.height')),
      Number(localStorage.getItem('fract.timeline.left')),
      Number(localStorage.getItem('fract.timeline.right')),
    ]),
    [306, 210, 240],
  );

  // 방향키 1프레임 · Shift 5프레임 (입력칸에 포커스가 있으면 그쪽 키 동작 유지)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  const time = () => page.evaluate(async () => (await import('/src/state/runtime.ts')).runtime.time);
  await page.evaluate(async () => (await import('/src/engine/engine.ts')).engine.seek(1));
  const base = await time();
  await page.keyboard.press('ArrowRight');
  assert.ok(Math.abs((await time()) - (base + 1 / 60)) < 1e-6, '→ 1프레임');
  await page.keyboard.press('Shift+ArrowRight');
  assert.ok(Math.abs((await time()) - (base + 6 / 60)) < 1e-6, 'Shift+→ 5프레임');
  await page.keyboard.press('ArrowLeft');
  assert.ok(Math.abs((await time()) - (base + 5 / 60)) < 1e-6, '← 1프레임');
  await page.getByLabel('Marker time (seconds)').focus();
  const guarded = await time();
  await page.keyboard.press('ArrowRight');
  assert.equal(await time(), guarded);
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  console.log('오디오 기본값 · 프레임 표시 · 휠 룩 · 마커 트랙 드래그 · 패널 리사이즈 · 방향키 통과');

  const marker = async (time, id) => {
    await page.getByLabel('Marker look').selectOption(id);
    await page.getByLabel('Marker time (seconds)').fill(String(time));
    await button('+ Marker').click();
  };
  await marker(2, 'duo-pop');
  await marker(0, 'tracker-mono');
  await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const s = useStore.getState();
    const node = s.flowAdd({ type: 'shader', kind: 'bloom' }, { pos: { x: 123, y: 456 } });
    s.flowDisconnect(node);
    s.flowAddBranch();
    s.modAdd('bass', node, 'mix', 0.2);
  });
  // ── Looks 상단 `+ 룩 저장`: 탭을 옮기거나 이름을 치지 않고 바로 My Looks 에 쌓인다 ──
  await button('+ Save Look').click();
  await page.getByRole('button', { name: 'Custom Look #1 Apply' }).waitFor();
  assert.equal(await page.getByTestId('look-count').textContent(), '1');
  const quick = await page.evaluate(async () => {
    const { useLibrary } = await import('/src/state/library.ts');
    const item = useLibrary.getState().items.find((i) => i.kind === 'look');
    return { name: item?.name, thumb: item?.thumbnail?.length ?? 0, fx: item?.doc.pipeline.find((n) => n.shader)?.shader?.kind };
  });
  assert.equal(quick.name, 'Custom Look #1');
  assert.equal(quick.fx, 'ascii');
  assert.ok(quick.thumb > 3000, '원클릭 저장에 실시간 썸네일이 들어간다');
  await button('Delete').click();
  await page.getByRole('button', { name: 'Custom Look #1 Apply' }).waitFor({ state: 'detached' });
  await mine();
  await page.getByLabel('Look name').fill('Test');
  await button('Save Look').click();
  await button('Duplicate').click();
  await button('Test copy Apply').waitFor();
  await button('Rename').first().click();
  await button('Renamed Apply').waitFor();
  await button('Delete').first().click();
  await button('Renamed Apply').waitFor({ state: 'detached' });
  await button('Overwrite').click();
  if (process.env.FRACT_SCREENSHOT) await page.screenshot({ path: process.env.FRACT_SCREENSHOT });
  const [download] = await Promise.all([page.waitForEvent('download'), button('Export JSON').click()]);
  const path = await download.path();
  const file = JSON.parse(await (await import('node:fs/promises')).readFile(path, 'utf8'));
  assert.deepEqual(
    file.doc.markers.map((m) => m.at),
    [0, 2],
  );
  assert.equal(file.doc.mods.length, 1);
  assert.equal(file.doc.branches.length, 1);
  assert.equal(file.doc.loose.length, 1);
  assert.ok(file.thumbnail.length > 3000);
  await button('Delete').click();
  await button('Duplicate').waitFor({ state: 'detached' });
  await page.locator('input[accept*="json"]').setInputFiles(path);
  await button('Duplicate').waitFor();
  await page.reload();
  await page.waitForFunction(async () => (await import('/src/state/store.ts')).useStore.getState().source);
  // 게스트 새로고침은 저장본 없이 첫 화면(열화상 Magpie)으로 돌아온다
  await page.waitForFunction(async () => (await import('/src/state/store.ts')).useStore.getState().source?.name);
  assert.deepEqual(
    await page.evaluate(async () => {
      const s = (await import('/src/state/store.ts')).useStore.getState();
      return { lookId: s.lookId, file: s.source?.name, past: s.past.length };
    }),
    { lookId: 'thermal-magpie', file: '06-monitor-garden.jpg', past: 0 },
  );
  await mine();
  await page.getByRole('button', { name: /Test.*Apply/ }).click();
  const restored = await page.evaluate(async () => (await import('/src/state/store.ts')).useStore.getState().doc);
  assert.deepEqual(restored, file.doc);
  await button('Media Library').click();
  assert.equal(await page.getByRole('dialog').getByText('v1-drift-tokyo.mp4').count(), 1);
  await page.getByRole('dialog').getByText('01-pink-field.jpg').click();
  await page.waitForFunction(async () => (await import('/src/state/store.ts')).useStore.getState().source?.kind === 'image');
  console.log('게스트 편집, 미디어, My Looks CRUD, JSON, 새로고침 통과');

  const result = await page.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const { engine } = await import('/src/engine/engine.ts');
    const { onFrame, runtime } = await import('/src/state/runtime.ts');
    const { renderMp4 } = await import('/src/engine/export.ts');
    const { buildLook, LOOKS, defaultHud } = await import('/src/state/presets.ts');
    const { SAMPLES, INSPIRE_PAIRS } = await import('/src/state/presets.ts');
    const { lookFile } = await import('/src/state/lookFile.ts');
    const { SHADER_ORDER, SHADER_DEFS, defaultShader } = await import('/src/state/shaderDefs.ts');
    const { putMarker } = await import('/src/state/markers.ts');
    const { Tracker, toGray } = await import('/src/engine/tracker.ts');
    const { analyze } = await import('/src/engine/quadtree.ts');
    const { drawHud, hudToSvg } = await import('/src/engine/hud.ts');
    const { serializeLook } = await import('/src/state/library.ts');
    const thumb = 'data:image/jpeg;base64,AAAA';
    for (const spec of LOOKS) {
      const doc = buildLook(spec);
      lookFile.parse(serializeLook({ doc, name: spec.name, thumbnail: thumb, seconds: 6 }));
    }
    // Inspire 큐레이션: 샘플 38개가 모두 짝지어지고, 룩 id 가 실제로 있고, 이웃한 단계가 같은 룩으로 반복되지 않는다
    const lookIds = new Set(LOOKS.map((l) => l.id));
    if (INSPIRE_PAIRS.length !== SAMPLES.length) throw Error('inspire pairs ' + INSPIRE_PAIRS.length);
    if (new Set(INSPIRE_PAIRS.map((p) => p.file)).size !== SAMPLES.length) throw Error('inspire duplicate media');
    for (const s of SAMPLES) if (!INSPIRE_PAIRS.some((p) => p.file === s.file)) throw Error('inspire unpaired ' + s.file);
    for (const p of INSPIRE_PAIRS) if (!lookIds.has(p.look)) throw Error('inspire look ' + p.look);
    for (let i = 1; i < INSPIRE_PAIRS.length; i++) {
      if (INSPIRE_PAIRS[i].look === INSPIRE_PAIRS[i - 1].look) throw Error('inspire repeat ' + INSPIRE_PAIRS[i].look);
    }
    const entry = SAMPLES.find((s) => s.file === INSPIRE_PAIRS[0].file);
    if (entry?.kind !== 'video') throw Error('inspire entry ' + INSPIRE_PAIRS[0].file);
    // 기본 Effect Mask: 질감 계열은 Luma Range, 색보정·전체 프레임 계열은 Off
    for (const k of ['disco', 'ascii', 'halftone', 'dither', 'mosaic', 'lego', 'glitch', 'pixelsort', 'chroma', 'bloom']) {
      const p = defaultShader(k).p;
      if (p.fxMask !== 1 || p.fxMax !== 1 || !(p.fxMin >= 0.1 && p.fxMin <= 0.4)) throw Error('mask ' + k + ' ' + p.fxMin);
    }
    for (const k of ['exposure', 'levels', 'hueSat', 'grade', 'duotone', 'pentone', 'threshold', 'thermal', 'acid', 'crt', 'transform', 'blurGrain', 'feedback', 'displace', 'blend', 'overlay', 'kaleido', 'sketch', 'chrome', 'mosh', 'rim', 'shadow', 'dualbit', 'glass']) {
      if (defaultShader(k).p.fxMask) throw Error('mask should be off ' + k);
    }
    const disco = defaultShader('disco').p;
    if (disco.fxMin !== 0.3 || disco.fxMax !== 1 || disco.fxFeather !== 0.1) throw Error('disco mask ' + disco.fxMin);
    const reeded = buildLook(LOOKS.find((l) => l.id === 'reeded-glass')).pipeline.find((n) => n.shader).shader;
    if (reeded.p.fxMask !== 1) throw Error('reeded mask');
    if (!SHADER_ORDER.every((k) => defaultShader(k).mix < 1)) throw Error('mix');
    // Alphanum 자료: 문자셋 6종 + 암부 컷오프가 켜져 있어도 어두운 셈을 검은 판으로 덮지 않는다
    const charset = SHADER_DEFS.ascii.params.find((p) => p.key === 'charset');
    if (charset.options.length !== 6 || charset.options[5] !== 'Alphanum') throw Error('ascii charset');
    const { tr } = await import('/src/state/i18n.ts');
    if (tr('Alphanum', 'ko') !== '영숫자' || tr('Black Cutoff', 'ko') !== '암부 컷오프') throw Error('ko label');
    const { ascii: asciiFx } = await import('/src/fx/ascii.ts');
    // 컸오프는 원본 휘도로 판단하고(자동 레벨과 무관), 셈을 비울 때 종이(검은 판) 대신 원본을 남긴다
    if (!asciiFx.source.main.includes('raw < u_threshold')) throw Error('cutoff guard');
    if (!asciiFx.source.main.includes("o = vec4(base, 1.0);\n    return;")) throw Error('cutoff leaves source');
    if (!asciiFx.source.main.includes('if (spaced && on < 0.5)')) throw Error('spaced empty leaves source');
    for (const key of ['threshold', 'padding', 'noiseAmt', 'noiseSpeed']) {
      if (!asciiFx.def.params.some((p) => p.key === key)) throw Error('ascii param ' + key);
    }

    const sampleFrame = engine.sample(160);
    const subjects = new Tracker().detect(toGray(sampleFrame), sampleFrame.width, sampleFrame.height, defaultHud());
    if (!subjects.some(b => b.x < 0.53 && b.x + b.w > 0.53 && b.y < 0.66 && b.y + b.h > 0.66 && b.w < 0.4)) {
      throw Error('01-pink-field 피사체 검출 실패 ' + JSON.stringify(subjects));
    }
    const tracker = new Tracker();
    const pixels = (x, base = 20) => {
      const g = new Uint8Array(10000).fill(base);
      for (let y = 30; y < 60; y++) g.fill(230, y * 100 + x, y * 100 + x + 24);
      return g;
    };
    const detect = (g, mode) => tracker.detect(g, 100, 100, { ...defaultHud(), mode });
    const corners = detect(pixels(40), 'feature');
    if (corners.length !== 4) throw Error('corners ' + corners.length);
    for (const x of [40, 41, 42]) {
      tracker.update(detect(pixels(x), 'feature'));
      tracker.step(1 / 30, 0.6);
    }
    if (tracker.visible(4).length !== 4) throw Error('corner lock');
    if (!hudToSvg(500, 500, tracker.visible(4), defaultHud()).includes(' V')) throw Error('link');
    // 선 두께는 1px 보다 가는 구간(작은 프리뷰·SVG)에서도 값마다 달라야 한다
    const hudCtx = Object.assign(document.createElement('canvas'), { width: 480, height: 270 }).getContext('2d', { willReadFrequently: true });
    for (const shape of ['rect', 'lframe', 'cross', 'ellipse', 'reticle']) {
      const seen = new Set();
      const widths = [0.5, 1, 1.5, 2, 2.5, 5];
      for (const lineWidth of widths) {
        const p = { ...defaultHud(), shape, lineWidth };
        drawHud(hudCtx, 480, 270, tracker.visible(4), p, 0, 0);
        seen.add(hudCtx.getImageData(0, 0, 480, 270).data.join());
        seen.add(hudToSvg(480, 270, tracker.visible(4), p));
      }
      if (seen.size !== widths.length * 2) throw Error('TrackingHUD 선 두께 중복 출력 ' + shape);
    }
    for (const x of [30, 31, 32, 33, 34]) {
      tracker.update(detect(pixels(x), 'subject'));
      tracker.step(1 / 30, 0.6);
    }
    tracker.update([]);
    if (tracker.visible(4).length !== 1 || tracker.visible(4)[0].id !== 1) throw Error('hysteresis');
    detect(new Uint8Array(10000).fill(30), 'motion');
    if (detect(new Uint8Array(10000).fill(130), 'motion').length) throw Error('exposure drift');
    if (!detect(pixels(42, 130), 'motion').length) throw Error('motion');
    const moving = new Tracker();
    for (const x of [10, 12, 14, 16, 18, 20]) {
      moving.update(moving.detect(pixels(x), 100, 100, { ...defaultHud(), mode: 'motion' }));
      moving.step(1 / 30, 0.6);
    }
    if (moving.visible(4).length !== 1 || moving.visible(4)[0].w < 0.2) throw Error('motion lock');
    const profile = (v) => {
      const img = new ImageData(10, 10);
      img.data.fill(v);
      for (let i = 3; i < 400; i += 4) img.data[i] = 255;
      return analyze(img).balance;
    };
    if (!(profile(15).shadow > profile(240).shadow && profile(240).highlight > profile(15).highlight)) throw Error('balance');

    const solid = (c) => buildLook({ nodes: [{ shader: 'duotone', mix: 1, c: { shadow: c, mid: c, high: c } }] });
    const s = useStore.getState();
    s.ui({ playing: false });
    s.mutate((d) => putMarker(putMarker({ ...d, markers: [] }, 0, 'Red', solid('#ff0000')), 0.25, 'Blue', solid('#0000ff')));
    const sample = (el) => {
      const c = document.createElement('canvas');
      c.width = 8;
      c.height = 8;
      const ctx = c.getContext('2d');
      ctx.drawImage(el, 0, 0, 8, 8);
      return [...ctx.getImageData(4, 4, 1, 1).data].slice(0, 3);
    };
    const live = [];
    for (const t of [0.249, 0.25, 0]) {
      engine.seek(t);
      await new Promise((resolve) => {
        const off = onFrame(() => {
          off();
          live.push(sample(engine.canvas));
          resolve();
        });
      });
    }
    const movie = await renderMp4({
      seconds: 0.5,
      fps: 24,
      maxSide: 192,
      signal: new AbortController().signal,
      onProgress() {},
    });
    const video = document.createElement('video');
    video.src = URL.createObjectURL(movie.blob);
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(Error('decode'));
    });
    const offline = [];
    for (const t of [5.5 / 24, 6.5 / 24]) {
      await new Promise((resolve) => {
        video.onseeked = resolve;
        video.currentTime = t;
      });
      offline.push(sample(video));
    }
    URL.revokeObjectURL(video.src);

    return { looks: LOOKS.length, effects: SHADER_ORDER.length, live, offline, frames: movie.frames };
  });
  console.log(result);
  assert.equal(result.frames, 12);
  for (const [a, b] of [result.live, result.offline]) {
    assert.ok(a[0] > 160 && a[2] < 100 && b[2] > 160 && b[0] < 100);
  }
  await button('Media Library').click();
  const [audioPicker] = await Promise.all([page.waitForEvent('filechooser'), button('+ Upload').click()]);
  const wav = Buffer.alloc(44 + 16000);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(16000, 40);
  await audioPicker.setFiles({ name: 'silent.wav', mimeType: 'audio/wav', buffer: wav });
  await page.getByRole('dialog').getByText('silent.wav').click();
  await page.getByRole('tab', { name: 'Flow', exact: true }).click();
  await page.locator('[data-node-id="output"]').waitFor({ state: 'attached' });
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
