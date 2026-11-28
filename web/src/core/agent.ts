// The maintenance agent, as mm/agent.py: gathers the facts (score history, spectrum change, machine profile),
// writes a ticket that cites them, and checks guardrails in code. Without a server it uses the rule-based writer;
// when the MachineMitra API answers, it may ask the API's LLM instead, and the same guardrails decide.

import { bandLabel } from './dsp.js';
import type { Facts, Lang, Severity, Status, Ticket } from './types';

export const SEVERITY: Record<Lang, Record<Severity, string>> = {
  en: { watch: 'Keep watching', 'inspect-soon': 'Inspect soon', 'stop-and-inspect': 'Stop and inspect' },
  hi: { watch: 'नज़र रखें', 'inspect-soon': 'जल्द जाँच करें', 'stop-and-inspect': 'मशीन रोककर जाँच करें' },
};

type Range = 'low' | 'mid' | 'high';
interface Strings {
  summary: (n: string, r: string) => string;
  evScore: (s: string, r: string) => string;
  evBand: (b: string, d: string, db: string, z: string) => string;
  evHist: (n: number, m: number) => string;
  changed: (b: string, d: string, db: string) => string;
  louder: string; quieter: string;
  generic: string[];
  checks: Record<Range, string>;
  safety: string;
}

const T: Record<Lang, Strings> = {
  en: {
    summary: (n, r) => `${n}: the sound has moved away from its healthy pattern (${r}× the alert line).`,
    evScore: (s, r) => `Score ${s} against an alert line of 1.00 (${r}× the line).`,
    evBand: (b, d, db, z) => `${b}: ${d} by ${db} dB (${z}× its normal spread).`,
    evHist: (n, m) => `${n} of the last ${m} checks were over the line.`,
    changed: (b, d, db) => `Biggest change: ${b} is ${d} by ${db} dB.`,
    louder: 'louder', quieter: 'quieter',
    generic: ['Record again from the same spot to confirm the change.', 'Look for loose bolts, guards or covers.', 'Check the lubrication level and schedule.'],
    checks: {
      low: 'Check blades or rotor for dirt or damage, and the mounting bolts and alignment.',
      mid: 'Check belts, pulleys and gears for wear, slip or loose parts.',
      high: 'Check bearing temperature with a thermometer, and the lubrication; look for rubbing.',
    },
    safety: 'Stop the machine and isolate power before any inspection. Never touch moving parts.',
  },
  hi: {
    summary: (n, r) => `${n}: आवाज़ अपने सामान्य पैटर्न से हट गई है (अलर्ट सीमा का ${r} गुना)।`,
    evScore: (s, r) => `स्कोर ${s}, अलर्ट सीमा 1.00 (${r} गुना)।`,
    evBand: (b, d, db, z) => `${b}: आवाज़ ${db} dB ${d} (सामान्य उतार-चढ़ाव का ${z} गुना)।`,
    evHist: (n, m) => `पिछली ${m} जाँचों में से ${n} सीमा से ऊपर थीं।`,
    changed: (b, d, db) => `सबसे बड़ा बदलाव: ${b} में आवाज़ ${db} dB ${d}।`,
    louder: 'बढ़ी', quieter: 'घटी',
    generic: ['उसी जगह से दोबारा रिकॉर्ड करके बदलाव की पुष्टि करें।', 'ढीले बोल्ट, गार्ड या कवर देखें।', 'लुब्रिकेशन का स्तर और शेड्यूल जाँचें।'],
    checks: {
      low: 'ब्लेड या रोटर पर गंदगी या नुकसान, और माउंटिंग बोल्ट व अलाइनमेंट जाँचें।',
      mid: 'बेल्ट, पुली और गियर में घिसाव, फिसलन या ढीले हिस्से जाँचें।',
      high: 'थर्मामीटर से बेयरिंग का तापमान और लुब्रिकेशन जाँचें; कहीं रगड़ तो नहीं, देखें।',
    },
    safety: 'जाँच से पहले मशीन बंद करें और बिजली अलग करें। चलते पुर्ज़ों को कभी न छुएँ।',
  },
};

export const BANNED = ['replace', 'replacement', 'diagnos', 'has failed', 'is broken', 'definitely', 'guarantee',
  'बदलें', 'बदल दें', 'बदलना होगा', 'खराब हो गया', 'निश्चित रूप से'];

const lowHz = (band: string) => { const lo = band.split('–')[0]; return parseFloat(lo) * (lo.includes('kHz') ? 1000 : 1); };
const range = (hz: number): Range => (hz < 500 ? 'low' : hz < 3000 ? 'mid' : 'high');

interface CheckLike { ratio: number; patternRatio: number; bandRatio: number; status: Status; explanation?: { changes: Facts['changes'] | { band: number; changeDb: number; z: number; direction: 'louder' | 'quieter' }[]; overallDb: number } }

