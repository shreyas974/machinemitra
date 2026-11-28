// IndexedDB storage, all on this device: machines, the features of their healthy clips, checks and tickets.
// Raw audio is never stored; a clip is kept only as the numbers the model needs.

const DB = 'machinemitra', VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('machines', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('clips', { keyPath: 'id', autoIncrement: true }).createIndex('machine', 'machineId');
      db.createObjectStore('checks', { keyPath: 'id', autoIncrement: true }).createIndex('machine', 'machineId');
      db.createObjectStore('tickets', { keyPath: 'id', autoIncrement: true }).createIndex('machine', 'machineId');
      db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const put = (store, value) => tx(store, 'readwrite', (s) => req2p(s.put(value)));
export const get = (store, id) => tx(store, 'readonly', (s) => req2p(s.get(id)));
export const del = (store, id) => tx(store, 'readwrite', (s) => req2p(s.delete(id)));
export const all = (store) => tx(store, 'readonly', (s) => req2p(s.getAll()));
export const byMachine = (store, machineId) => tx(store, 'readonly', (s) => req2p(s.index('machine').getAll(machineId)));

export async function deleteMachine(id) {
  for (const store of ['clips', 'checks', 'tickets']) {
    const rows = await byMachine(store, id);
    for (const r of rows) await del(store, r.id);
  }
  await del('machines', id);
}

export async function clearAll() {
  const db = await open();
  await new Promise((resolve, reject) => {
    const t = db.transaction(['machines', 'clips', 'checks', 'tickets', 'settings'], 'readwrite');
    for (const n of ['machines', 'clips', 'checks', 'tickets', 'settings']) t.objectStore(n).clear();
    t.oncomplete = resolve; t.onerror = () => reject(t.error);
  });
}

export async function setting(key, fallback) { const r = await get('settings', key); return r ? r.value : fallback; }
export const setSetting = (key, value) => put('settings', { key, value });
