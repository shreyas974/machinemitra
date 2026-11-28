import { describe, expect, it } from 'vitest';
import { guardrails, ruleTicket } from '../agent';
import { SCENARIOS } from '../../../../scripts/scenarios';

const DEVA = /[ऀ-ॿ]/;

describe('ticket agent', () => {
  it('writes 30 tickets that all pass the guardrails in the right script', () => {
    for (const facts of SCENARIOS) for (const lang of ['en', 'hi'] as const) {
      const t = ruleTicket(facts, lang);
      expect(guardrails(t, facts)).toEqual([]);
      expect(DEVA.test([t.summary, t.whatChanged, ...t.checks].join(' '))).toBe(lang === 'hi');
    }
  });

  it('rejects a draft that diagnoses or cites no numbers', () => {
    const facts = SCENARIOS[2];
    const bad = { ...ruleTicket(facts, 'en'), evidence: ['The bearing has failed.'], checks: ['Replace the bearing.'] };
    const problems = guardrails(bad, facts).join(' ');
    expect(problems).toMatch(/forbidden wording/);
    expect(problems).toMatch(/fewer than two evidence lines/);
    expect(problems).toMatch(/fewer than three checks/);
  });
});
