// The sign-in page: Google, email and password (with a verified address before sync), a passwordless email
// link, password reset, and a way back to the app without an account. Firebase Authentication does the work;
// this page never stores a password.

import '@fontsource-variable/epilogue';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/noto-sans-devanagari';
import '../styles/app.css';
import '../styles/signin.css';
import type { AuthError, User } from 'firebase/auth';
import { loadFirebase, safeNext, signOut } from '../shared/session';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const next = safeNext(params.get('next'));
const reauth = params.has('reauth');
const LINK_EMAIL = 'mm.linkEmail';

type Mode = 'signin' | 'create';
let mode: Mode = 'signin';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'That email and password do not match. Try again, or reset the password.',
  'auth/wrong-password': 'That email and password do not match. Try again, or reset the password.',
  'auth/user-not-found': 'That email and password do not match. Try again, or reset the password.',
  'auth/invalid-login-credentials': 'That email and password do not match. Try again, or reset the password.',
  'auth/email-already-in-use': 'An account already uses this email. Sign in instead, or reset the password.',
  'auth/invalid-email': 'Write a full email address, such as name@example.com.',
  'auth/missing-email': 'Write your email address first.',
  'auth/missing-password': 'Write your password.',
  'auth/weak-password': 'Use at least 8 characters with a lowercase letter and a number.',
  'auth/password-does-not-meet-requirements': 'Use at least 8 characters with a lowercase letter and a number.',
  'auth/too-many-requests': 'Too many tries from this device. Wait a few minutes, or reset the password.',
  'auth/network-request-failed': 'No connection. Check the internet and try again.',
  'auth/unauthorized-domain': 'Sign-in is not allowed on this address. Open machinemitra.vercel.app.',
  'auth/invalid-action-code': 'This link has expired or was already used. Ask for a new one.',
  'auth/expired-action-code': 'This link has expired. Ask for a new one.',
  'auth/user-disabled': 'This account is switched off. Write to the MachineMitra team.',
  'auth/account-exists-with-different-credential': 'This email already signs in another way. Use that way, then add Google in your account.',
  'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site, or try again.',
};
const SILENT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']);

function showError(e: unknown) {
  const code = (e as AuthError)?.code || '';
  if (SILENT.has(code)) return;
  console.warn('sign-in:', code || e);
  const el = $('err');
  el.textContent = MESSAGES[code] || 'Something went wrong. Try again in a moment.';
  el.hidden = false;
}
const clearError = () => { $('err').hidden = true; };
function note(text: string) { const n = $('note'); n.textContent = text; n.hidden = !text; }
function busy(btn: HTMLButtonElement, on: boolean, label?: string) {
  btn.disabled = on;
  btn.classList.toggle('is-busy', on);
  if (label) btn.querySelector('span') ? (btn.querySelector('span')!.textContent = label) : (btn.textContent = label);
}

function setMode(m: Mode) {
  mode = m;
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('name-wrap').hidden = m !== 'create';
  $('pwrules').hidden = m !== 'create';
  $('forgot').hidden = m !== 'signin';
  $<HTMLInputElement>('password').autocomplete = m === 'create' ? 'new-password' : 'current-password';
  $('submit').textContent = m === 'create' ? 'Create account' : 'Sign in';
  $('title').textContent = m === 'create' ? 'Create your account' : reauth ? 'Sign in again to continue' : 'Sign in to MachineMitra';
  clearError();
}

function rules(pw: string) { return { len: pw.length >= 8, lower: /[a-z]/.test(pw), num: /\d/.test(pw) }; }
function showRules() {
  const r = rules($<HTMLInputElement>('password').value);
  document.querySelectorAll<HTMLLIElement>('#pwrules li').forEach((li) => li.classList.toggle('is-ok', r[li.dataset.rule as keyof typeof r]));
}

function done(user: User, fresh = false) {
  const emailUser = user.providerData[0]?.providerId === 'password';
  if (fresh && emailUser && !user.emailVerified) {
    $('done-h').textContent = 'Check your inbox';
    $('done-p').textContent = `We sent a link to ${user.email}. Open it to switch on sync. You can use the app now; your machines stay on this phone until then.`;
    showDone();
    return;
  }
  location.replace(next);
}
function showDone() {
  $('v-form').hidden = true;
  $('v-done').hidden = false;
  $<HTMLAnchorElement>('done-go').href = next;
  $('card').focus();
}

