// POST /api/agent: the maintenance copilot. A signed-in person asks about their machines in English or Hindi; the
// phone sends the facts it holds (recent checks with their scores and changed bands, open tickets) and the
// language model answers from those facts only. The answer is checked in code before it is shown: no diagnosis
// or "replace" wording, and every number it quotes must appear in the facts. Recordings never come here.

import { BANNED } from '../web/src/core/agent.js';
import { clientIp, json, originAllowed, readJson } from './_lib/http.js';
import { allow } from './_lib/limit.js';
import { completeWith, llmConfig } from './_lib/llm.js';
import { bearer, verifyIdToken } from './_lib/verify.js';

const SYSTEM = `You are MachineMitra's maintenance copilot for small Indian workshops. You see JSON facts about the
user's machines: each machine's recent sound checks (score = ratio to its alert line: up to 1.0 healthy, up to
1.25 watch, above that alert), the frequency bands that changed (dB), and open tickets.
Answer the question in 2 to 5 short sentences, in the requested language (Hindi in simple Devanagari), using ONLY
these facts. Quote numbers exactly as they appear. Never diagnose a fault and never say to replace a part: say what to
check or inspect, and that a person should decide. If the facts do not answer the question, say so.
Reply with JSON: {"answer": string, "next": [up to 3 short next steps]}.`;

const nums = (s: unknown) => new Set((String(s).match(/-?\d+(?:\.\d+)?/g) || []).map((n) => Math.round(parseFloat(n) * 100) / 100));

function problems(reply: { answer: string; next: string[] }, facts: string): string[] {
  const out: string[] = [];
  const blob = JSON.stringify(reply).toLowerCase();
  for (const w of BANNED) if (blob.includes(w)) out.push(`forbidden wording "${w}"`);
  const known = nums(facts);
  const unknown = [...nums(reply.answer + ' ' + reply.next.join(' '))].filter((n) => !known.has(n) && !(Number.isInteger(n) && n >= 0 && n <= 10));
  if (unknown.length) out.push(`numbers not in the facts: ${unknown.slice(0, 5).join(', ')}`);
  return out;
}

export async function POST(req: Request): Promise<Response> {
  if (!originAllowed(req)) return json(403, { error: 'origin' });
  const ip = allow(`ip:${clientIp(req)}`, 30, 60_000);
  if (!ip.ok) return json(429, { error: 'rate' }, { 'retry-after': String(ip.retryAfter) });
  let caller;
  try { caller = await verifyIdToken(bearer(req)); } catch { return json(401, { error: 'auth' }, { 'www-authenticate': 'Bearer' }); }
  if (!caller.verified) return json(403, { error: 'unverified' });
  for (const [key, n, ms] of [[`a:${caller.uid}:m`, 8, 60_000], [`a:${caller.uid}:d`, 150, 86_400_000]] as const) {
    const r = allow(key, n, ms);
    if (!r.ok) return json(429, { error: 'rate' }, { 'retry-after': String(r.retryAfter) });
  }
  const body = await readJson(req, 24 * 1024) as { question?: unknown; language?: unknown; facts?: unknown } | null;
  if (!body || typeof body.question !== 'string' || !body.question.trim() || body.question.length > 500) return json(400, { error: 'input' });
  const language = body.language === 'hi' ? 'hi' : 'en';
  if (!body.facts || typeof body.facts !== 'object') return json(400, { error: 'input' });
  const facts = JSON.stringify(body.facts);
  if (facts.length > 20_000) return json(413, { error: 'too-large' });
  const cfg = llmConfig();
  if (!cfg) return json(503, { error: 'llm-off' });

  let prompt = `language: ${language}\nfacts:\n${facts}\n\nquestion: ${body.question.trim()}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let text = '';
    try { text = await completeWith(cfg, SYSTEM, prompt); } catch { return json(502, { error: 'llm' }); }
    let reply: { answer: string; next: string[] };
    try {
      const r = JSON.parse(text) as { answer?: unknown; next?: unknown };
      if (typeof r.answer !== 'string' || r.answer.length > 1500) throw new Error('shape');
      reply = { answer: r.answer, next: Array.isArray(r.next) ? r.next.filter((x): x is string => typeof x === 'string').slice(0, 3).map((x) => x.slice(0, 200)) : [] };
    } catch { prompt += '\n\nYour last reply could not be used. Reply with valid JSON only.'; continue; }
    const p = problems(reply, facts);
    if (!p.length) return json(200, { ...reply, source: `${cfg.provider}:${cfg.model}` });
    prompt += `\n\nYour last answer broke these rules, fix them: ${p.join('; ')}`;
  }
  return json(422, { error: 'guardrails' });
}

export function GET(): Response { return json(405, { error: 'method' }, { allow: 'POST' }); }
