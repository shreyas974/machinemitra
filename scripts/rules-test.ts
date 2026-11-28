// Firestore security rules, tested against the local emulators with throwaway accounts.
// Run: npm run emulators   (in another terminal), then: npm run test:rules   -> docs/results_rules.md
import fs from 'node:fs';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, type Auth } from 'firebase/auth';
import { Bytes, collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, initializeFirestore, setDoc, type Firestore } from 'firebase/firestore';

const PROJECT = 'machinemitra';
const AUTH = 'http://127.0.0.1:9099';

function client(name: string) {
  const app = initializeApp({ apiKey: 'emulator-key', projectId: PROJECT, authDomain: 'localhost' }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, AUTH, { disableWarnings: true });
  const db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return { app, auth, db };
}

async function signUp(auth: Auth, email: string, verified: boolean) {
  const cred = await createUserWithEmailAndPassword(auth, email, 'workshop2026');
  if (verified) {
    await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
      body: JSON.stringify({ localId: cred.user.uid, emailVerified: true }),
    });
    await cred.user.reload();
    await cred.user.getIdToken(true);
  }
  return cred.user.uid;
}

const now = () => Date.now();
const machine = (extra: Record<string, unknown> = {}) => ({ name: 'Lathe 2', type: 'Lathe', location: 'Bay 1', rpm: '1400', service: '', createdAt: now(), updatedAt: now(), ...extra });
const model = (count: number, bytes = count * 640) => ({
  machineId: 'm1', version: 1, nClips: 5, seed: 7, mean: Array(320).fill(0), std: Array(320).fill(1), dim: 320, count,
  memory: Bytes.fromUint8Array(new Uint8Array(bytes)), bandMean: Array(64).fill(0), bandStd: Array(64).fill(1), tPattern: 3.1, tBand: 4,
  enrollScores: [0.8, 0.9], explainMean: Array(16).fill(0), explainStd: Array(16).fill(1), explainLevel: -40, updatedAt: now(),
});
const check = (extra: Record<string, unknown> = {}) => ({
  machineId: 'm1', ts: now(), ratio: 1.45, patternRatio: 0.82, bandRatio: 1.45, status: 'alert', source: 'mic',
  explanation: { changes: [], overallDb: 0.4, delta: Array(16).fill(0), spread: Array(16).fill(1) }, updatedAt: now(), ...extra,
});

type Case = [name: string, expect: 'allow' | 'deny', run: () => Promise<unknown>];
const results: { name: string; expect: string; got: string; ok: boolean }[] = [];
async function check1([name, expect, run]: Case) {
  let got: 'allow' | 'deny';
  try { await run(); got = 'allow'; } catch (e) { got = (e as { code?: string }).code === 'permission-denied' ? 'deny' : 'deny'; if ((e as { code?: string }).code !== 'permission-denied') console.warn(name, e); }
  results.push({ name, expect, got, ok: got === expect });
  console.log(`${got === expect ? 'PASS' : 'FAIL'}  ${name}: expected ${expect}, got ${got}`);
}

(async () => {
  const stamp = Date.now();
  const A = client('a'), B = client('b'), U = client('u'), G = client('guest');
  const ua = await signUp(A.auth, `owner.${stamp}@example.com`, true);
  const ub = await signUp(B.auth, `other.${stamp}@example.com`, true);
  const uu = await signUp(U.auth, `unverified.${stamp}@example.com`, false);
  const path = (db: Firestore, uid: string, ...rest: string[]) => doc(db, 'users', uid, ...rest);

  const cases: Case[] = [
    ['an unverified email account cannot write its own machine', 'deny', () => setDoc(path(U.db, uu, 'machines', 'm1'), machine())],
    ['a verified account writes its own machine', 'allow', () => setDoc(path(A.db, ua, 'machines', 'm1'), machine())],
    ['a verified account reads its own machine', 'allow', () => getDoc(path(A.db, ua, 'machines', 'm1'))],
    ['another account cannot read it', 'deny', () => getDoc(path(B.db, ua, 'machines', 'm1'))],
    ['another account cannot list it', 'deny', () => getDocs(collection(B.db, 'users', ua, 'machines'))],
    ['another account cannot write into it', 'deny', () => setDoc(path(B.db, ua, 'machines', 'm2'), machine())],
    ['that other account still writes its own machine', 'allow', () => setDoc(path(B.db, ub, 'machines', 'm1'), machine())],
    ['a signed-out visitor cannot read it', 'deny', async () => { await signOut(G.auth); return getDoc(path(G.db, ua, 'machines', 'm1')); }],
    ['an unknown field is refused', 'deny', () => setDoc(path(A.db, ua, 'machines', 'm3'), machine({ admin: true }))],
    ['a 41-character name is refused', 'deny', () => setDoc(path(A.db, ua, 'machines', 'm4'), machine({ name: 'x'.repeat(41) }))],
    ['a time stamp a day ahead is refused', 'deny', () => setDoc(path(A.db, ua, 'machines', 'm5'), machine({ updatedAt: now() + 864e5 }))],
    ['a valid check is stored', 'allow', () => setDoc(path(A.db, ua, 'checks', 'c1'), check())],
    ['a check with an unknown status is refused', 'deny', () => setDoc(path(A.db, ua, 'checks', 'c2'), check({ status: 'broken' }))],
    ['a check with its neural score is stored', 'allow', () => setDoc(path(A.db, ua, 'checks', 'c3'), check({ neuralRatio: 25.4 }))],
    ['a valid model is stored', 'allow', () => setDoc(path(A.db, ua, 'models', 'm1'), model(320))],
    ['a model whose memory does not match its count is refused', 'deny', () => setDoc(path(A.db, ua, 'models', 'm1'), model(320, 1000))],
    ['a model with its neural memory is stored', 'allow', () => setDoc(path(A.db, ua, 'models', 'm1'), { ...model(320), neural: { version: 1, dim: 128, threshold: 0.05, memory: Array(128 * 5).fill(0.01) } })],
    ['a neural memory with an unknown field is refused', 'deny', () => setDoc(path(A.db, ua, 'models', 'm1'), { ...model(320), neural: { version: 1, dim: 128, threshold: 0.05, memory: [0.1], extra: 1 } })],
    ['a profile with a supported language is stored', 'allow', () => setDoc(path(A.db, ua), { lang: 'hi', updatedAt: now() })],
    ['a profile with another language is refused', 'deny', () => setDoc(path(A.db, ua), { lang: 'fr', updatedAt: now() })],
    ['nothing outside users/ can be written', 'deny', () => setDoc(doc(A.db, 'admin', 'settings'), { open: true })],
    ['an account deletes its own machine', 'allow', () => deleteDoc(path(A.db, ua, 'machines', 'm1'))],
  ];
  for (const c of cases) await check1(c);
  const pass = results.filter((r) => r.ok).length;
  const md = ['# Security rules tests', '', `firebase/firestore.rules against the Firebase emulators with throwaway accounts (scripts/rules-test.ts): **${pass}/${results.length}** behave as expected.`, '',
    '| Case | Expected | Result |', '|---|---|---|', ...results.map((r) => `| ${r.name} | ${r.expect} | ${r.ok ? 'pass' : `FAIL (${r.got})`} |`)];
  fs.writeFileSync(new URL('../docs/results_rules.md', import.meta.url), md.join('\n') + '\n');
  console.log(`${pass}/${results.length} rules cases pass`);
  for (const c of [A, B, U, G]) await deleteApp(c.app);
  process.exit(pass === results.length ? 0 : 1);
})();
