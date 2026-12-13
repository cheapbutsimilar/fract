import { create } from 'zustand';
import { T } from './i18n';
import { useStore } from './store';
import { configured, supabase } from './supabase';
import * as db from './libraryDb';
import { allNodes } from './graph';
import { mediaIds } from './media';
import type { Doc } from './types';

export type Look = {
  kind: 'look';
  name: string;
  thumbnail: string;
  doc: Doc;
  seconds: number;
};
export type Media = {
  kind: 'media';
  folder?: string;
  importOrder?: number;
  name: string;
  mime: string;
  size: number;
};
interface Stamp {
  id: string;
  modified: number;
  deleted?: boolean;
}
export type Entry = Stamp & (Look | Media);
export type SavedLook = Stamp & Look;
export type SavedMedia = Stamp & Media;

const GUEST = 'guest';
interface Library {
  owner: string;
  email: string;
  items: Entry[];
  status: 'local' | 'syncing' | 'synced' | 'pending' | 'unavailable';
}
export const useLibrary = create<Library>(() => ({ owner: GUEST, email: '', items: [], status: 'local' }));
const state = useLibrary.getState;
const set = useLibrary.setState;
const notify = (message: string) => useStore.getState().notify(T(message));

async function refresh(owner: string) {
  const items = await db.entries(owner);
  if (owner === state().owner) set({ items: items.filter((i) => !i.deleted).sort((a, b) => b.modified - a.modified || (a.kind === 'media' ? a.importOrder ?? 0 : 0) - (b.kind === 'media' ? b.importOrder ?? 0 : 0)) });
}

// 원본은 변경 불가능한 UUID 경로에 저장한다. 이름 변경은 메타데이터만 바꾼다.
const bucket = 'fract-media';
const table = 'fract_library';
async function reconcile(owner: string) {
  const client = await supabase();
  const storage = client.storage.from(bucket);
  const local = new Map((await db.entries(owner)).map((item) => [item.id, item]));
  let failed = false;
  const remote = new Map<string, Entry>();
  for (let start = 0; ; start += 100) {
    const { data, error } = await client
      .from(table)
      .select('id,modified,deleted,payload')
      .eq('owner', owner)
      .order('id')
      .range(start, start + 99);
    if (error) throw error;
    for (const row of data) {
      const stamp = { id: row.id, modified: row.modified, deleted: row.deleted };
      let payload = row.payload;
      if (local.get(row.id)?.modified === row.modified) {
        local.delete(row.id);
        continue;
      }
      if (payload?.kind === 'look' && !row.deleted) {
        const { lookFile } = await import('./lookFile');
        const parsed = lookFile.safeParse(payload);
        if (!parsed.success) {
          local.delete(row.id);
          failed = true;
          continue;
        }
        payload = { ...parsed.data, kind: 'look' };
      }
      remote.set(row.id, { ...payload, ...stamp });
    }
    if (data.length < 100) break;
  }

  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    if (state().owner !== owner) return;
    const here = local.get(id);
    const there = remote.get(id);
    const path = owner + '/' + id;
    try {
      if (there && (there.deleted || !here || there.modified > here.modified)) {
        // 원격 조회 중 로컬에서 수정한 항목을 덮어쓰지 않는다.
        await db.put(owner, there, undefined, { modified: here?.modified });
        continue;
      }
      if (!here) continue;
      const { kind, modified, deleted = false } = here;
      if (kind === 'media' && !deleted && !there) {
        const file = await db.fileFor(owner, id);
        if (!file) throw new Error('Missing file');
        const { error } = await storage.upload(path, file, { upsert: true, contentType: here.mime });
        if (error) throw error;
      }
      if (kind === 'media' && deleted) {
        const { error } = await storage.remove([path]);
        if (error) throw error;
      }
      const payload = deleted ? { kind } : kind === 'look' ? serializeLook(here) : here;
      const { error } = await client.from(table).upsert({ owner, id, modified, deleted, payload });
      if (error) throw error;
    } catch {
      failed = true;
    }
  }
  await refresh(owner);
  if (failed) throw new Error('Sync incomplete');
}

// 로컬 작업은 네트워크를 기다리지 않는다. 동기화 중 발생한 변경은 다음 패스에 포함한다.
let running = false,
  requested = false;
export async function syncLibrary() {
  requested = true;
  if (running) return;
  running = true;
  try {
    while (requested) {
      requested = false;
      const { owner } = state();
      if (owner === GUEST) continue;
      set({ status: 'syncing' });
      try {
        await reconcile(owner);
        if (owner === state().owner) set({ status: 'synced' });
      } catch {
        if (owner === state().owner) set({ status: 'pending' });
      }
    }
  } finally {
    running = false;
  }
}

