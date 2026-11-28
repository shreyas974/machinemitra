// Home: every machine and its last check, or a first-run welcome with the three steps.

import { sparkline, waveArt } from '../charts';
import type { Check, Machine } from '../repo';
import { ctx } from '../state';
import { chip, countUp, esc, icon, initials, plural, when } from '../ui';

type Row = { m: Machine; checks: Check[]; last: Check | null };
const ORDER = { alert: 0, watch: 1, healthy: 2, none: 3 } as const;

export async function vMachines() {
  const machines = await ctx.repo.machines();
  const where = ctx.account ? (ctx.account.verified ? 'Checks run on this phone; results sync to your account.' : 'Checks run on this phone. Verify your email to sync.') : 'Checks run on this phone. Nothing is uploaded.';
  if (!machines.length) return welcome();

  const rows: Row[] = [];
  let alerts7 = 0, today = 0;
  for (const m of machines) {
    const checks = await ctx.repo.checks(m.id);
    alerts7 += checks.filter((c) => c.status !== 'healthy' && Date.now() - c.ts < 7 * 864e5).length;
    today += checks.filter((c) => new Date(c.ts).toDateString() === new Date().toDateString()).length;
    rows.push({ m, checks, last: checks[checks.length - 1] || null });
  }
  rows.sort((a, b) => ORDER[a.last?.status || 'none'] - ORDER[b.last?.status || 'none'] || a.m.name.localeCompare(b.m.name));
  const count = { healthy: 0, watch: 0, alert: 0, none: 0 };
  for (const r of rows) count[r.last?.status || 'none']++;
  const pct = (n: number) => `${((n / rows.length) * 100).toFixed(2)}%`;

  ctx.view.innerHTML = `
    <div class="page-head"><div class="row row--between"><h1>Machines</h1><a class="btn btn--primary" href="#/add">${icon.plus}Add a machine</a></div><p class="muted">${where}</p></div>
    <div class="tiles">
      <div class="tile"><b data-count="${machines.length}">${machines.length}</b><span>${machines.length === 1 ? 'machine' : 'machines'}</span></div>
      <div class="tile ${alerts7 ? 'tile--alert' : ''}"><b data-count="${alerts7}">${alerts7}</b><span>${alerts7 === 1 ? 'alert' : 'alerts'} in 7 days</span></div>
      <div class="tile"><b data-count="${today}">${today}</b><span>${today === 1 ? 'check' : 'checks'} today</span></div>
    </div>
    <div class="fleet" role="img" aria-label="${count.healthy} healthy, ${count.watch} to watch, ${count.alert} on alert, ${count.none} without a check">
      <i class="fleet__ok" style="width:${pct(count.healthy)}"></i><i class="fleet__watch" style="width:${pct(count.watch)}"></i><i class="fleet__bad" style="width:${pct(count.alert)}"></i><i class="fleet__none" style="width:${pct(count.none)}"></i>
    </div>
    <p class="fleet__key"><span class="k k--ok">${count.healthy} healthy</span><span class="k k--watch">${count.watch} watch</span><span class="k k--bad">${count.alert} alert</span>${count.none ? `<span class="k">${count.none} not checked</span>` : ''}</p>
    <div class="mlist">${rows.map(({ m, checks, last }, i) => `
      <a class="mcard rise" style="--i:${i}" href="#/machine/${m.id}">
        <span class="mcard__ic ${last ? `is-${last.status}` : ''}" aria-hidden="true">${esc(initials(m.name))}</span>
        <span style="min-width:0"><span class="mcard__name">${esc(m.name)}</span>${m.sample ? ' <span class="sample-tag">Sample</span>' : ''}<span class="mcard__meta">${esc([m.type, m.location].filter(Boolean).join(' · '))}${last ? ` · ${when(last.ts)}` : ''}</span></span>
        <span class="mcard__right">${!m.hasModel ? '<span class="chip chip--new">Not enrolled</span>' : last ? `${chip(last.status)}<span class="mono small">${last.ratio.toFixed(2)}×</span>` : '<span class="chip chip--new">No checks yet</span>'}</span>
        ${checks.length > 1 ? `<span class="mcard__spark">${sparkline(checks)}</span>` : ''}
      </a>`).join('')}</div>
    ${machines.some((m) => m.sample) ? '' : '<p class="note" style="margin-top:20px"><button class="linkbtn" data-action="sample">Add the sample machine</button> to see a full check without recording.</p>'}`;
  countUp(ctx.view);
}

function welcome() {
  const signIn = ctx.account ? '' : `<a class="welcome__acct" href="/signin/?next=/app/">${icon.cloud}<span><b>Keep machines on every phone</b><span>Sign in with Google or email to sync. Optional.</span></span></a>`;
  ctx.view.innerHTML = `
    <section class="welcome">
      <div class="welcome__art">${waveArt()}</div>
      <p class="eyebrow">Welcome${ctx.account?.name ? `, ${esc(ctx.account.name.split(' ')[0])}` : ''}</p>
      <h1>Hear a machine change before it stops</h1>
      <p class="muted welcome__lead">MachineMitra learns how each machine sounds when it runs well, then checks it in 10 seconds whenever you like.</p>
      <ol class="steps3">
        <li class="rise" style="--i:0"><span class="steps3__n">1</span><span><b>Record its healthy sound</b><span>3 to 5 clips of 10 seconds</span></span></li>
        <li class="rise" style="--i:1"><span class="steps3__n">2</span><span><b>Check it any time</b><span>Healthy, watch or alert, in seconds</span></span></li>
        <li class="rise" style="--i:2"><span class="steps3__n">3</span><span><b>Act on the ticket</b><span>What to check, in Hindi or English</span></span></li>
      </ol>
      <div class="row"><a class="btn btn--primary btn--lg" href="#/add">${icon.plus}Add a machine</a><button class="btn btn--secondary btn--lg" data-action="sample">${icon.wave}Try a sample machine</button></div>
      <p class="note">The sample machine uses a synthetic fan sound, so you can see a full check and a ticket without a machine nearby. ${plural(7, 'check')} and one alert are added.</p>
      ${signIn}
    </section>`;
}
