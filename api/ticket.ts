// POST /api/ticket: a signed-in person's phone sends the measured facts of a check over the alert line; the
// language model drafts a ticket and the app's own guardrails decide whether it may be shown. Recordings never
// come here. Refusals are plain JSON codes the app understands; on any of them it writes the ticket itself.

import { guardrails } from '../web/src/core/agent.js';
import { clientIp, json, originAllowed, readJson } from './_lib/http.js';
import { allow } from './_lib/limit.js';
import { complete, llmConfig } from './_lib/llm.js';
import { parseRequest, parseTicket } from './_lib/schema.js';
import { bearer, verifyIdToken } from './_lib/verify.js';

export async function POST(req: Request): Promise<Response> {
  if (!originAllowed(req)) return json(403, { error: 'origin' });
  const ip = allow(`ip:${clientIp(req)}`, 30, 60_000);
  if (!ip.ok) return json(429, { error: 'rate' }, { 'retry-after': String(ip.retryAfter) });

  let caller;
  try { caller = await verifyIdToken(bearer(req)); } catch { return json(401, { error: 'auth' }, { 'www-authenticate': 'Bearer' }); }
  if (!caller.verified) return json(403, { error: 'unverified' });
  for (const [key, n, ms] of [[`u:${caller.uid}:m`, 6, 60_000], [`u:${caller.uid}:d`, 100, 86_400_000]] as const) {
    const r = allow(key, n, ms);
    if (!r.ok) return json(429, { error: 'rate' }, { 'retry-after': String(r.retryAfter) });
  }

  const parsed = parseRequest(await readJson(req));
  if (!parsed) return json(400, { error: 'input' });
  const cfg = llmConfig();
  if (!cfg) return json(503, { error: 'llm-off' });

  const { facts, language } = parsed;
  let prompt = `language: ${language}\nfacts:\n${JSON.stringify(facts, null, 1)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let text = '';
    try { text = await complete(cfg, prompt); } catch { return json(502, { error: 'llm' }); }
    const ticket = parseTicket(text);
    if (!ticket) { prompt += '\n\nYour last reply could not be used. Reply with valid JSON only.'; continue; }
    const problems = guardrails(ticket, facts);
    if (!problems.length && ticket.language === language) return json(200, { ticket, source: `${cfg.provider}:${cfg.model}` });
    prompt += `\n\nYour last draft broke these rules, fix them: ${(problems.length ? problems : ['wrong language']).join('; ')}`;
  }
  return json(422, { error: 'guardrails' });
}

export function GET(): Response { return json(405, { error: 'method' }, { allow: 'POST' }); }