async function switchOwner(owner: string, email = '') {
  set({ owner, email, items: [], status: 'local' });
  try {
    await refresh(owner);
    if (owner === state().owner) void syncLibrary();
  } catch {
    if (owner === state().owner) set({ status: 'unavailable' });
  }
}

export function startLibrary() {
  void switchOwner(GUEST);
  if (!configured) return;
  let active = true;
  let unsubscribe: (() => void) | undefined;
  void supabase()
    .then((client) => {
      if (!active) return;
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        const owner = session?.user.id ?? GUEST;
        if (owner !== state().owner) void switchOwner(owner, session?.user.email);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    })
    .catch(() => notify('로그인 설정을 확인하세요'));
  const retry = () => void syncLibrary();
  window.addEventListener('online', retry);
  window.addEventListener('focus', retry);
  return () => {
    active = false;
    unsubscribe?.();
    window.removeEventListener('online', retry);
    window.removeEventListener('focus', retry);
  };
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // 일반 HTTP 미리보기에서도 게스트 라이브러리를 쓸 수 있게 한다.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const hex = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export async function saveEntry(value: Look | Media | Entry, file?: Blob, deleted = false, owner = state().owner) {
  const existing = 'id' in value;
  const id = existing ? value.id : newId();
  const modified = Math.max(Date.now(), existing ? value.modified + 1 : 0);
  const entry = { ...value, id, modified, deleted };
  try {
    await db.put(owner, entry, file);
    await refresh(owner);
    void syncLibrary();
    return id;
  } catch {
    notify('저장 공간 또는 브라우저 권한을 확인하세요');
    return null;
  }
}

// One transaction, one library refresh and one sync request per batch.
async function saveMediaBatch(rows: { item: SavedMedia; blob?: Blob }[]) {
  const { owner } = state();
  if (!rows.length) return [];
  try {
    await db.putMany(owner, rows);
    if (owner !== state().owner) return [];
    await refresh(owner);
    void syncLibrary();
    return owner === state().owner ? rows.map(r => r.item) : [];
  } catch {
    notify('저장 공간 또는 브라우저 권한을 확인하세요');
    return [];
  }
}

export function importMedia(files: File[], folder = '') {
  const formats: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/mp4',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac',
  };
  const rows: { item: SavedMedia; blob: File }[] = [];
  const modified = Date.now();
  for (const [importOrder, blob] of files.entries()) {
    const ext = blob.name.split('.').pop()!.toLowerCase();
    const mime = /^(image|video|audio)\//.test(blob.type) ? blob.type : Object.hasOwn(formats, ext) ? formats[ext] : '';
    if (!mime || !blob.size) continue;
    rows.push({ item: { kind: 'media', id: newId(), modified, folder, importOrder, name: blob.name, size: blob.size, mime }, blob });
  }
  if (rows.length < files.length) notify('지원하지 않는 파일 형식입니다 (PNG · JPG · MP4 · WebM · MP3 · WAV)');
  return saveMediaBatch(rows);
}

export function mediaInUse(ids: string[]) {
  const selection = new Set(ids);
  const docs = [useStore.getState().doc, ...state().items.flatMap(i => i.kind === 'look' ? [i.doc] : [])];
  return docs.some(d => [d, ...(d.markers ?? []).map(m => m.look)].some(snapshot =>
    allNodes(snapshot).some(n => mediaIds(n.shader).some(id => selection.has(id)))));
}

export function organizeMedia(items: SavedMedia[], changes: { folder: string } | { deleted: true }) {
  return saveMediaBatch(items.map(item => ({
    item: { ...item, ...changes, modified: Math.max(Date.now(), item.modified + 1) },
  })));
}

export async function mediaFile(item: SavedMedia): Promise<File> {
  const { owner } = state();
  let blob = await db.fileFor(owner, item.id);
  if (!blob && owner !== GUEST) {
    const client = await supabase();
    const { data, error } = await client.storage.from(bucket).download(owner + '/' + item.id);
    if (error) throw error;
    blob = data;
    await db.put(owner, item, blob, { modified: item.modified });
  }
  if (!blob || state().owner !== owner) throw new Error('Unavailable');
  return new File([blob], item.name, { type: item.mime });
}

export function serializeLook({ name, thumbnail, doc, seconds }: Look) {
  return { format: 'fract-look', version: 1, kind: 'look', name, thumbnail, doc, seconds };
}

// 공유 기기에서 다른 사람이 올렸던 파일이 로그인만으로 전송되지 않게 한다.
export async function copyGuestLibrary() {
  const { owner } = state();
  if (owner === GUEST) return;
  for (const item of await db.entries(GUEST)) {
    if (owner !== state().owner) return;
    const blob = item.kind === 'media' ? await db.fileFor(GUEST, item.id) : undefined;
    await db.put(owner, item, blob, {});
  }
  await refresh(owner);
  await syncLibrary();
}
