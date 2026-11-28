// Tickets across all machines, and Settings (account, sync, language, data).

import { SEVERITY } from '../../core/agent';
import { REPO_URL } from '../../config';
import { initialsOf } from '../../shared/session';
import { ctx } from '../state';
import { esc, icon, when } from '../ui';

export async function vTickets() {
  const tickets = await ctx.repo.tickets();
  const machines = Object.fromEntries((await ctx.repo.machines()).map((m) => [m.id, m]));
  const open = tickets.filter((t) => !t.done).length;
  ctx.view.innerHTML = `<div class="page-head"><h1>Tickets</h1><p class="muted">Written when a check is over the alert line. Tick the checks as the fitter does them.${tickets.length ? ` ${open} open.` : ''}</p></div>
    ${tickets.length ? `<div class="tlist">${tickets.map((t, i) => {
      const k = t.ticket, done = (t.ticked || []).length;
      return `<a class="tcard rise ${t.done ? 'is-done' : ''}" style="--i:${i}" href="#/result/${t.checkId}" lang="${k.language}">
        <span class="row row--between"><span class="chip chip--${k.severity === 'watch' ? 'watch' : 'alert'}">${SEVERITY[k.language][k.severity]}</span><span class="note" lang="en">${when(t.ts)}</span></span>
        <h2>${esc(machines[t.machineId]?.name || k.machine)}</h2>
        <p class="muted">${esc(k.whatChanged)}</p>
        <span class="tprog" lang="en"><i style="--w:${((done / k.checks.length) * 100).toFixed(1)}%"></i></span>
        <span class="note" lang="en">${done} of ${k.checks.length} checks done</span>
      </a>`;
    }).join('')}</div>` : '<section class="card stack"><h2>No tickets</h2><p class="muted">When a check finds a changed sound, its ticket appears here.</p></section>'}`;
}

const SYNC_TEXT = { syncing: 'Syncing…', synced: 'Synced', offline: 'Offline: changes wait on this phone', error: 'Sync stopped' } as const;

export async function vSettings() {
  const lang = await ctx.repo.lang();
  const a = ctx.account;
  const s = ctx.sync;
  const provider = a?.provider === 'google.com' ? 'Google' : 'Email';
  const account = a
    ? `<section class="card set">
        <div class="acct">
          ${a.photo ? `<img class="acct__pic" src="${esc(a.photo)}" alt="" referrerpolicy="no-referrer" width="48" height="48">` : `<span class="acct__pic acct__pic--ini">${esc(initialsOf(a))}</span>`}
          <div><h3>${esc(a.name || a.email || 'Your account')}</h3><p>${esc(a.email || '')} · signed in with ${provider}</p></div>
        </div>
        ${a.verified ? '' : `<div class="set__row set__row--warn"><div><h3>Verify your email to sync</h3><p>We sent a link to ${esc(a.email || 'your address')}. Until then, machines stay on this phone.</p></div><div class="row"><button class="btn btn--secondary" data-action="resend">Send again</button><button class="btn btn--primary" data-action="reload-user">I have verified</button></div></div>`}
        ${a.verified ? `<div class="set__row"><div><h3>Sync</h3><p>${s ? `${SYNC_TEXT[s.state]}${s.state === 'synced' && s.lastSynced ? ` · ${when(s.lastSynced).toLowerCase()}` : ''}${s.error ? `. ${esc(s.error)}` : ''}` : 'Starting…'}</p></div>${s?.state === 'error' ? '<button class="btn btn--secondary" data-action="sync-retry">Try again</button>' : `<span class="chip ${s?.state === 'synced' ? 'chip--healthy' : ''}">${s ? SYNC_TEXT[s.state].split(':')[0] : '…'}</span>`}</div>` : ''}
        <div class="set__row"><div><h3>What syncs</h3><p>Machines, their learned sound, checks and tickets. Recordings never leave this phone.</p></div></div>
        <div class="set__row"><button class="btn btn--secondary" data-action="signout">${icon.out}Sign out</button></div>
      </section>`
    : `<section class="card set">
        <div class="set__row"><div><h3>No account</h3><p>Machines stay in this browser. Sign in with Google or email to keep them on every phone and share tickets across the workshop.</p></div><a class="btn btn--primary" href="/signin/?next=${encodeURIComponent('/app/#/settings')}">Sign in</a></div>
      </section>`;
  ctx.view.innerHTML = `<div class="page-head"><h1>Settings</h1></div>
    <div class="stack">
      ${account}
      <section class="card set">
        <div class="set__row"><div><h3>Ticket language</h3><p>New tickets are written in this language.</p></div><span class="seg" role="group" aria-label="Ticket language"><button type="button" data-set-lang="en" aria-pressed="${lang === 'en'}">English</button><button type="button" data-set-lang="hi" aria-pressed="${lang === 'hi'}" lang="hi">हिंदी</button></span></div>
        <div class="set__row"><div><h3>Where checks run</h3><p>${ctx.api?.llm ? `On this phone. Signed-in tickets are drafted by the server's ${esc(ctx.api.model || 'LLM')}, then checked here against the measured numbers.` : 'On this phone. Recordings are never uploaded.'}</p></div><span class="chip chip--healthy">This phone</span></div>
      </section>
      <section class="card set">
        <div class="set__row"><div><h3>Sample machine</h3><p>A synthetic fan with a week of checks and one alert.</p></div><button class="btn btn--secondary" data-action="sample">Add it</button></div>
        <div class="set__row"><div><h3>Download my data</h3><p>Machines, checks and tickets as a JSON file.</p></div><button class="btn btn--secondary" data-action="export">${icon.download}Download</button></div>
        ${a
          ? '<div class="set__row"><div><h3>Delete my account</h3><p>Removes your account and every machine, check and ticket in it, on every phone. This cannot be undone.</p></div><button class="btn btn--ghost btn--warn" data-action="delete-account">Delete account</button></div>'
          : '<div class="set__row"><div><h3>Delete all data</h3><p>Removes every machine, check and ticket from this browser.</p></div><button class="btn btn--ghost btn--warn" data-action="wipe">Delete all</button></div>'}
      </section>
      <section class="card set">
        <div class="set__row"><div><h3>About MachineMitra</h3><p>Early warning for changes in machine sound. It says what to check and never diagnoses.</p></div></div>
        <div class="set__row set__links"><a class="linkbtn" href="/">Website</a><a class="linkbtn" href="/security.html">Security</a><a class="linkbtn" href="/privacy.html">Privacy</a><a class="linkbtn" href="/terms.html">Terms</a><a class="linkbtn" href="${REPO_URL}">Source code</a></div>
      </section>
    </div>`;
  ctx.view.querySelectorAll<HTMLButtonElement>('[data-set-lang]').forEach((b) => b.addEventListener('click', async () => { await ctx.repo.setSetting('lang', b.dataset.setLang); await ctx.render(); }));
}
