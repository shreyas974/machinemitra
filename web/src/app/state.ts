// What every screen shares: the current person's records, their account and sync, and the API's abilities.

import type { TicketApi } from '../core/agent';
import type { Account } from '../shared/session';
import { idToken } from '../shared/session';
import type { Recorder } from './recorder';
import { Repo } from './repo';
import type { Sync } from './sync';

export interface Ctx {
  view: HTMLElement;
  repo: Repo;
  account: Account | null;
  sync: Sync | null;
  api: TicketApi | null;
  recorder: Recorder | null;
  render: () => Promise<void>;
}

export const ctx: Ctx = {
  view: document.getElementById('view') as HTMLElement,
  repo: new Repo('guest'),
  account: null,
  sync: null,
  api: null,
  recorder: null,
  render: async () => {},
};

export const go = (hash: string) => { if (location.hash === hash) void ctx.render(); else location.hash = hash; };

/** The MachineMitra API on this host: whether its LLM ticket writer is on. Absent on a static copy of the app. */
export async function detectApi(): Promise<TicketApi | null> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store', headers: { accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return null;
    const j = await res.json() as { service?: string; llm?: boolean; model?: string };
    return j?.service === 'machinemitra' ? { llm: !!j.llm, model: j.model, token: idToken } : null;
  } catch { return null; }
}

/** The width a chart may take inside a card of the current view. */
export const chartWidth = (half: boolean) => {
  const w = ctx.view.clientWidth - 40 - 2;
  return Math.max(280, Math.round(half && ctx.view.clientWidth >= 760 ? (w - 16) / 2 - 40 : w - 40));
};
