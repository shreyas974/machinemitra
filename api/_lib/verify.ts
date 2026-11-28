// Verify a Firebase ID token without a service account: Firebase signs ID tokens with Google's securetoken keys,
// so checking the signature against those public keys, the issuer, the audience and the times is enough.

import { createRemoteJWKSet, jwtVerify } from 'jose';

const PROJECT = process.env.FIREBASE_PROJECT_ID || 'machinemitra';
const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'), { cooldownDuration: 60_000, cacheMaxAge: 6 * 3600_000 });

export interface Caller { uid: string; verified: boolean }

export async function verifyIdToken(token: string): Promise<Caller> {
  if (!token || token.length > 4096) throw new Error('missing token');
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${PROJECT}`,
    audience: PROJECT,
    algorithms: ['RS256'],
    clockTolerance: 30,
  });
  const uid = payload.sub;
  if (typeof uid !== 'string' || !uid || uid.length > 128) throw new Error('bad subject');
  const authTime = Number(payload.auth_time);
  if (!authTime || authTime * 1000 > Date.now() + 60_000) throw new Error('bad auth time');
  const provider = (payload.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  return { uid, verified: payload.email_verified === true || provider === 'google.com' };
}

export function bearer(req: Request): string {
  const h = req.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}
