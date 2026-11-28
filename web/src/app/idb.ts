// IndexedDB, one database per person on this device: "mm-guest" without an account, "mm-<uid>" for each
// account, so two people sharing a phone never see each other's machines. Records are keyed by random ids, so
// records made on different phones never collide when they meet in the cloud.

export const STORES = ['machines', 'models', 'clips', 'checks', 'tickets', 'settings', 'outbox'] as const;
export type StoreName = (typeof STORES)[number];
const BY_MACHINE: StoreName[] = ['clips', 'checks', 'tickets'];

export class Idb {
  private dbp: Promise<IDBDatabase>;

  constructor(readonly name: string) {
    this.dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) {
          const os = db.createObjectStore(s, { keyPath: s === 'settings' || s === 'outbox' ? 'key' : 'id' });
          if (BY_MACHINE.includes(s)) os.createIndex('machine', 'machineId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('Close MachineMitra in your other tabs, then reload.'));
    });
  }

  private async run<T>(store: StoreName | StoreName[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
    const db = await this.dbp;
    return new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const r = fn(t);
      t.oncomplete = () => resolve(r ? r.result : (undefined as T));
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  put<T>(store: StoreName, value: T): Promise<IDBValidKey> { return this.run(store, 'readwrite', (t) => t.objectStore(store).put(value)); }
  get<T>(store: StoreName, key: string): Promise<T | undefined> { return this.run<T | undefined>(store, 'readonly', (t) => t.objectStore(store).get(key)); }
  del(store: StoreName, key: string): Promise<undefined> { return this.run(store, 'readwrite', (t) => t.objectStore(store).delete(key)); }
  all<T>(store: StoreName): Promise<T[]> { return this.run<T[]>(store, 'readonly', (t) => t.objectStore(store).getAll()); }
  byMachine<T>(store: StoreName, machineId: string): Promise<T[]> { return this.run<T[]>(store, 'readonly', (t) => t.objectStore(store).index('machine').getAll(machineId)); }
  clear(stores: readonly StoreName[] = STORES): Promise<undefined> { return this.run([...stores], 'readwrite', (t) => { for (const s of stores) t.objectStore(s).clear(); }); }
  async close() { (await this.dbp).close(); }
}

export const newId = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).replace(/-/g, '').slice(0, 20);