(async () => {
  const { auth, authMod: A } = await loadFirebase();
  if (reauth) note('For your safety, sign in again before deleting your account.');
  setMode(params.get('mode') === 'create' ? 'create' : 'signin');

  // returning from an email sign-in link
  if (A.isSignInWithEmailLink(auth, location.href)) {
    let email = ''; try { email = localStorage.getItem(LINK_EMAIL) || ''; } catch { /* private mode */ }
    if (!email) { note('Write the email address the link was sent to, then press Sign in.'); $('pw-wrap').hidden = true; }
    else {
      try { const cred = await A.signInWithEmailLink(auth, email, location.href); try { localStorage.removeItem(LINK_EMAIL); } catch { /* */ } return done(cred.user); }
      catch (e) { showError(e); }
    }
  }
  // returning from the Google redirect (used when a pop-up cannot open)
  try { const r = await A.getRedirectResult(auth); if (r?.user) return done(r.user); } catch (e) { showError(e); }

  await auth.authStateReady();
  if (auth.currentUser && !reauth) {
    $('done-h').textContent = 'You are signed in';
    $('done-p').textContent = `as ${auth.currentUser.email || auth.currentUser.displayName || 'you'}.`;
    showDone();
  }

  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as Mode)));
  $('password').addEventListener('input', showRules);
  $('pw-show').addEventListener('click', () => {
    const i = $<HTMLInputElement>('password'), show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    $('pw-show').textContent = show ? 'Hide' : 'Show';
    $('pw-show').setAttribute('aria-pressed', String(show));
  });

  $('google').addEventListener('click', async () => {
    clearError();
    const btn = $<HTMLButtonElement>('google');
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    busy(btn, true);
    try {
      const cred = reauth && auth.currentUser ? await A.reauthenticateWithPopup(auth.currentUser, provider) : await A.signInWithPopup(auth, provider);
      done(cred.user);
    } catch (e) {
      const code = (e as AuthError).code;
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') { await A.signInWithRedirect(auth, provider); return; }
      showError(e);
    } finally { busy(btn, false); }
  });

  $('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    clearError();
    const email = $<HTMLInputElement>('email').value.trim();
    const pw = $<HTMLInputElement>('password').value;
    const btn = $<HTMLButtonElement>('submit');
    if ($('pw-wrap').hidden) { // finishing an email link on a device that did not ask for it
      busy(btn, true);
      try { const cred = await A.signInWithEmailLink(auth, email, location.href); return done(cred.user); } catch (e) { showError(e); } finally { busy(btn, false); }
      return;
    }
    if (!email) return showError({ code: 'auth/missing-email' });
    if (!pw) return showError({ code: 'auth/missing-password' });
    if (mode === 'create') {
      const r = rules(pw);
      if (!r.len || !r.lower || !r.num) return showError({ code: 'auth/weak-password' });
    }
    busy(btn, true);
    try {
      if (mode === 'create') {
        const cred = await A.createUserWithEmailAndPassword(auth, email, pw);
        const name = $<HTMLInputElement>('name').value.trim();
        if (name) await A.updateProfile(cred.user, { displayName: name });
        await A.sendEmailVerification(cred.user, { url: `${location.origin}${next}` });
        done(cred.user, true);
      } else {
        const cred = reauth && auth.currentUser
          ? await A.reauthenticateWithCredential(auth.currentUser, A.EmailAuthProvider.credential(email, pw))
          : await A.signInWithEmailAndPassword(auth, email, pw);
        done(cred.user);
      }
    } catch (e) { showError(e); } finally { busy(btn, false); }
  });

  $('forgot').addEventListener('click', async () => {
    clearError();
    const email = $<HTMLInputElement>('email').value.trim();
    if (!email) { $('email').focus(); return showError({ code: 'auth/missing-email' }); }
    try {
      await A.sendPasswordResetEmail(auth, email, { url: `${location.origin}/signin/` });
      note(`If an account uses ${email}, a link to reset its password is on its way.`);
    } catch (e) { showError(e); }
  });

  $('maillink').addEventListener('click', async () => {
    clearError();
    const email = $<HTMLInputElement>('email').value.trim();
    if (!email) { $('email').focus(); return showError({ code: 'auth/missing-email' }); }
    try {
      await A.sendSignInLinkToEmail(auth, email, { url: `${location.origin}/signin/?next=${encodeURIComponent(next)}`, handleCodeInApp: true });
      try { localStorage.setItem(LINK_EMAIL, email); } catch { /* private mode */ }
      note(`Check ${email}: the link signs you in on this device, no password needed.`);
    } catch (e) { showError(e); }
  });

  $('done-out').addEventListener('click', async () => { await signOut(); location.reload(); });
})();

// the brand panel's sound: bars that rise and fall, one band turning red now and then
const wave = document.getElementById('wave');
if (wave) wave.innerHTML = Array.from({ length: 48 }, (_, i) => `<i style="--i:${i};--h:${(18 + Math.abs(Math.sin(i * 0.5) * 50 + Math.sin(i * 1.3) * 22)).toFixed(0)}%"${i > 30 && i < 35 ? ' class="hot"' : ''}></i>`).join('');
