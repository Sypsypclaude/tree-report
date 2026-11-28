// 記録を iPhone の中（IndexedDB）に保存する（R6）。外部へは送らない。
const DB = 'tree-report', STORE = 'records', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const s = r.result.createObjectStore(STORE, { keyPath: 'id' });
      s.createIndex('takenAt', 'takenAt');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('保存できませんでした'));
  });
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const putRecord = rec => tx('readwrite', s => req(s.put(rec)));
export const getRecord = id => tx('readonly', s => req(s.get(id)));
export const deleteRecord = id => tx('readwrite', s => req(s.delete(id)));
export async function listRecords() {
  const all = await tx('readonly', s => req(s.getAll()));
  return all.sort((a, b) => (b.takenAt - a.takenAt) || (b.createdAt - a.createdAt));
}

export async function askPersist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
