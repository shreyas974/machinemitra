// What /api/ticket accepts: the facts the phone measured, checked field by field before any model sees them.

import type { Facts, Lang, Ticket } from '../../web/src/core/types';

const isNum = (v: unknown, lo = -1e3, hi = 1e3): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isStr = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const STATUS = ['healthy', 'watch', 'alert'];

export function parseRequest(body: unknown): { facts: Facts; language: Lang } | null {
  if (!body || typeof body !== 'object') return null;
  const { facts: f, language } = body as { facts?: Record<string, unknown>; language?: unknown };
  if (language !== 'en' && language !== 'hi') return null;
  if (!f || typeof f !== 'object') return null;
  const m = f.machine as Record<string, unknown> | undefined;
  if (!m || !isStr(m.name, 40) || !m.name.trim()) return null;
  if (!isNum(f.ratio, 0, 100) || !isNum(f.patternRatio, 0, 100) || !isNum(f.bandRatio, 0, 100) || !isNum(f.overallDb, -200, 200)) return null;
  if (!Array.isArray(f.history) || f.history.length > 10) return null;
  if (!f.history.every((h) => h && isNum(h.ratio, 0, 100) && STATUS.includes(h.status))) return null;
  if (!Array.isArray(f.changes) || f.changes.length > 3) return null;
  if (!f.changes.every((c) => c && Number.isInteger(c.band) && c.band >= 0 && c.band < 16 && isNum(c.changeDb, -200, 200) && isNum(c.z, -1e3, 1e3)
    && (c.direction === 'louder' || c.direction === 'quieter') && isStr(c.label, 40))) return null;
  const facts: Facts = {
    machine: { name: m.name.trim(), type: isStr(m.type, 24) ? m.type : undefined, location: isStr(m.location, 40) ? m.location : '' },
    ratio: f.ratio, patternRatio: f.patternRatio, bandRatio: f.bandRatio, overallDb: f.overallDb,
    history: f.history.map((h) => ({ ratio: h.ratio, status: h.status })),
    changes: f.changes.map((c) => ({ band: c.band, changeDb: c.changeDb, z: c.z, direction: c.direction, label: c.label })),
  };
  return { facts, language };
}

/** A model's reply as a ticket, or null when it is not the expected shape. */
export function parseTicket(text: string): Ticket | null {
  let t: Record<string, unknown>;
  try { t = JSON.parse(text); } catch { return null; }
  const strs = (v: unknown, lo: number, hi: number) => Array.isArray(v) && v.length >= lo && v.length <= hi && v.every((x) => isStr(x, 300));
  if (!t || !isStr(t.machine, 60) || !['watch', 'inspect-soon', 'stop-and-inspect'].includes(t.severity as string) || !['en', 'hi'].includes(t.language as string)) return null;
  if (!isStr(t.summary, 400) || !isStr(t.whatChanged, 400) || !isStr(t.safety, 400) || !strs(t.evidence, 2, 5) || !strs(t.checks, 3, 6)) return null;
  return { machine: t.machine, severity: t.severity, language: t.language, summary: t.summary, evidence: t.evidence, whatChanged: t.whatChanged, checks: t.checks, safety: t.safety } as Ticket;
}
