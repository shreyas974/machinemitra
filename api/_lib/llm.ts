// The optional language model behind /api/ticket: Gemini or an OpenAI-compatible endpoint, set by environment
// variables on the server only. Without one, the API says so and the app writes tickets with its rules.

export const SYSTEM = `You write maintenance tickets for MachineMitra, which checks machine sound in small Indian workshops.
Use ONLY the facts given. Reply with JSON: {"machine", "severity": "watch"|"inspect-soon"|"stop-and-inspect",
"language": "en"|"hi", "summary", "evidence": [2-4 short lines, each quoting a number from the facts with its unit],
"whatChanged", "checks": [3-5 short steps], "safety"}.
Never diagnose a fault and never tell anyone to replace a part: say what to CHECK or INSPECT.
Severity: watch if ratio <= 1.25; inspect-soon if ratio <= 2 or fewer than 3 recent checks were over the line;
stop-and-inspect only otherwise. If language is "hi", write every text value in simple Hindi (Devanagari),
keeping numbers and units as digits. The safety line always says to stop the machine and isolate power first.`;

export interface LlmConfig { provider: 'gemini' | 'openai'; model: string; key: string }

export function llmConfig(): LlmConfig | null {
  if (process.env.GEMINI_API_KEY) return { provider: 'gemini', model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', key: process.env.GEMINI_API_KEY };
  if (process.env.OPENAI_API_KEY) return { provider: 'openai', model: process.env.OPENAI_MODEL || 'gpt-4o-mini', key: process.env.OPENAI_API_KEY };
  return null;
}

/** The ticket writer's call. */
export const complete = (cfg: LlmConfig, prompt: string) => completeWith(cfg, SYSTEM, prompt);

/** One JSON-mode call to the configured model with a system prompt. */
export async function completeWith(cfg: LlmConfig, system: string, prompt: string): Promise<string> {
  const signal = AbortSignal.timeout(15_000);
  if (cfg.provider === 'gemini') {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } }),
    });
    if (!r.ok) throw new Error(`gemini ${r.status}`);
    const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    return j.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }
  const base = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.key}` },
    body: JSON.stringify({ model: cfg.model, temperature: 0.2, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error(`openai ${r.status}`);
  const j = await r.json() as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content || '';
}
