// A sliding-window rate limit kept in the function's memory. Vercel reuses warm instances, so this holds a
// burst back per account and per address; the platform firewall sits in front of it for floods.

const hits = new Map<string, number[]>();

export function allow(key: string, limit: number, windowMs: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) { hits.set(key, list); return { ok: false, retryAfter: Math.ceil((windowMs - (now - list[0])) / 1000) }; }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return { ok: true, retryAfter: 0 };
}
