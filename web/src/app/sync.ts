// Mirrors a signed-in person's records between this device and their Firestore documents (users/{uid}/...).
// Every local change goes through an outbox in IndexedDB first, so a change made offline, or just before the tab
// closes, is sent the next time the app opens. Remote changes are written into the device copy and the screen
// refreshes. Clips (the features of recordings) never leave the device; a model goes up packed as half floats.

import type { DocumentData, QuerySnapshot } from 'firebase/firestore';
import { packModel, unpackModel, type PackedModel } from '../core/codec';
import type { Firebase } from '../shared/session';
import type { Repo, Synced } from './repo';
import { SYNCED } from './repo';

export type SyncState = 'syncing' | 'synced' | 'offline' | 'error';
interface OutboxEntry { key: string; store: Synced; id: string; op: 'put' | 'del'; ts: number }
type Rec = { id: string; updatedAt: number; _s?: number; [k: string]: unknown };

export const deviceLabel = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer');

export class Sync {
  state: SyncState = 'syncing';
  error = '';
  lastSynced = 0;
  private unsubs: (() => void)[] = [];
  private inflight = new Set<string>();
  private ready = new Set<Synced>();
  private listeners = new Set<(s: SyncState) => void>();
  private onNet = () => this.settle();

  constructor(private repo: Repo, private fb: Firebase, private uid: string) {}

  on(fn: (s: SyncState) => void) { this.listeners.add(fn); fn(this.state); return () => this.listeners.delete(fn); }
  private set(s: SyncState, error = '') {
    if (s === this.state && error === this.error) return;
    this.state = s; this.error = error;
    for (const l of this.listeners) l(s);
  }

  async start() {
    const { fsMod: F, db } = this.fb;
    this.repo.hooks = { put: (store, rec) => void this.enqueue(store, rec.id, 'put'), remove: (store, id) => void this.enqueue(store, id, 'del') };
    addEventListener('online', this.onNet); addEventListener('offline', this.onNet);
    this.set(navigator.onLine ? 'syncing' : 'offline');
    F.setDoc(F.doc(db, 'users', this.uid), { updatedAt: Date.now(), lang: await this.repo.lang() }, { merge: true }).catch((e) => this.fail(e));
    for (const store of SYNCED) {
      this.unsubs.push(F.onSnapshot(F.collection(db, 'users', this.uid, store), (snap) => void this.apply(store, snap), (e) => this.fail(e)));
    }
    await this.flush();
  }

