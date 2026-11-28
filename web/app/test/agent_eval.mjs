// Evaluate the app's ticket writer (js/agent.js) on 15 scripted alert scenarios in English and Hindi (30 tickets).
// Checks per ticket: guardrails pass (2+ evidence lines quote measured numbers, no diagnosis or "replace"
// wording, severity consistent with the score, 3+ checks) and the right script for the language.
import fs from 'node:fs';
import { ruleTicket, guardrails } from '../js/agent.js';
import { EDGES } from '../js/dsp.js';

const band = (hz) => EDGES.findIndex((e, i) => hz >= e && hz < EDGES[i + 1]);
const S = [
  ['Fan 1', 1.15, 0, [[3000, 3.1, 2.2]], 0.8], ['Fan 1', 1.8, 1, [[150, 6.4, 4.1], [200, 4.2, 3.0]], 2.1], ['Fan 1', 2.6, 4, [[150, 9.8, 6.5]], 4.0],
  ['Compressor A', 1.2, 0, [[6000, 2.8, 2.1]], 0.5], ['Compressor A', 2.3, 3, [[6000, 8.1, 5.6], [7500, 6.0, 4.4]], 3.2],
  ['Lathe 2', 1.5, 0, [[800, 5.0, 3.3]], 1.0], ['Lathe 2', 1.9, 2, [[1200, -4.5, -3.1]], -1.5],
  ['Pump 3', 1.4, 1, [[4000, 4.4, 2.9]], 1.2], ['Pump 3', 3.1, 5, [[4000, 11.2, 7.0], [6000, 7.5, 5.1]], 5.5],
  ['Grinder', 1.1, 0, [[300, 2.2, 2.0]], 0.3], ['Grinder', 2.0, 2, [[400, 6.9, 4.8]], 2.6],
  ['CNC 1', 1.3, 0, [[1600, 3.6, 2.4]], 0.9], ['CNC 1', 2.8, 3, [[7500, 9.0, 6.2]], 3.3],
  ['Motor B', 1.6, 1, [[60, -5.2, -3.4]], -4.0], ['Motor B', 2.2, 3, [[100, 7.7, 5.0]], 3.8],
];
const DEVA = /[ऀ-ॿ]/;
const rows = [];
S.forEach(([name, ratio, nHist, changes, overall], i) => {
  const { bandLabel } = { bandLabel: (b) => { const f = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`); return `${f(EDGES[b])}–${f(EDGES[b + 1])}`; } };
  const facts = {
    machine: { name }, ratio, patternRatio: +(ratio * 0.7).toFixed(2), bandRatio: ratio, overallDb: overall,
    history: [...Array(nHist).fill({ ratio: 1.5, status: 'alert' }), { ratio, status: ratio <= 1.25 ? 'watch' : 'alert' }],
    changes: changes.map(([hz, db, z]) => ({ band: band(hz), label: bandLabel(band(hz)), changeDb: db, z, direction: db > 0 ? 'louder' : 'quieter' })),
  };
  for (const lang of ['en', 'hi']) {
    const t = ruleTicket(facts, lang);
    const problems = guardrails(t, facts);
    const text = [t.summary, t.whatChanged, ...t.checks].join(' ');
    const script = lang === 'hi' ? DEVA.test(text) : !DEVA.test(text);
    rows.push({ i: i + 1, lang, severity: t.severity, ok: problems.length === 0, script, problems });
  }
});
const pass = rows.filter((r) => r.ok && r.script).length;
const md = ['# Maintenance agent evaluation', '',
  `The app's ticket writer (web/app/js/agent.js), on 15 scripted alert scenarios × 2 languages = ${rows.length} tickets.`, '',
  `- Tickets passing every check: **${pass}/${rows.length}**`,
  `- Guardrails passed (2+ evidence lines quote measured numbers, no diagnosis or "replace" wording, severity consistent, 3+ checks): ${rows.filter((r) => r.ok).length}/${rows.length}`,
  `- Correct script for the language: ${rows.filter((r) => r.script).length}/${rows.length}`, '',
  'The rule-based writer is built to satisfy these rules, so this run mainly guards against regressions. The same guardrails decide whether an LLM draft from the optional server may be shown (server/ticket.py), and a draft that fails twice is replaced by the rule-based ticket.', '',
  '| # | Lang | Severity | Guardrails | Script |', '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.i} | ${r.lang} | ${r.severity} | ${r.ok ? 'pass' : 'FAIL: ' + r.problems.join('; ')} | ${r.script ? 'pass' : 'FAIL'} |`)];
fs.writeFileSync(new URL('../../../docs/results_agent.md', import.meta.url), md.join('\n') + '\n');
console.log(`${pass}/${rows.length} tickets pass`);
