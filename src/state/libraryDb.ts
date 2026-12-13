import type { Entry } from './library';

let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('fract-library', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('items');
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

// 목록 조회는 원본 Blob을 메모리에 올리지 않는다. 파일과 메타데이터는 같은 트랜잭션에서 변경한다.
function read<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function entries(owner: string): Promise<Entry[]> {
  const db = await database();
  const range = IDBKeyRange.bound([owner, ''], [owner, '\uffff']);
  return read(db.transaction('items').objectStore('items').getAll(range));
}

export async function fileFor(owner: string, id: string): Promise<Blob | undefined> {
  const db = await database();
  return read(db.transaction('files').objectStore('files').get([owner, id]));
}

// 네트워크 응답이 늦게 도착하면 같은 트랜잭션에서 읽은 버전과 대조한다.
export async function put(owner: string, item: Entry, blob?: Blob, guard?: { modified?: number }) {
  return putMany(owner, [{ item, blob }], guard);
}

export async function putMany(owner: string, rows: { item: Entry; blob?: Blob }[], guard?: { modified?: number }) {
  const db = await database();
  const tx = db.transaction(['items', 'files'], 'readwrite');
  const store = tx.objectStore('items');
  const files = tx.objectStore('files');
  for (const { item, blob } of rows) {
    const key = [owner, item.id];
    const write = () => {
      if (item.deleted) {
        files.delete(key);
        if (owner === 'guest') store.delete(key);
        else store.put({ id: item.id, kind: item.kind, modified: item.modified, deleted: true }, key);
      } else {
        store.put(item, key);
        if (blob) files.put(blob, key);
      }
    };
    if (guard) {
      const current = store.get(key);
      current.onsuccess = () => {
        if (current.result?.modified === guard.modified) write();
      };
    } else write();
  }
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
