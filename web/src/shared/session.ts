// The signed-in person, shared by the website, the sign-in page and the app. Firebase is loaded only when it is
// needed: a guest who never signs in downloads none of it, and a small flag in localStorage says whether a
// session may exist so the website can show "Open the app" or "Sign in" without loading anything.

import type { FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { firebaseConfig } from '../config';

export interface Account {
  uid: string;
  email: string | null;
  name: string | null;
  photo: string | null;
  verified: boolean;     // Google accounts, email-link accounts and confirmed addresses
  provider: string;      // google.com, password, emailLink
  createdAt: number;
}

export interface Firebase {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  authMod: typeof import('firebase/auth');
  fsMod: typeof import('firebase/firestore');
}

const HINT = 'mm.session';
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** True when this browser has signed in before and not signed out: worth loading Firebase to restore it. */
export const hasSessionHint = () => store.get(HINT) === '1';

let fb: Promise<Firebase> | null = null;

// Local testing against the Firebase emulators (npm run emulators): open http://localhost:4173/signin/?emu=1.
// Only ever on localhost; the flag is remembered in this browser until ?emu=0.
function emulatorsOn(): boolean {
  if (typeof location === 'undefined' || !['localhost', '127.0.0.1'].includes(location.hostname)) return false;
  const q = new URLSearchParams(location.search).get('emu');
  if (q !== null) store.set('mm.emu', q === '1' ? '1' : null);
  return store.get('mm.emu') === '1';
}

export function loadFirebase(): Promise<Firebase> {
  fb ??= (async () => {
    const [appMod, authMod, fsMod] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
    const app = appMod.initializeApp(firebaseConfig);
    const auth = authMod.initializeAuth(app, {
      persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence],
      popupRedirectResolver: authMod.browserPopupRedirectResolver,
    });
    auth.useDeviceLanguage();
    const db = fsMod.initializeFirestore(app, { localCache: fsMod.memoryLocalCache(), ignoreUndefinedProperties: true });
    if (emulatorsOn()) {
      authMod.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      fsMod.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    authMod.onAuthStateChanged(auth, (u) => store.set(HINT, u ? '1' : null));
    return { app, auth, db, authMod, fsMod };
  })();
  return fb;
}

export function toAccount(u: User): Account {
  const provider = u.providerData[0]?.providerId || 'password';
  return {
    uid: u.uid,
    email: u.email,
    name: u.displayName,
    photo: u.photoURL,
    verified: u.emailVerified || provider === 'google.com',
    provider,
    createdAt: u.metadata.creationTime ? Date.parse(u.metadata.creationTime) : Date.now(),
  };
}

/** The signed-in account, or null. Resolves at once, without Firebase, for a browser that never signed in. */
export async function currentAccount(): Promise<Account | null> {
  if (!hasSessionHint()) return null;
  const { auth } = await loadFirebase();
  await auth.authStateReady();
  return auth.currentUser ? toAccount(auth.currentUser) : null;
}

/** Called now and on every sign-in, sign-out and token refresh (e.g. after the email is verified). */
export async function watchAccount(cb: (a: Account | null) => void): Promise<() => void> {
  const { auth, authMod } = await loadFirebase();
  return authMod.onIdTokenChanged(auth, (u) => cb(u ? toAccount(u) : null));
}

/** A fresh Firebase ID token for the API, or null for a guest. */
export async function idToken(): Promise<string | null> {
  if (!hasSessionHint()) return null;
  const { auth } = await loadFirebase();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

export async function signOut(): Promise<void> {
  const { auth, authMod } = await loadFirebase();
  await authMod.signOut(auth);
  store.set(HINT, null);
}

/** A same-site path to go to after signing in; anything else (another site, a protocol) falls back to the app. */
export function safeNext(raw: string | null, fallback = '/app/'): string {
  if (!raw) return fallback;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  try { const u = new URL(raw, location.origin); return u.origin === location.origin ? u.pathname + u.search + u.hash : fallback; } catch { return fallback; }
}

export const initialsOf = (a: { name: string | null; email: string | null }) => {
  const src = (a.name || a.email || '?').replace(/@.*/, '');
  return src.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
};
