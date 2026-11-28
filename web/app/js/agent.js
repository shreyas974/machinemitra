// The maintenance agent, as mm/agent.py: gathers the facts (score history, spectrum change, machine profile,
// matching maintenance notes), writes a ticket that cites them, and checks guardrails in code. On a device with no
// server it uses the rule-based writer; when a MachineMitra server answers, it can ask the server's LLM instead.

import { bandLabel } from './dsp.js';

export const SEVERITY = {
  en: { watch: 'Keep watching', 'inspect-soon': 'Inspect soon', 'stop-and-inspect': 'Stop and inspect' },
  hi: { watch: 'नज़र रखें', 'inspect-soon': 'जल्द जाँच करें', 'stop-and-inspect': 'मशीन रोककर जाँच करें' },
};

const T = {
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

const BANNED = ['replace', 'replacement', 'diagnos', 'has failed', 'is broken', 'definitely', 'guarantee',
  'बदलें', 'बदल दें', 'बदलना होगा', 'खराब हो गया', 'निश्चित रूप से'];

const lowHz = (band) => { const lo = band.split('–')[0]; return parseFloat(lo) * (lo.includes('kHz') ? 1000 : 1); };
const range = (hz) => (hz < 500 ? 'low' : hz < 3000 ? 'mid' : 'high');

/** The facts the ticket may use: every number in a ticket must come from here. */
export function factsFor(machine, check, history) {
  const changes = (check.explanation?.changes || []).map((c) => ({ ...c, label: bandLabel(c.band) }));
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
export function ruleTicket(facts, language = 'en') {
  const t = T[language];
  const r = facts.ratio.toFixed(2);
  const nOver = facts.history.filter((h) => h.status !== 'healthy').length;
  const severity = facts.ratio <= 1.25 ? 'watch' : facts.ratio <= 2 || nOver < 3 ? 'inspect-soon' : 'stop-and-inspect';
  const evidence = [t.evScore(r, r)];
  const checks = [];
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
const nums = (s) => new Set((String(s).match(/-?\d+(?:\.\d+)?/g) || []).map((n) => Math.round(parseFloat(n) * 100) / 100));

/** Problems with a ticket; an empty list means it may be shown. */
export function guardrails(ticket, facts) {
  const problems = [];
  const blob = JSON.stringify(ticket).toLowerCase();
  for (const w of BANNED) if (blob.includes(w)) problems.push(`forbidden wording "${w}"`);
  const factNums = nums(JSON.stringify(facts));
  const cited = ticket.evidence.filter((e) => [...nums(e)].some((n) => factNums.has(n))).length;
  if (cited < 2) problems.push('fewer than two evidence lines quote a measured number');
  if (facts.ratio <= 1.25 && ticket.severity === 'stop-and-inspect') problems.push('severity too high for the score');
  if (!ticket.checks?.length || ticket.checks.length < 3) problems.push('fewer than three checks');
  return problems;
}

/** Ask a MachineMitra server's LLM for the ticket when one is configured; else, or on any failure, use the rules. */
export async function writeTicket(facts, language, server) {
  if (server?.llm) {
    try {
      const res = await fetch(`${server.base}/api/ticket`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ facts, language }) });
      if (res.ok) {
        const { ticket, source } = await res.json();
        if (ticket && guardrails(ticket, facts).length === 0) return { ticket, source };
      }
    } catch { /* fall through to the rules */ }
  }
  const ticket = ruleTicket(facts, language);
  return { ticket, source: 'rules' };
}

export function ticketText(t) {
  const sev = SEVERITY[t.language][t.severity];
  const head = t.language === 'hi' ? ['सबूत', 'क्या जाँचें'] : ['Evidence', 'What to check'];
  return [`${sev} — ${t.machine}`, t.summary, '', `${head[0]}:`, ...t.evidence.map((e) => `• ${e}`), '', `${head[1]}:`,
    ...t.checks.map((c, i) => `${i + 1}. ${c}`), '', `⚠ ${t.safety}`, '', 'MachineMitra'].join('\n');
}
