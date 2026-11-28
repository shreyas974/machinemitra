// Evaluate the ticket writer (web/src/core/agent.ts) on 15 scripted alert scenarios in English and Hindi (30 tickets).
// Checks per ticket: guardrails pass (2+ evidence lines quote measured numbers, no diagnosis or "replace"
// wording, severity consistent with the score, 3+ checks) and the right script for the language.
// Run: npm run eval:agent  -> docs/results_agent.md
import fs from 'node:fs';
import { guardrails, ruleTicket } from '../web/src/core/agent';
import { SCENARIOS } from './scenarios';

const DEVA = /[ऀ-ॿ]/;
const rows: { i: number; lang: string; severity: string; ok: boolean; script: boolean; problems: string[] }[] = [];
SCENARIOS.forEach((facts, i) => {
  for (const lang of ['en', 'hi'] as const) {
    const t = ruleTicket(facts, lang);
    const problems = guardrails(t, facts);
    const text = [t.summary, t.whatChanged, ...t.checks].join(' ');
    const script = lang === 'hi' ? DEVA.test(text) : !DEVA.test(text);
    rows.push({ i: i + 1, lang, severity: t.severity, ok: problems.length === 0, script, problems });
  }
});
const pass = rows.filter((r) => r.ok && r.script).length;
const md = ['# Maintenance agent evaluation', '',
  `The app's ticket writer (web/src/core/agent.ts), on 15 scripted alert scenarios × 2 languages = ${rows.length} tickets.`, '',
  `- Tickets passing every check: **${pass}/${rows.length}**`,
  `- Guardrails passed (2+ evidence lines quote measured numbers, no diagnosis or "replace" wording, severity consistent, 3+ checks): ${rows.filter((r) => r.ok).length}/${rows.length}`,
  `- Correct script for the language: ${rows.filter((r) => r.script).length}/${rows.length}`, '',
  'The rule-based writer is built to satisfy these rules, so this run mainly guards against regressions. The same guardrails decide whether an LLM draft from the API may be shown (api/ticket.ts, server/ticket.py), and a draft that fails twice is replaced by the rule-based ticket.', '',
  '| # | Lang | Severity | Guardrails | Script |', '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.i} | ${r.lang} | ${r.severity} | ${r.ok ? 'pass' : 'FAIL: ' + r.problems.join('; ')} | ${r.script ? 'pass' : 'FAIL'} |`)];
fs.writeFileSync(new URL('../docs/results_agent.md', import.meta.url), md.join('\n') + '\n');
console.log(`${pass}/${rows.length} tickets pass`);
