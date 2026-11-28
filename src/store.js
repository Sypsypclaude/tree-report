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
    r.onerror = () => { dbp = null; rej(r.error || new Error('記録の保存場所を開けませんでした')); };
    r.onblocked = () => { dbp = null; rej(new Error('ほかのタブを閉じてから再度お試しください')); };
  });
  return dbp;
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    let out, err = null;
    try { Promise.resolve(fn(s)).then(v => { out = v; }, e => { err = e; }); }
    catch (e) { err = e; try { t.abort(); } catch {} }
    t.oncomplete = () => res(out);
    t.onerror = () => rej(why(t.error || err));
    t.onabort = () => rej(why(t.error || err));
  });
}

function why(e) {
  if (e instanceof Error && e.message) return e;
  const name = e?.name || '';
  if (name === 'QuotaExceededError') return new Error('iPhoneの空き容量が足りません');
  return new Error('記録を保存できませんでした' + (name ? `（${name}）` : '（プライベートブラウズでは保存できません）'));
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// iOS Safari は Blob をそのまま IndexedDB に入れると失敗することがあるので、バイト列にして保存する
const BIN = ['photo', 'thumb'];
async function pack(rec) {
  const o = { ...rec };
  for (const k of BIN) if (o[k] instanceof Blob) o[k] = { bin: await o[k].arrayBuffer(), type: o[k].type || 'image/jpeg' };
  return o;
}
function unpack(o) {
  if (!o) return o;
  for (const k of BIN) if (o[k] && o[k].bin) o[k] = new Blob([o[k].bin], { type: o[k].type });
  return o;
}

export const putRecord = async rec => { const p = await pack(rec); return tx('readwrite', s => req(s.put(p))); };
export const getRecord = async id => unpack(await tx('readonly', s => req(s.get(id))));
export const deleteRecord = id => tx('readwrite', s => req(s.delete(id)));
export async function listRecords() {
  const all = (await tx('readonly', s => req(s.getAll()))).map(unpack);
  return all.sort((a, b) => (b.takenAt - a.takenAt) || (b.createdAt - a.createdAt));
}

export async function askPersist() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch {}
}

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
