// Small helpers shared by the API functions: JSON replies with safe headers, the allowed origins, a capped body.

export const VERSION = '2.0.0';

const ORIGINS = new Set(['https://machinemitra.vercel.app', 'http://localhost:5173', 'http://localhost:4173', ...(process.env.EXTRA_ORIGINS || '').split(',').filter(Boolean)]);

export function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  });
}

/** Browsers send Origin on POST; a request from another site is refused even before the token is read. */
export function originAllowed(req: Request): boolean {
  const o = req.headers.get('origin');
  if (!o) return true; // same-origin navigations and server-to-server calls carry none; the token still decides
  if (ORIGINS.has(o)) return true;
  return /^https:\/\/machinemitra-[a-z0-9-]+\.vercel\.app$/.test(o) && process.env.VERCEL_ENV !== 'production';
}

export function clientIp(req: Request): string {
  return (req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
}

/** Read at most `max` bytes of a JSON body; null when it is larger or not JSON. */
export async function readJson(req: Request, max = 16 * 1024): Promise<unknown | null> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > max) return null;
  const text = await req.text();
  if (text.length > max) return null;
  try { return JSON.parse(text); } catch { return null; }
}