/** The facts the ticket may use: every number in a ticket must come from here. */
export function factsFor(machine: { name: string; type?: string; location?: string }, check: CheckLike, history: { ratio: number; status: Status }[]): Facts {
  const changes = (check.explanation?.changes || []).map((c) => ({ band: c.band, changeDb: c.changeDb, z: c.z, direction: c.direction, label: bandLabel(c.band) }));
  return {
    machine: { name: machine.name, type: machine.type, location: machine.location || '' },
    ratio: +check.ratio.toFixed(2),
    patternRatio: +check.patternRatio.toFixed(2),
    bandRatio: +check.bandRatio.toFixed(2),
    history: history.slice(-10).map((h) => ({ ratio: +h.ratio.toFixed(2), status: h.status })),
    changes,
    overallDb: check.explanation?.overallDb ?? 0,
  };
}

/** Rule-based ticket in English or Hindi. */
export function ruleTicket(facts: Facts, language: Lang = 'en'): Ticket {
  const t = T[language];
  const r = facts.ratio.toFixed(2);
  const nOver = facts.history.filter((h) => h.status !== 'healthy').length;
  const severity: Severity = facts.ratio <= 1.25 ? 'watch' : facts.ratio <= 2 || nOver < 3 ? 'inspect-soon' : 'stop-and-inspect';
  const evidence = [t.evScore(r, r)];
  const checks: string[] = [];
  let changed = '';
  for (const c of facts.changes.slice(0, 2)) {
    const d = c.direction === 'louder' ? t.louder : t.quieter;
    evidence.push(t.evBand(c.label, d, Math.abs(c.changeDb).toFixed(1), Math.abs(c.z).toFixed(1)));
    if (!changed) changed = t.changed(c.label, d, Math.abs(c.changeDb).toFixed(1));
    if (c.direction === 'louder') { const k = t.checks[range(lowHz(c.label))]; if (!checks.includes(k)) checks.push(k); }
  }
  if (facts.history.length > 1) evidence.push(t.evHist(nOver, facts.history.length));
  return {
    machine: facts.machine.name, severity, language,
    summary: t.summary(facts.machine.name, r),
    evidence, whatChanged: changed || t.summary(facts.machine.name, r),
    checks: [...checks, ...t.generic].slice(0, 5), safety: t.safety,
  };
}

// numbers compared by value, so a ticket's 2.60 cites the fact 2.6
const nums = (s: unknown) => new Set((String(s).match(/-?\d+(?:\.\d+)?/g) || []).map((n) => Math.round(parseFloat(n) * 100) / 100));

/** Problems with a ticket; an empty list means it may be shown. */
export function guardrails(ticket: Ticket, facts: Facts): string[] {
  const problems: string[] = [];
  const blob = JSON.stringify(ticket).toLowerCase();
  for (const w of BANNED) if (blob.includes(w)) problems.push(`forbidden wording "${w}"`);
  const factNums = nums(JSON.stringify(facts));
  const cited = (ticket.evidence || []).filter((e) => [...nums(e)].some((n) => factNums.has(n))).length;
  if (cited < 2) problems.push('fewer than two evidence lines quote a measured number');
  if (facts.ratio <= 1.25 && ticket.severity === 'stop-and-inspect') problems.push('severity too high for the score');
  if (!ticket.checks?.length || ticket.checks.length < 3) problems.push('fewer than three checks');
  return problems;
}

export interface TicketApi { llm: boolean; model?: string; token: () => Promise<string | null> }

/** Ask the MachineMitra API's LLM when one is configured and the user is signed in; else, or on any failure, use the rules. */
export async function writeTicket(facts: Facts, language: Lang, api: TicketApi | null): Promise<{ ticket: Ticket; source: string }> {
  if (api?.llm) {
    try {
      const token = await api.token();
      if (token) {
        const res = await fetch('/api/ticket', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ facts, language }),
        });
        if (res.ok) {
          const { ticket, source } = await res.json() as { ticket: Ticket; source: string };
          if (ticket && guardrails(ticket, facts).length === 0) return { ticket, source };
        }
      }
    } catch { /* fall through to the rules */ }
  }
  return { ticket: ruleTicket(facts, language), source: 'rules' };
}

export function ticketText(t: Ticket): string {
  const sev = SEVERITY[t.language][t.severity];
  const head = t.language === 'hi' ? ['सबूत', 'क्या जाँचें'] : ['Evidence', 'What to check'];
  return [`${sev} — ${t.machine}`, t.summary, '', `${head[0]}:`, ...t.evidence.map((e) => `• ${e}`), '', `${head[1]}:`,
    ...t.checks.map((c, i) => `${i + 1}. ${c}`), '', `⚠ ${t.safety}`, '', 'MachineMitra'].join('\n');
}
