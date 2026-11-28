// GET /api/health: the app reads whether the server's language model is on. No secrets, no user data.
import { VERSION, json } from './_lib/http.js';
import { llmConfig } from './_lib/llm.js';

export function GET(): Response {
  const cfg = llmConfig();
  return json(200, { service: 'machinemitra', version: VERSION, llm: !!cfg, model: cfg ? `${cfg.provider}:${cfg.model}` : null, region: process.env.VERCEL_REGION || null });
}