  stop() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.repo.hooks = null;
    removeEventListener('online', this.onNet); removeEventListener('offline', this.onNet);
  }

  /** Send everything waiting in the outbox. */
  async flush() {
    const queued = await this.repo.db.all<OutboxEntry>('outbox');
    await Promise.all(queued.map((e) => this.push(e)));
    this.settle();
  }

  private async enqueue(store: Synced, id: string, op: 'put' | 'del') {
    const e: OutboxEntry = { key: `${store}/${id}`, store, id, op, ts: Date.now() + Math.random() / 1000 };
    await this.repo.db.put('outbox', e);
    await this.push(e);
  }

  private async push(e: OutboxEntry): Promise<void> {
    if (this.inflight.has(e.key)) return; // the entry in the outbox is re-read when the one in flight lands
    this.inflight.add(e.key);
    this.settle();
    const { fsMod: F, db } = this.fb;
    try {
      const ref = F.doc(db, 'users', this.uid, e.store, e.id);
      if (e.op === 'del') await F.deleteDoc(ref);
      else {
        const rec = await this.repo.db.get<Rec>(e.store, e.id);
        if (rec) {
          await F.setDoc(ref, this.toCloud(e.store, rec));
          const now = await this.repo.db.get<Rec>(e.store, e.id);
          if (now && now.updatedAt === rec.updatedAt && !now._s) await this.repo.db.put(e.store, { ...now, _s: 1 });
        }
      }
      const cur = await this.repo.db.get<OutboxEntry>('outbox', e.key);
      if (cur && cur.ts === e.ts) await this.repo.db.del('outbox', e.key);
      this.inflight.delete(e.key);
      if (cur && cur.ts !== e.ts) await this.push(cur); // changed again while this one was in flight
      this.lastSynced = Date.now();
    } catch (err) {
      this.inflight.delete(e.key);
      this.fail(err);
    } finally {
      this.settle();
    }
  }

  private async apply(store: Synced, snap: QuerySnapshot<DocumentData>) {
    const db = this.repo.db;
    for (const ch of snap.docChanges()) {
      const d = ch.doc;
      if (d.metadata.hasPendingWrites) continue; // our own write, echoed
      const queued = await db.get<OutboxEntry>('outbox', `${store}/${d.id}`);
      if (queued) continue; // a newer local change wins; it is on its way up
      if (ch.type === 'removed') {
        await db.del(store, d.id);
        if (store === 'machines') for (const c of await db.byMachine<Rec>('clips', d.id)) await db.del('clips', c.id);
        continue;
      }
      const remote = this.fromCloud(store, d.id, d.data());
      if (!remote) continue;
      const local = await db.get<Rec>(store, d.id);
      if (local && local.updatedAt > remote.updatedAt) continue;
      await db.put(store, { ...(local || {}), ...remote, _s: 1 });
    }
    if (!this.ready.has(store)) {
      // first answer for this collection: send what the cloud has never seen, drop what was deleted elsewhere
      this.ready.add(store);
      const remoteIds = new Set(snap.docs.map((d) => d.id));
      for (const rec of await db.all<Rec>(store)) {
        if (remoteIds.has(rec.id) || (await db.get('outbox', `${store}/${rec.id}`))) continue;
        if (rec._s) await db.del(store, rec.id);
        else await this.enqueue(store, rec.id, 'put');
      }
    }
    this.lastSynced = Date.now();
    this.repo.emit(store);
    this.settle();
  }

  private settle() {
    if (!navigator.onLine) return this.set('offline');
    if (this.state === 'error') return;
    this.set(this.inflight.size === 0 && this.ready.size === SYNCED.length ? 'synced' : 'syncing');
  }

  private fail(err: unknown) {
    const code = (err as { code?: string })?.code || '';
    console.warn('sync:', code, err);
    if (code === 'unavailable' || !navigator.onLine) return this.set('offline');
    if (code === 'permission-denied') return this.set('error', 'The cloud refused this change. Verify your email address, then sign in again.');
    if (code === 'resource-exhausted') return this.set('error', 'The cloud is busy. Your changes are kept on this phone and sent later.');
    this.set('error', 'Sync stopped. Your changes are kept on this phone.');
  }

  /** Retry after an error (a button in Settings). */
  async retry() { this.set('syncing'); await this.flush(); }

  private toCloud(store: Synced, rec: Rec): DocumentData {
    const { Bytes } = this.fb.fsMod;
    const { id: _id, _s, ...data } = rec;
    if (store === 'models') {
      const { neural, ...p } = packModel(data.model as Parameters<typeof packModel>[0]);
      // Firestore keeps no lists inside lists: the neural memory goes up as one flat list
      const flatNeural = neural ? { version: neural.version, dim: neural.dim, threshold: neural.threshold, memory: neural.memory.flat() } : undefined;
      return { machineId: rec.id, ...p, memory: Bytes.fromUint8Array(p.memory), ...(flatNeural ? { neural: flatNeural } : {}), updatedAt: rec.updatedAt };
    }
    if (store === 'checks') {
      const { f: _f, emb: _e, spec, ...c } = data;
      return { ...c, ...(spec instanceof Uint8Array ? { spec: Bytes.fromUint8Array(spec) } : {}) };
    }
    return data;
  }

  private fromCloud(store: Synced, id: string, d: DocumentData): Rec | null {
    try {
      if (store === 'models') {
        const model = unpackModel({ ...(d as PackedModel), memory: d.memory.toUint8Array() });
        if (d.neural) {
          const { dim, memory } = d.neural as { dim: number; memory: number[] };
          model.neural = { ...d.neural, memory: Array.from({ length: memory.length / dim }, (_, i) => memory.slice(i * dim, (i + 1) * dim)) };
        }
        const { machineId: _m, updatedAt: _u, ...clean } = model as typeof model & { machineId?: string; updatedAt?: number };
        return { id, machineId: id, model: clean, updatedAt: d.updatedAt };
      }
      if (store === 'checks') return { ...d, id, spec: d.spec ? d.spec.toUint8Array() : undefined } as unknown as Rec;
      return { ...d, id } as Rec;
    } catch (e) {
      console.warn('sync: skipped a record that could not be read', store, id, e);
      return null;
    }
  }

  /** Delete every document of this person in the cloud (account deletion). */
  async deleteCloudData() {
    const { fsMod: F, db } = this.fb;
    this.stop();
    for (const store of SYNCED) {
      const snap = await F.getDocs(F.collection(db, 'users', this.uid, store));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const b = F.writeBatch(db);
        for (const d of snap.docs.slice(i, i + 400)) b.delete(d.ref);
        await b.commit();
      }
    }
    await F.deleteDoc(F.doc(db, 'users', this.uid));
  }
}

/** Move a guest's machines into a newly signed-in account on this device; the sync engine then sends them up. */
export async function adoptGuestData(guest: Repo, account: Repo): Promise<number> {
  const machines = await guest.machines();
  for (const store of ['machines', 'models', 'clips', 'checks', 'tickets'] as const) {
    for (const rec of await guest.db.all<Rec>(store)) {
      const { _s, ...clean } = rec;
      await account.db.put(store, clean);
      if (store !== 'clips') account.hooks?.put(store, clean);
    }
  }
  await guest.wipe();
  account.emit('machines');
  return machines.length;
}
