// The app's records and every change to them. The device copy (IndexedDB) is the source of truth for the
// screens; when someone is signed in, each change is also handed to the sync engine, which mirrors it to their
// Firestore documents. Raw audio is never stored: a clip is kept as the numbers the model needs.

import type { ClipFeatures, Explanation, Facts, Lang, Model, Source, Status, Ticket } from '../core/types';
import { Idb, newId, type StoreName } from './idb';

export interface Machine {
  id: string; name: string; type: string; location: string; rpm: string; service: string;
  sample?: boolean; createdAt: number; updatedAt: number; enrolledAt?: number; nClips?: number; hasModel?: boolean;
}
export interface ModelRec { id: string; machineId: string; model: Model; updatedAt: number }
export interface Clip { id: string; machineId: string; ts: number; source: string; f: ClipFeatures; emb?: number[]; updatedAt: number }
export interface Check {
  id: string; machineId: string; ts: number; ratio: number; patternRatio: number; bandRatio: number; neuralRatio?: number; status: Status;
  explanation: Explanation; source: Source; confirmed?: boolean; spec?: Uint8Array; bandZ?: number[]; f?: ClipFeatures; emb?: number[]; updatedAt: number; device?: string;
}
export interface TicketRec { id: string; machineId: string; checkId: string; ts: number; ticket: Ticket; source: string; facts: Facts; done: boolean; ticked: number[]; updatedAt: number }

/** Records that sync to the cloud (clips stay on the device that recorded them). */
export type Synced = 'machines' | 'models' | 'checks' | 'tickets';
export const SYNCED: Synced[] = ['machines', 'models', 'checks', 'tickets'];

export interface SyncHooks { put(store: Synced, rec: { id: string }): void; remove(store: Synced, id: string): void }

type Listener = (store: StoreName) => void;

export class Repo {
  readonly db: Idb;
  hooks: SyncHooks | null = null;
  private listeners = new Set<Listener>();

  constructor(readonly owner: string) { this.db = new Idb(`mm-${owner}`); }

  onChange(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(store: StoreName) { for (const l of this.listeners) l(store); }

  private async save<T extends { id: string; updatedAt: number }>(store: StoreName, rec: T): Promise<T> {
    rec.updatedAt = Date.now();
    await this.db.put(store, rec);
    if (this.hooks && store !== 'clips' && store !== 'settings' && store !== 'outbox') this.hooks.put(store as Synced, rec);
    this.emit(store);
    return rec;
  }
  private async remove(store: StoreName, id: string) {
    await this.db.del(store, id);
    if (this.hooks && (SYNCED as string[]).includes(store)) this.hooks.remove(store as Synced, id);
  }

  // ---- machines and their models
  machines() { return this.db.all<Machine>('machines'); }
  machine(id: string) { return this.db.get<Machine>('machines', id); }
  saveMachine(m: Omit<Machine, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Machine, 'id' | 'createdAt'>>) {
    return this.save<Machine>('machines', { ...m, id: m.id || newId(), createdAt: m.createdAt || Date.now(), updatedAt: 0 });
  }
  async model(machineId: string) { return (await this.db.get<ModelRec>('models', machineId))?.model ?? null; }
  async saveModel(machine: Machine, model: Model) {
    await this.save<ModelRec>('models', { id: machine.id, machineId: machine.id, model, updatedAt: 0 });
    return this.saveMachine({ ...machine, hasModel: true, nClips: model.nClips, enrolledAt: machine.enrolledAt || Date.now() });
  }
  async deleteMachine(id: string) {
    for (const store of ['clips', 'checks', 'tickets'] as const) for (const r of await this.db.byMachine<{ id: string }>(store, id)) await this.remove(store, r.id);
    await this.remove('models', id);
    await this.remove('machines', id);
    this.emit('machines');
  }

  // ---- clips (this device only)
  clips(machineId: string) { return this.db.byMachine<Clip>('clips', machineId); }
  addClip(machineId: string, f: ClipFeatures, source: string, emb?: number[] | null) { return this.save<Clip>('clips', { id: newId(), machineId, ts: Date.now(), source, f, emb: emb ?? undefined, updatedAt: 0 }); }

  // ---- checks
  async checks(machineId: string) { return (await this.db.byMachine<Check>('checks', machineId)).sort((a, b) => a.ts - b.ts); }
  check(id: string) { return this.db.get<Check>('checks', id); }
  allChecks() { return this.db.all<Check>('checks'); }
  saveCheck(c: Omit<Check, 'id' | 'updatedAt'> & { id?: string }) { return this.save<Check>('checks', { ...c, id: c.id || newId(), updatedAt: 0 }); }

  // ---- tickets
  async tickets() { return (await this.db.all<TicketRec>('tickets')).sort((a, b) => b.ts - a.ts); }
  async ticketFor(checkId: string, machineId: string) { return (await this.db.byMachine<TicketRec>('tickets', machineId)).find((t) => t.checkId === checkId) ?? null; }
  saveTicket(t: Omit<TicketRec, 'id' | 'updatedAt'> & { id?: string }) { return this.save<TicketRec>('tickets', { ...t, id: t.id || newId(), updatedAt: 0 }); }

  // ---- settings (this device)
  async setting<T>(key: string, fallback: T): Promise<T> { const r = await this.db.get<{ key: string; value: T }>('settings', key); return r ? r.value : fallback; }
  async setSetting(key: string, value: unknown) { await this.db.put('settings', { key, value }); this.emit('settings'); }
  lang() { return this.setting<Lang>('lang', 'en'); }

  /** Everything on this device for this person, as plain JSON, for "Download my data". */
  async exportAll() {
    const strip = <T extends object>(r: T) => JSON.parse(JSON.stringify(r, (_k, v) => (v instanceof Float32Array || v instanceof Float64Array || v instanceof Uint8Array ? Array.from(v as ArrayLike<number>) : v)));
    const [machines, checks, tickets] = await Promise.all([this.machines(), this.allChecks(), this.tickets()]);
    return { exportedAt: new Date().toISOString(), machines: machines.map(strip), checks: checks.map(({ f: _f, spec: _s, ...c }) => strip(c)), tickets: tickets.map(strip) };
  }

  async wipe() { await this.db.clear(); this.emit('machines'); }
}
