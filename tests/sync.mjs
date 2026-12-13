// 실제 계정이나 키를 쓰지 않고 Supabase SDK의 Auth, REST, Storage 요청을 가로챈다.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const endpoint = 'https://fract-test.supabase.co';
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(endpoint),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '"mock-key"',
  },
});
await server.listen();
const rows = new Map();
const id = 'b7906d74-b7bf-46a1-9ad0-77c9cbee0523';
let uploads = 0,
  deletes = 0,
  offline = false;
const user = { id, email: 'test@example.org', role: 'authenticated' };
async function service(route) {
  const request = route.request();
  const { pathname } = new URL(request.url());
  const method = request.method();
  if (pathname === '/auth/v1/token')
    return route.fulfill({
      json: {
        access_token: 'mock-token',
        refresh_token: 'mock-refresh',
        expires_in: 3600,
        token_type: 'bearer',
        user,
      },
    });
  if (pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
  if (pathname === '/rest/v1/fract_library') {
    if (offline) return route.fulfill({ status: 403, json: { message: 'offline' } });
    if (method === 'GET') return route.fulfill({ json: [...rows.values()] });
    const row = request.postDataJSON();
    assert.equal(row.owner, id);
    rows.set(row.id, row);
    return route.fulfill({ status: 201, json: [] });
  }
  if (pathname.startsWith('/storage/v1/object/fract-media')) {
    if (method === 'DELETE') {
      deletes++;
      return route.fulfill({ json: [] });
    }
    assert.ok(pathname.includes(id));
    if (method === 'GET') return route.fulfill({ body: 'audio', contentType: 'audio/wav' });
    uploads++;
    return route.fulfill({ json: { Key: pathname } });
  }
  throw new Error(method + ' ' + pathname);
}
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  });
  async function device() {
    const page = await browser.newPage();
    page.on('pageerror', console.error);
    await page.route(endpoint + '/**', service);
    const url = server.resolvedUrls.local[0];
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto(url);
    await page.evaluate(async () => {
      const lib = await import('/src/state/library.ts');
      const { supabase } = await import('/src/state/supabase.ts');
      lib.startLibrary();
      const client = await supabase();
      const { error } = await client.auth.signInWithPassword({ email: 'test@example.org', password: 'mock' });
      if (error) throw error;
    });
    await wait(page, 'synced');
    return page;
  }
  function wait(page, status) {
    return page.evaluate(async (target) => {
      const { useLibrary } = await import('/src/state/library.ts');
      if (useLibrary.getState().status === target) return;
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error(target + ' timed out: ' + useLibrary.getState().status)), 8000);
        const off = useLibrary.subscribe(({ status }) => {
          if (status === target) {
            clearTimeout(timeout);
            off();
            resolve();
          }
        });
      });
    }, status);
  }
  const a = await device();
  const saves = await a.evaluate(async () => {
    const { useStore } = await import('/src/state/store.ts');
    const { startPersistence, loadSavedDoc } = await import('/src/state/persist.ts');
    for (const [owner, seed] of [['first', 12], ['guest', 34], ['second', 56]]) {
      const stop = startPersistence(useStore.subscribe, useStore.getState, owner);
      useStore.getState().setStretch({ seed });
      stop();
    }
    return ['first', 'guest', 'second'].map((owner) => loadSavedDoc(owner)?.stretch.seed ?? null);
  });
  assert.deepEqual(saves, [12, null, 56]);
  // 2.6 이전 단일 키(fract.v2.doc)는 로그인 계정으로 1회만 이전되고, 게스트·다른 계정으로는 새지 않는다.
  const legacy = await a.evaluate(async () => {
    const { loadSavedDoc } = await import('/src/state/persist.ts');
    const { defaultDoc } = await import('/src/state/presets.ts');
    for (const k of ['fract.v2.doc.first', 'fract.v2.doc.second', 'fract.v2.doc.guest', 'fract.v2.doc'])
      localStorage.removeItem(k);
    const base = defaultDoc();
    localStorage.setItem(
      'fract.v2.doc',
      JSON.stringify({ v: 2, t: 1, doc: { ...base, stretch: { ...base.stretch, seed: 77 } } }),
    );
    const guest = loadSavedDoc('guest')?.stretch.seed ?? null;
    const first = loadSavedDoc('first')?.stretch.seed ?? null;
    const left = localStorage.getItem('fract.v2.doc');
    const second = loadSavedDoc('second')?.stretch.seed ?? null;
    const own = localStorage.getItem('fract.v2.doc.first') !== null;
    return { guest, first, left, second, own };
  });
  assert.deepEqual(legacy, { guest: null, first: 77, left: null, second: null, own: true });
  offline = true;
  await a.evaluate(async () => {
    const { saveEntry } = await import('/src/state/library.ts');
    const { defaultDoc } = await import('/src/state/presets.ts');
    await saveEntry({ kind: 'media', name: 'a.wav', size: 5, mime: 'audio/wav' }, new Blob(['audio']));
    await saveEntry({ kind: 'look', name: 'Test', doc: defaultDoc(), seconds: 6, thumbnail: 'data:image/jpeg;base64,AAAA' });
  });
  await wait(a, 'pending');
  assert.equal(rows.size, 0);
  offline = false;
  await a.evaluate(() => window.dispatchEvent(new Event('online')));
  await wait(a, 'synced');
  assert.equal(uploads, 1);
  assert.equal(rows.size, 2);
  const b = await device();
  const data = await b.evaluate(async () => {
    const { useLibrary, mediaFile, saveEntry } = await import('/src/state/library.ts');
    const { items } = useLibrary.getState();
    const media = items.find((i) => i.kind === 'media');
    const file = await mediaFile(media);
    await saveEntry(media, undefined, true);
    return { count: items.length, text: await file.text() };
  });
  assert.deepEqual(data, { count: 2, text: 'audio' });
  await wait(b, 'synced');
  assert.equal(deletes, 1);
  await a.evaluate(() => window.dispatchEvent(new Event('focus')));
  await wait(a, 'synced');
  assert.equal(await a.evaluate(async () => (await import('/src/state/library.ts')).useLibrary.getState().items.length), 1);
  await a.evaluate(async () => {
    const client = await (await import('/src/state/supabase.ts')).supabase();
    await client.auth.signOut({ scope: 'local' });
  });
  assert.deepEqual(await a.evaluate(async () => (await import('/src/state/library.ts')).useLibrary.getState().items), []);
  console.log('모의 Supabase 로그인, 오프라인 복구, 기기 간 룩 및 미디어 동기화, 삭제, 로그아웃 통과');
} finally {
  await browser?.close();
  await server.close();
}
