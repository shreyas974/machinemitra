// One machine: its details form, and its page with the trend, history and healthy memory.

import { trendChart } from '../charts';
import { chartWidth, ctx, go } from '../state';
import { chip, esc, icon, when } from '../ui';

export const TYPES = ['Fan', 'Motor', 'Pump', 'Compressor', 'Lathe', 'CNC spindle', 'Grinder', 'Blower', 'Other'];
export const ENROLL_TARGET = 5, ENROLL_MIN = 3;

export async function vForm(id?: string) {
  const m = id ? await ctx.repo.machine(id) : undefined;
  if (id && !m) return go('#/');
  const v = (k: 'name' | 'location' | 'rpm' | 'service') => esc(m?.[k] ?? '');
  ctx.view.innerHTML = `<a class="back" href="${id ? `#/machine/${id}` : '#/'}">${icon.back}Back</a>
    <div class="page-head"><h1>${id ? 'Edit machine' : 'Add a machine'}</h1><p class="muted">${id ? 'Change its details. Its healthy sound stays as learned.' : 'Next, you will record it running well.'}</p></div>
    <form class="card form" id="mform" novalidate>
      <div class="field"><label for="f-name">Machine name</label><input id="f-name" name="name" required maxlength="40" autocomplete="off" value="${v('name')}" aria-describedby="f-name-err"><span class="err" id="f-name-err" hidden>Write a name, such as Lathe 2 or Compressor A.</span></div>
      <div class="field2">
        <div class="field"><label for="f-type">Type</label><select id="f-type" name="type">${TYPES.map((t) => `<option ${t === (m?.type || 'Motor') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="f-loc">Location</label><input id="f-loc" name="location" maxlength="40" value="${v('location')}"><span class="hint">Optional, such as Bay 2</span></div>
      </div>
      <div class="field2">
        <div class="field"><label for="f-rpm">Rated speed (RPM)</label><input id="f-rpm" name="rpm" inputmode="numeric" maxlength="6" value="${v('rpm')}"><span class="hint">Optional</span></div>
        <div class="field"><label for="f-svc">Last service</label><input id="f-svc" name="service" maxlength="20" value="${v('service')}"><span class="hint">Optional, such as 12 Oct 2026</span></div>
      </div>
      <div class="row"><button class="btn btn--primary btn--lg" type="submit">${id ? 'Save changes' : 'Save and record its sound'}</button><a class="btn btn--ghost btn--lg" href="${id ? `#/machine/${id}` : '#/'}">Cancel</a></div>
    </form>`;
  const form = document.getElementById('mform') as HTMLFormElement;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form), name = String(fd.get('name') || '').trim();
    const err = document.getElementById('f-name-err')!, inp = document.getElementById('f-name') as HTMLInputElement;
    if (!name) { err.hidden = false; inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
    const s = (k: string) => String(fd.get(k) || '').trim();
    const saved = await ctx.repo.saveMachine({ ...(m || {}), name, type: s('type') || 'Other', location: s('location'), rpm: s('rpm').replace(/\D/g, '').slice(0, 6), service: s('service') });
    go(id ? `#/machine/${id}` : `#/enroll/${saved.id}`);
  });
}

export async function vMachine(id: string) {
  const m = await ctx.repo.machine(id);
  if (!m) return go('#/');
  const checks = await ctx.repo.checks(m.id);
  const last = checks[checks.length - 1] || null;
  const clips = await ctx.repo.clips(m.id);
  const head = `<a class="back" href="#/">${icon.back}Machines</a>
    <div class="page-head"><div class="row row--between"><h1>${esc(m.name)}</h1>${last ? chip(last.status) : ''}</div><p class="muted">${esc([m.type, m.location, m.rpm && `${m.rpm} RPM`, m.service && `serviced ${m.service}`].filter(Boolean).join(' · '))}${m.sample ? ' · sample machine with a synthetic sound' : ''}</p></div>`;
  const manage = `<button class="btn btn--ghost" data-action="delete-machine" data-id="${m.id}">Delete machine</button>`;
  if (!m.hasModel) {
    ctx.view.innerHTML = `${head}
      <section class="card stack"><h2>Learn its healthy sound</h2><p class="muted">Record ${ENROLL_MIN} to ${ENROLL_TARGET} clips of 10 seconds while ${esc(m.name)} runs normally, from one spot 20 to 30 cm away. ${clips.length ? `${clips.length} saved so far on this phone.` : ''}</p>
      <div class="row"><a class="btn btn--primary btn--lg" href="#/enroll/${m.id}">${icon.mic}Record healthy clips</a></div></section>
      <div class="row" style="margin-top:24px"><a class="btn btn--ghost" href="#/edit/${m.id}">Edit details</a>${manage}</div>`;
    return;
  }
  const n = m.nClips || 0;
  ctx.view.innerHTML = `${head}
    <div class="stack">
      <a class="btn btn--primary btn--lg btn--block" href="#/check/${m.id}">${icon.mic}Check now</a>
      <div class="stats">
        <div class="stat"><b>${last ? `${last.ratio.toFixed(2)}×` : '—'}</b><span>last check</span></div>
        <div class="stat"><b>${n}</b><span>healthy ${n === 1 ? 'clip' : 'clips'}</span></div>
        <div class="stat"><b>${checks.length}</b><span>${checks.length === 1 ? 'check' : 'checks'}</span></div>
      </div>
      ${checks.length ? `<section class="card"><div class="card__head"><h2>Score against the alert line</h2><span class="note">1.0 = alert line</span></div>${trendChart(checks, chartWidth(false))}</section>` : '<section class="card"><h2>No checks yet</h2><p class="muted">Record 10 seconds from the same spot as before to see how it sounds today.</p></section>'}
      ${checks.length ? `<section class="card"><div class="card__head"><h2>History</h2></div><ul class="hist">${[...checks].reverse().slice(0, 12).map((c) => `<li><a href="#/result/${c.id}"><span>${when(c.ts)}${c.source === 'sample' ? ' <span class="sample-tag">sample sound</span>' : ''}${c.device && ctx.account ? ` <span class="note">· ${esc(c.device)}</span>` : ''}</span><span class="mono">${c.ratio.toFixed(2)}×</span>${chip(c.status)}</a></li>`).join('')}</ul></section>` : ''}
      <section class="card stack"><h2>Its healthy memory</h2><p class="muted">Learned from ${n} healthy clips${m.enrolledAt ? `, first on ${new Date(m.enrolledAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}. ${clips.length < n ? 'It was learned on another phone, where its clips are kept: add healthy clips on that phone. Checks work here as usual.' : 'Add a clip whenever it runs well in a different setting, such as another speed or load.'}</p>
        <div class="row">${clips.length < n ? '' : `<a class="btn btn--secondary" href="#/enroll/${m.id}">${icon.plus}Add a healthy clip</a>`}<a class="btn btn--ghost" href="#/edit/${m.id}">Edit details</a>${manage}</div></section>
    </div>`;
}
