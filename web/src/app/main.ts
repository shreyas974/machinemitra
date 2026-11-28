// MachineMitra app shell: routing, the signed-in person and their sync, and the actions every screen shares.
// Everything that hears and scores sound runs on this device; the cloud only keeps results for a signed-in person.

import '@fontsource-variable/epilogue';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/noto-sans-devanagari';
import '../styles/app.css';
import { currentAccount, hasSessionHint, initialsOf, loadFirebase, signOut, watchAccount, type Account } from '../shared/session';
import { addSample, relearn } from './analysis';
import { Repo } from './repo';
import { ctx, detectApi, go } from './state';
import { Sync, adoptGuestData, type SyncState } from './sync';
import { $, $$, confirmDialog, esc, icon, nextFrame, toast, transition } from './ui';
import { vMachines } from './views/machines';
import { vForm, vMachine } from './views/machine';
import { learnNow, vRecord } from './views/record';
import { disposeResult, vResult } from './views/result';
import { vSettings, vTickets } from './views/lists';
import { vAsk } from './views/ask';

// ---------------------------------------------------------------- routing
type Route = [RegExp, (id: string) => Promise<void> | void, 'machines' | 'tickets' | 'ask' | 'settings', boolean];
const routes: Route[] = [
  [/^#\/?$/, () => vMachines(), 'machines', true],
  [/^#\/add$/, () => vForm(), 'machines', false],
  [/^#\/edit\/([\w-]+)$/, (id) => vForm(id), 'machines', false],
  [/^#\/machine\/([\w-]+)$/, (id) => vMachine(id), 'machines', true],
  [/^#\/enroll\/([\w-]+)$/, (id) => vRecord(id, 'enroll'), 'machines', false],
  [/^#\/check\/([\w-]+)$/, (id) => vRecord(id, 'check'), 'machines', false],
  [/^#\/result\/([\w-]+)$/, (id) => vResult(id), 'machines', false],
  [/^#\/tickets$/, () => vTickets(), 'tickets', true],
  [/^#\/ask$/, () => vAsk(), 'ask', false],
  [/^#\/settings$/, () => vSettings(), 'settings', true],
];
const routeOf = (h: string) => routes.find(([re]) => re.test(h)) || routes[0];
let busy = false;

async function render(animate = true) {
  if (ctx.recorder) { ctx.recorder.cancel(); ctx.recorder = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const h = location.hash || '#/';
  const r = routeOf(h);
  const id = h.match(r[0])?.[1] || '';
  $$('[data-tab]').forEach((t) => (t.dataset.tab === r[2] ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
  const draw = async () => {
    disposeResult();
    try { await r[1](id); } catch (err) {
      console.error(err);
      ctx.view.innerHTML = `<section class="card stack"><h2>Something went wrong</h2><p class="muted">${esc((err as Error).message)}</p><a class="btn btn--secondary" href="#/">Back to machines</a></section>`;
    }
  };
  if (animate) { await transition(draw); ctx.view.focus({ preventScroll: true }); window.scrollTo(0, 0); } else await draw();
}
ctx.render = () => render();
addEventListener('hashchange', () => void render());

// records changed by sync on another phone: refresh list screens, never a screen someone is recording or typing in
let refreshTimer = 0;
const liveRefresh = () => {
  clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    if (busy || ctx.recorder || $<HTMLDialogElement>('#dlg').open) return;
    if (routeOf(location.hash || '#/')[3]) { const y = scrollY; void render(false).then(() => scrollTo(0, y)); }
  }, 450);
};

// ---------------------------------------------------------------- account and sync
const modeEl = $('#mode'), acctEl = $('#acct');
function showMode(state: SyncState | 'guest' | 'verify') {
  const text = { guest: 'On this phone', verify: 'Verify email to sync', syncing: 'Syncing', synced: 'Synced', offline: 'Offline', error: 'Sync stopped' }[state];
  modeEl.textContent = text;
  modeEl.dataset.state = state;
  modeEl.title = state === 'guest' ? 'Checks run on this phone; nothing is uploaded' : state === 'synced' ? 'Checks run on this phone; results are saved to your account' : text;
}

function showAccount(a: Account | null) {
  if (!a) {
    acctEl.innerHTML = `<a class="btn btn--secondary btn--sm" href="/signin/?next=${encodeURIComponent('/app/' + (location.hash || ''))}">${icon.user}<span>Sign in</span></a>`;
    return;
  }
  acctEl.innerHTML = `<button class="avatar" id="acct-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="acct-menu" title="${esc(a.email || '')}">${a.photo ? `<img src="${esc(a.photo)}" alt="" referrerpolicy="no-referrer" width="32" height="32">` : esc(initialsOf(a))}</button>
    <div class="menu" id="acct-menu" role="menu" hidden>
      <div class="menu__who"><b>${esc(a.name || 'Signed in')}</b><span>${esc(a.email || '')}</span></div>
      <a role="menuitem" href="#/settings">${icon.user}Account and sync</a>
      <button role="menuitem" data-action="signout">${icon.out}Sign out</button>
    </div>`;
  const btn = $('#acct-btn'), menu = $('#acct-menu');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
  document.addEventListener('click', (e) => { if (!acctEl.contains(e.target as Node)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  menu.addEventListener('click', close);
}

let unsubRepo: (() => void) | null = null;
async function useAccount(a: Account | null) {
  const sameUser = (a?.uid || null) === (ctx.account?.uid || null) && ctx.repo.owner === (a ? a.uid : 'guest');
  const startSync = a?.verified && (!ctx.sync || !sameUser);
  ctx.account = a;
  showAccount(a);
  if (!sameUser) {
    ctx.sync?.stop(); ctx.sync = null;
    unsubRepo?.();
    ctx.repo = new Repo(a ? a.uid : 'guest');
    unsubRepo = ctx.repo.onChange(liveRefresh);
  }
  if (!a) { showMode('guest'); return; }
  if (!a.verified) { showMode('verify'); return; }
  if (startSync) {
    const fb = await loadFirebase();
    ctx.sync = new Sync(ctx.repo, fb, a.uid);
    ctx.sync.on((s) => { showMode(s); if ((location.hash || '') === '#/settings') liveRefresh(); });
    await ctx.sync.start();
    void offerGuestData();
  }
}

/** Someone used the app as a guest, then signed in: offer to move those machines into the account. */
async function offerGuestData() {
  const guest = new Repo('guest');
  const n = (await guest.machines()).length;
  if (!n || !ctx.account) { void guest.db.close(); return; }
  const ok = await confirmDialog(`Move ${n} ${n === 1 ? 'machine' : 'machines'} into your account?`, 'They were added in this browser without an account. Moving them keeps their healthy sound, checks and tickets, and syncs them to your other phones.', 'Move them', false);
  if (ok) { const moved = await adoptGuestData(guest, ctx.repo); toast(`${moved} ${moved === 1 ? 'machine' : 'machines'} moved into your account`); await render(false); }
  void guest.db.close();
}

// ---------------------------------------------------------------- shared actions
async function withBusy<T>(text: string, fn: () => Promise<T>): Promise<T> {
  busy = true;
  ctx.view.innerHTML = `<section class="card rec busy"><span class="spinner"></span><p>${esc(text)}</p></section>`;
  await nextFrame();
  try { return await fn(); } finally { busy = false; }
}

ctx.view.addEventListener('click', async (e) => {
  const a = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (!a) return;
  const act = a.dataset.action;
  if (act === 'sample') {
    const m = await withBusy('Setting up the sample fan…', addSample);
    if (m) { toast('Sample fan added with 7 checks'); go(`#/machine/${m.id}`); } else { toast('The sample machine is already here'); go('#/'); }
  } else if (act === 'learn') {
    await learnNow(a.dataset.id!);
  } else if (act === 'delete-machine') {
    const m = await ctx.repo.machine(a.dataset.id!);
    if (m && await confirmDialog(`Delete ${m.name}?`, `Its healthy memory, checks and tickets are removed${ctx.account?.verified ? ' from every phone signed in to your account' : ' from this phone'}. This cannot be undone.`)) {
      await ctx.repo.deleteMachine(m.id); toast(`${m.name} deleted`); go('#/');
    }
  } else if (act === 'wipe') {
    if (await confirmDialog('Delete all data?', 'Every machine, check and ticket is removed from this browser. This cannot be undone.', 'Delete all')) { await ctx.repo.wipe(); toast('All data deleted'); go('#/'); }
  } else if (act === 'confirm-healthy') {
    const c = await ctx.repo.check(a.dataset.id!);
    const m = c && await ctx.repo.machine(c.machineId);
    if (!c || !m || !c.f) return;
    await withBusy('Adding it to the healthy memory…', async () => {
      await ctx.repo.addClip(m.id, c.f!, `confirmed:${c.id}`, c.emb);
      await ctx.repo.saveCheck({ ...c, status: 'healthy', confirmed: true });
      const r = await relearn(m);
      toast(`Added to its healthy memory: now ${r.n} clips`);
    });
    go(`#/machine/${m.id}`);
  } else if (act === 'export') {
    const data = await ctx.repo.exportAll();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `machinemitra-data-${new Date().toISOString().slice(0, 10)}.json` });
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  } else if (act === 'resend') {
    const { auth, authMod } = await loadFirebase();
    if (auth.currentUser) {
      try { await authMod.sendEmailVerification(auth.currentUser, { url: `${location.origin}/app/` }); toast(`Link sent to ${auth.currentUser.email}`); }
      catch { toast('Wait a minute before asking for another link'); }
    }
  } else if (act === 'reload-user') {
    const { auth } = await loadFirebase();
    await auth.currentUser?.reload();
    await auth.currentUser?.getIdToken(true);
    if (!auth.currentUser?.emailVerified) toast('Not verified yet: open the link in the email we sent');
  } else if (act === 'sync-retry') {
    await ctx.sync?.retry();
  } else if (act === 'delete-account') {
    await deleteAccount();
  }
});
document.addEventListener('click', async (e) => {
  if (!(e.target as Element).closest('[data-action="signout"]')) return;
  ctx.sync?.stop(); ctx.sync = null;
  await signOut();
  await useAccount(null);
  toast('Signed out. Your machines stay in your account.');
  go('#/');
});

async function deleteAccount() {
  const a = ctx.account;
  if (!a || !await confirmDialog('Delete your account?', 'Your account and every machine, check and ticket in it are deleted from the cloud and this phone. This cannot be undone.', 'Delete my account')) return;
  const { auth, authMod } = await loadFirebase();
  const user = auth.currentUser;
  if (!user) return;
  // deleting needs a recent sign-in; ask for one before removing anything
  if (Date.now() - Date.parse(user.metadata.lastSignInTime || '0') > 5 * 60 * 1000) {
    toast('For your safety, sign in again, then delete the account');
    await signOut();
    location.href = `/signin/?reauth=1&next=${encodeURIComponent('/app/#/settings')}`;
    return;
  }
  await withBusy('Deleting your account…', async () => {
    if (ctx.sync) await ctx.sync.deleteCloudData();
    await ctx.repo.wipe();
    try { await authMod.deleteUser(user); } catch (err) { console.warn(err); }
    await signOut().catch(() => {});
  });
  await useAccount(null);
  toast('Your account and its data are deleted');
  go('#/');
}

// ---------------------------------------------------------------- start
(async () => {
  showMode('guest');
  showAccount(null);
  unsubRepo = ctx.repo.onChange(liveRefresh);
  if (hasSessionHint()) {
    ctx.view.innerHTML = '<section class="card rec busy"><span class="spinner"></span><p>Opening your machines…</p></section>';
    const a = await currentAccount().catch(() => null);
    await useAccount(a);
    void watchAccount((next) => {
      const was = ctx.account?.verified;
      void useAccount(next).then(() => { if (next?.verified !== was) liveRefresh(); });
    });
  }
  await render(false);
  ctx.api = await detectApi();
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
})();
