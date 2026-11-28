// MachineMitra app: views, routing and the record → score → ticket flow. Everything runs on this device;
// a MachineMitra server, when one answers at ../api, only writes tickets with its LLM.

import * as db from './db.js';
import { SR, checkClip, bandLabel, N_BANDS } from './dsp.js';
import { features, fit, score, status, explain } from './model.js';
import { factsFor, writeTicket, ticketText, SEVERITY } from './agent.js';
import { Recorder, decodeFile } from './recorder.js';
import { fanSound } from './synth.js';

const view = document.getElementById('view');
const TYPES = ['Fan', 'Motor', 'Pump', 'Compressor', 'Lathe', 'CNC spindle', 'Grinder', 'Blower', 'Other'];
const ENROLL_TARGET = 5, ENROLL_MIN = 3, SECONDS = 10;
let server = null;
let active = null; // a running recorder, cancelled when the route changes

// ---------------------------------------------------------------- helpers
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>',
  eye: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
  wave: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h2M6 8v8M10 5v14M14 8v8M18 10v4M22 12h-2"/></svg>',
};
const STATUS_TEXT = { healthy: 'Healthy', watch: 'Watch', alert: 'Alert' };
const chip = (s) => `<span class="chip chip--${s}">${STATUS_TEXT[s]}</span>`;
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'M';
const when = (ts) => {
  const d = new Date(ts), now = new Date(), mins = Math.round((now - d) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Today ${time}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${time}`;
};
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('is-on'), 2600); }
function confirmDialog(title, text, ok = 'Delete') {
  const d = document.getElementById('dlg');
  document.getElementById('dlg-h').textContent = title; document.getElementById('dlg-p').textContent = text; document.getElementById('dlg-ok').textContent = ok;
  return new Promise((resolve) => { d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }); d.showModal(); });
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------------------------------------------------------------- data
async function machineState(m) {
  const checks = (await db.byMachine('checks', m.id)).sort((a, b) => a.ts - b.ts);
  const last = checks[checks.length - 1] || null;
  return { checks, last };
}
async function relearn(machine) {
  const clips = await db.byMachine('clips', machine.id);
  const t0 = performance.now();
  const model = fit(clips.map((c) => c.f), machine.id);
  machine.model = model; machine.enrolledAt = machine.enrolledAt || Date.now(); machine.nClips = clips.length;
  await db.put('machines', machine);
  return { model, ms: performance.now() - t0, n: clips.length };
}
async function runCheck(machine, y, source) {
  const f = features(y);
  const s = score(machine.model, f);
  const st = status(s.ratio);
  const exp = explain(machine.model, f);
  const id = await db.put('checks', { machineId: machine.id, ts: Date.now(), ratio: s.ratio, patternRatio: s.patternRatio, bandRatio: s.bandRatio, status: st, explanation: exp, source, f });
  if (st !== 'healthy') await makeTicket(machine, id, await db.setting('lang', 'en'));
  return id;
}
async function makeTicket(machine, checkId, language) {
  const check = await db.get('checks', checkId);
  const history = (await db.byMachine('checks', machine.id)).sort((a, b) => a.ts - b.ts);
  const facts = factsFor(machine, check, history);
  const { ticket, source } = await writeTicket(facts, language, server);
  const existing = (await db.byMachine('tickets', machine.id)).find((t) => t.checkId === checkId);
  const rec = { ...(existing || {}), machineId: machine.id, checkId, ts: existing?.ts || Date.now(), ticket, source, facts, done: existing?.done || false, ticked: existing?.ticked || [] };
  return db.put('tickets', rec);
}

// ---------------------------------------------------------------- charts (inline SVG)
function sparkline(checks) {
  const pts = checks.slice(-12);
  if (pts.length < 2) return '';
  const w = 300, h = 36, max = Math.max(1.6, ...pts.map((c) => c.ratio)), x = (i) => (i / (pts.length - 1)) * (w - 8) + 4, y = (r) => h - 4 - (r / max) * (h - 8);
  const d = pts.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(c.ratio).toFixed(1)}`).join(' ');
  const dots = pts.map((c, i) => (c.status === 'healthy' ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(c.ratio).toFixed(1)}" r="3" fill="${c.status === 'alert' ? '#b42318' : '#8a5d00'}"/>`)).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${w}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" stroke="#b42318" stroke-opacity=".35" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="#232323" stroke-width="1.6" vector-effect="non-scaling-stroke"/>${dots}</svg>`;
}
const chartWidth = (half) => { const w = view.clientWidth - 40 - 2; return Math.max(280, Math.round(half && view.clientWidth >= 760 ? (w - 16) / 2 - 40 : w - 40)); };
function trendChart(checks) {
  const pts = checks.slice(-14);
  const w = chartWidth(false), h = 190, left = 34, bottom = 24, topPad = 18;
  const cap = Math.max(2, Math.min(3, Math.max(...pts.map((c) => c.ratio)) * 1.05));
  const slot = (w - left) / Math.max(pts.length, 1), bw = Math.min(40, slot - 10);
  const y = (r) => h - bottom - (Math.min(r, cap) / cap) * (h - bottom - topPad);
  const bars = pts.map((c, i) => {
    const x = left + i * slot + (slot - bw) / 2;
    const col = c.status === 'alert' ? '#b42318' : c.status === 'watch' ? '#b07a12' : '#c9cec9';
    const over = c.ratio > cap ? `<text x="${(x + bw / 2).toFixed(1)}" y="${(y(c.ratio) - 5).toFixed(1)}" font-size="12" text-anchor="middle" fill="#232323" font-family="JetBrains Mono, monospace">${c.ratio.toFixed(1)}×</text>` : '';
    return `<a href="#/result/${c.id}" aria-label="${when(c.ts)}: ${c.ratio.toFixed(2)} times the alert line"><rect x="${x.toFixed(1)}" y="${y(c.ratio).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, h - bottom - y(c.ratio)).toFixed(1)}" rx="5" fill="${col}"></rect>${over}</a>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Score of the last ${pts.length} checks against the alert line">
    <line x1="${left}" x2="${w}" y1="${y(1).toFixed(1)}" y2="${y(1).toFixed(1)}" stroke="#b42318" stroke-dasharray="4 4" stroke-opacity=".65"/>
    <text x="0" y="${(y(1) + 4).toFixed(1)}" font-size="12" fill="#5d5d5d" font-family="JetBrains Mono, monospace">1.0</text>
    <text x="0" y="${(y(2) + 4).toFixed(1)}" font-size="12" fill="#5d5d5d" font-family="JetBrains Mono, monospace">2.0</text>
    <line x1="${left}" x2="${w}" y1="${h - bottom}" y2="${h - bottom}" stroke="rgba(35,35,35,.16)"/>
    ${bars}
    <text x="${left}" y="${h - 5}" font-size="12" fill="#5d5d5d">older</text><text x="${w}" y="${h - 5}" font-size="12" fill="#5d5d5d" text-anchor="end">latest</text>
  </svg>`;
}
function bandChart(exp) {
  const w = chartWidth(true), h = 200, left = 36, top = 10, bottom = 26, lo = -12, hi = 18;
  const y = (d) => top + ((hi - Math.max(lo, Math.min(hi, d))) / (hi - lo)) * (h - top - bottom);
  const slot = (w - left) / N_BANDS, bw = Math.max(4, slot - 5);
  const area = exp.spread.map((s, i) => `<rect x="${(left + i * slot).toFixed(1)}" y="${y(2 * s).toFixed(1)}" width="${slot.toFixed(1)}" height="${(y(-2 * s) - y(2 * s)).toFixed(1)}" fill="#2fbf71" fill-opacity=".14"/>`).join('');
  const bars = exp.delta.map((d, i) => {
    const out = Math.abs(d) > 2 * exp.spread[i];
    const y0 = Math.min(y(d), y(0)), hh = Math.max(1.5, Math.abs(y(d) - y(0)));
    return `<rect x="${(left + i * slot + 2.5).toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="2.5" fill="${out ? '#b42318' : '#7d827d'}"><title>${bandLabel(i)}: ${d > 0 ? '+' : ''}${d.toFixed(1)} dB</title></rect>`;
  }).join('');
  const ticks = [-10, 0, 10].map((v) => `<text x="0" y="${(y(v) + 4).toFixed(1)}" font-size="12" fill="#5d5d5d" font-family="JetBrains Mono, monospace">${v > 0 ? '+' : ''}${v}</text>`).join('');
  const labels = [0, 8, 15].map((i, k) => `<text x="${(left + i * slot + (k === 2 ? slot : 0)).toFixed(1)}" y="${h - 6}" font-size="12" fill="#5d5d5d" text-anchor="${k === 2 ? 'end' : 'start'}">${k === 2 ? '8 kHz' : bandLabel(i).split('–')[0]}</text>`).join('');
  return `<svg class="bands" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Change in each of 16 frequency bands, in dB, against the healthy baseline; the green band is the normal range">
    ${area}<line x1="${left}" x2="${w}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="rgba(35,35,35,.35)"/>${bars}${ticks}${labels}
  </svg><p class="note" style="margin-top:6px">dB change per frequency band. Green: its normal range. Red: outside it.</p>`;
}

// ---------------------------------------------------------------- views
async function vMachines() {
  const machines = await db.all('machines');
  const rows = [];
  let alerts7 = 0, today = 0;
  for (const m of machines) {
    const st = await machineState(m);
    alerts7 += st.checks.filter((c) => c.status !== 'healthy' && Date.now() - c.ts < 7 * 864e5).length;
    today += st.checks.filter((c) => new Date(c.ts).toDateString() === new Date().toDateString()).length;
    rows.push({ m, ...st });
  }
  const order = { alert: 0, watch: 1, healthy: 2, none: 3 };
  rows.sort((a, b) => order[a.last?.status || 'none'] - order[b.last?.status || 'none'] || a.m.name.localeCompare(b.m.name));
  if (!machines.length) {
    view.innerHTML = `
      <div class="page-head"><h1>Machines</h1><p class="muted">Checks run on this phone. Nothing is uploaded.</p></div>
      <section class="card empty">
        <svg class="wave" viewBox="0 0 360 64" aria-hidden="true">${Array.from({ length: 60 }, (_, i) => { const h = 8 + Math.abs(Math.sin(i * 0.55) * 26 + Math.sin(i * 1.7) * 12); return `<rect x="${i * 6}" y="${32 - h / 2}" width="3" height="${h}" rx="1.5" fill="${i > 38 && i < 44 ? '#b42318' : '#232323'}" opacity="${i > 38 && i < 44 ? 1 : 0.8}"/>`; }).join('')}</svg>
        <h2>Add your first machine</h2>
        <p class="muted">Name it, then record 3 to 5 clips of 10 seconds while it runs well. MachineMitra learns that sound and checks every new recording against it.</p>
        <div class="row"><a class="btn btn--primary btn--lg" href="#/add">${icon.plus}Add a machine</a><button class="btn btn--secondary btn--lg" data-action="sample">Try a sample machine</button></div>
        <p class="note">The sample machine uses a synthetic fan sound, so you can see a full check and a ticket without a machine nearby.</p>
      </section>`;
    return;
  }
  view.innerHTML = `
    <div class="page-head"><div class="row row--between"><h1>Machines</h1><a class="btn btn--primary" href="#/add">${icon.plus}Add a machine</a></div><p class="muted">Checks run on this phone. Nothing is uploaded.</p></div>
    <div class="tiles">
      <div class="tile"><b>${machines.length}</b><span>${machines.length === 1 ? 'machine' : 'machines'}</span></div>
      <div class="tile ${alerts7 ? 'tile--alert' : ''}"><b>${alerts7}</b><span>${alerts7 === 1 ? 'alert' : 'alerts'} in 7 days</span></div>
      <div class="tile"><b>${today}</b><span>${today === 1 ? 'check' : 'checks'} today</span></div>
    </div>
    <div class="mlist">${rows.map(({ m, checks, last }) => `
      <a class="mcard" href="#/machine/${m.id}">
        <span class="mcard__ic" aria-hidden="true">${esc(initials(m.name))}</span>
        <span style="min-width:0"><span class="mcard__name">${esc(m.name)}</span>${m.sample ? ' <span class="sample-tag">Sample</span>' : ''}<span class="mcard__meta">${esc([m.type, m.location].filter(Boolean).join(' · '))}${last ? ` · ${when(last.ts)}` : ''}</span></span>
        <span class="mcard__right">${!m.model ? '<span class="chip chip--new">Not enrolled</span>' : last ? `${chip(last.status)}<span class="mono small">${last.ratio.toFixed(2)}×</span>` : '<span class="chip chip--new">No checks yet</span>'}</span>
        ${checks.length > 1 ? `<span class="mcard__spark">${sparkline(checks)}</span>` : ''}
      </a>`).join('')}</div>
    ${machines.some((m) => m.sample) ? '' : '<p class="note" style="margin-top:20px"><button class="linkbtn" data-action="sample">Add the sample machine</button> to see a full check without recording.</p>'}`;
}

function machineForm(m = {}) {
  return `
    <form class="card form" id="mform" novalidate>
      <div class="field"><label for="f-name">Machine name</label><input id="f-name" name="name" required maxlength="40" autocomplete="off" value="${esc(m.name)}" aria-describedby="f-name-err"><span class="err" id="f-name-err" hidden>Write a name, such as Lathe 2 or Compressor A.</span></div>
      <div class="field2">
        <div class="field"><label for="f-type">Type</label><select id="f-type" name="type">${TYPES.map((t) => `<option ${t === (m.type || 'Motor') ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="f-loc">Location</label><input id="f-loc" name="location" maxlength="40" value="${esc(m.location)}"><span class="hint">Optional, such as Bay 2</span></div>
      </div>
      <div class="field2">
        <div class="field"><label for="f-rpm">Rated speed (RPM)</label><input id="f-rpm" name="rpm" inputmode="numeric" maxlength="6" value="${esc(m.rpm)}"><span class="hint">Optional</span></div>
        <div class="field"><label for="f-svc">Last service</label><input id="f-svc" name="service" maxlength="20" value="${esc(m.service)}"><span class="hint">Optional, such as 12 Oct 2026</span></div>
      </div>
      <div class="row"><button class="btn btn--primary btn--lg" type="submit">${m.id ? 'Save changes' : 'Save and record its sound'}</button><a class="btn btn--ghost btn--lg" href="${m.id ? `#/machine/${m.id}` : '#/'}">Cancel</a></div>
    </form>`;
}
async function vAdd(id) {
  const m = id ? await db.get('machines', +id) : {};
  view.innerHTML = `<a class="back" href="${id ? `#/machine/${id}` : '#/'}">${icon.back}Back</a><div class="page-head"><h1>${id ? 'Edit machine' : 'Add a machine'}</h1><p class="muted">${id ? 'Change its details. Its healthy sound stays as learned.' : 'Next, you will record it running well.'}</p></div>${machineForm(m)}`;
  const form = document.getElementById('mform');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form), name = String(fd.get('name') || '').trim();
    const err = document.getElementById('f-name-err'), inp = document.getElementById('f-name');
    if (!name) { err.hidden = false; inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
    const rec = { ...m, name, type: fd.get('type'), location: String(fd.get('location') || '').trim(), rpm: String(fd.get('rpm') || '').trim(), service: String(fd.get('service') || '').trim(), createdAt: m.createdAt || Date.now() };
    const newId = await db.put('machines', rec);
    location.hash = id ? `#/machine/${id}` : `#/enroll/${newId}`;
  });
}

async function vMachine(id) {
  const m = await db.get('machines', +id);
  if (!m) { location.hash = '#/'; return; }
  const { checks, last } = await machineState(m);
  const clips = await db.byMachine('clips', m.id);
  const head = `<a class="back" href="#/">${icon.back}Machines</a>
    <div class="page-head"><div class="row row--between"><h1>${esc(m.name)}</h1>${last ? chip(last.status) : ''}</div><p class="muted">${esc([m.type, m.location, m.rpm && `${m.rpm} RPM`, m.service && `serviced ${m.service}`].filter(Boolean).join(' · '))}${m.sample ? ' · sample machine with a synthetic sound' : ''}</p></div>`;
  if (!m.model) {
    view.innerHTML = `${head}
      <section class="card stack"><h2>Learn its healthy sound</h2><p class="muted">Record ${ENROLL_MIN} to ${ENROLL_TARGET} clips of 10 seconds while ${esc(m.name)} runs normally, from one spot 20 to 30 cm away. ${clips.length ? `${clips.length} saved so far.` : ''}</p>
      <div class="row"><a class="btn btn--primary btn--lg" href="#/enroll/${m.id}">${icon.mic}Record healthy clips</a></div></section>
      <div class="row" style="margin-top:24px"><a class="btn btn--ghost" href="#/edit/${m.id}">Edit details</a><button class="btn btn--ghost" data-action="delete-machine" data-id="${m.id}">Delete machine</button></div>`;
    return;
  }
  view.innerHTML = `${head}
    <div class="stack">
      <a class="btn btn--primary btn--lg btn--block" href="#/check/${m.id}">${icon.mic}Check now</a>
      <div class="stats">
        <div class="stat"><b>${last ? `${last.ratio.toFixed(2)}×` : '—'}</b><span>last check</span></div>
        <div class="stat"><b>${m.model.nClips}</b><span>healthy ${m.model.nClips === 1 ? 'clip' : 'clips'}</span></div>
        <div class="stat"><b>${checks.length}</b><span>${checks.length === 1 ? 'check' : 'checks'}</span></div>
      </div>
      ${checks.length ? `<section class="card"><div class="card__head"><h2>Score against the alert line</h2><span class="note">1.0 = alert line</span></div>${trendChart(checks)}</section>` : '<section class="card"><h2>No checks yet</h2><p class="muted">Record 10 seconds from the same spot as before to see how it sounds today.</p></section>'}
      ${checks.length ? `<section class="card"><div class="card__head"><h2>History</h2></div><ul class="hist">${[...checks].reverse().slice(0, 12).map((c) => `<li><a href="#/result/${c.id}"><span>${when(c.ts)}${c.source === 'sample' ? ' <span class="sample-tag">sample sound</span>' : ''}</span><span class="mono">${c.ratio.toFixed(2)}×</span>${chip(c.status)}</a></li>`).join('')}</ul></section>` : ''}
      <section class="card stack"><h2>Its healthy memory</h2><p class="muted">Learned from ${m.model.nClips} healthy clips${m.enrolledAt ? `, first on ${new Date(m.enrolledAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}. Add a clip whenever it runs well in a different setting, such as another speed or load.</p>
        <div class="row"><a class="btn btn--secondary" href="#/enroll/${m.id}">${icon.plus}Add a healthy clip</a><a class="btn btn--ghost" href="#/edit/${m.id}">Edit details</a><button class="btn btn--ghost" data-action="delete-machine" data-id="${m.id}">Delete machine</button></div></section>
    </div>`;
}

// ---- recording screen (enroll and check share it)
function waveDraw(canvas, buf) {
  const ctx = canvas.getContext('2d'), w = canvas.width = canvas.clientWidth * devicePixelRatio, h = canvas.height = canvas.clientHeight * devicePixelRatio;
  ctx.clearRect(0, 0, w, h);
  const n = 64, step = Math.floor(buf.length / n), bw = w / n;
  ctx.fillStyle = '#232323';
  for (let i = 0; i < n; i++) {
    let p = 0; for (let k = 0; k < step; k++) p = Math.max(p, Math.abs(buf[i * step + k]));
    const bh = Math.max(3 * devicePixelRatio, Math.min(1, p * 4) * h * 0.9);
    ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(i * bw + bw * 0.25, (h - bh) / 2, bw * 0.5, bh, bw * 0.25) : ctx.rect(i * bw + bw * 0.25, (h - bh) / 2, bw * 0.5, bh); ctx.fill();
  }
}
async function vRecord(id, mode) {
  const m = await db.get('machines', +id);
  if (!m) { location.hash = '#/'; return; }
  if (mode === 'check' && !m.model) { location.hash = `#/enroll/${m.id}`; return; }
  const clips = await db.byMachine('clips', m.id);
  const enrolled = !!m.model;
  const n = clips.length;
  const title = mode === 'check' ? `Check ${esc(m.name)}` : enrolled ? `Add a healthy clip` : `Healthy clip ${Math.min(n + 1, ENROLL_TARGET)} of ${ENROLL_TARGET}`;
  const sub = mode === 'check' ? 'Record 10 seconds from the same spot as its healthy clips.' : `Record ${esc(m.name)} while it runs normally.`;
  const C = 2 * Math.PI * 58;
  view.innerHTML = `<a class="back" href="#/machine/${m.id}">${icon.back}${esc(m.name)}</a>
    <div class="page-head"><h1>${title}</h1><p class="muted">${sub}</p></div>
    <div class="grid2">
      <section class="card rec">
        ${mode === 'enroll' && !enrolled ? `<div class="steps" aria-label="${n} of ${ENROLL_TARGET} clips saved">${Array.from({ length: ENROLL_TARGET }, (_, i) => `<i class="${i < n ? 'is-done' : i === n ? 'is-now' : ''}"></i>`).join('')}</div>` : ''}
        <button class="rec__btn" id="recbtn" aria-label="Start recording">
          <svg class="ring" viewBox="0 0 132 132" aria-hidden="true"><circle class="ring__bg" cx="66" cy="66" r="58"/><circle class="ring__fg" id="ring" cx="66" cy="66" r="58" stroke-dasharray="${C}" stroke-dashoffset="${C}"/></svg>
          <span class="rec__core"></span>
        </button>
        <div class="rec__time mono" id="rectime">0:00 / 0:${SECONDS}</div>
        <canvas class="rec__wave" id="recwave" aria-hidden="true"></canvas>
        <p class="rec__level" id="reclevel" role="status">Tap the button and hold the phone still.</p>
      </section>
      <div class="stack">
        <section class="card"><h2 style="margin-bottom:12px">For a fair comparison</h2>
          <ul class="tips">
            <li>${icon.check}<span>Same spot every time, 20 to 30 cm from the machine</span></li>
            <li>${icon.check}<span>Phone held still or resting on a steady surface</span></li>
            <li>${icon.check}<span>Other machines nearby in their usual state</span></li>
            <li>${icon.check}<span>Never touch moving parts while recording</span></li>
          </ul></section>
        <section class="card alt"><h2>No machine nearby?</h2>
          <p class="muted small">Upload a recording, or use a synthetic sample fan sound to try the app.</p>
          <div class="alt__row">
            <label class="btn btn--secondary" for="upload">${icon.upload}Upload a recording</label><input type="file" id="upload" accept="audio/*" hidden>
            <button class="btn btn--secondary" data-sample="healthy">${icon.wave}Sample: running well</button>
            ${mode === 'check' ? `<button class="btn btn--secondary" data-sample="fault">${icon.wave}Sample: bearing fault</button>` : ''}
          </div></section>
        ${mode === 'enroll' && !enrolled && n >= ENROLL_MIN ? `<section class="card stack"><h2>${n} clips saved</h2><p class="muted small">${n < ENROLL_TARGET ? `You can learn now, or record ${ENROLL_TARGET - n} more for a steadier alert line.` : 'Ready to learn.'}</p><button class="btn btn--primary btn--lg" data-action="learn" data-id="${m.id}">Learn its healthy sound</button></section>` : ''}
      </div>
    </div>`;
  const btn = document.getElementById('recbtn'), ring = document.getElementById('ring'), tEl = document.getElementById('rectime'), lvl = document.getElementById('reclevel'), wave = document.getElementById('recwave');
  waveDraw(wave, new Float32Array(1024));
  const handle = async (y, source) => {
    const problem = checkClip(y);
    if (problem) { lvl.textContent = problem; lvl.className = 'rec__level is-low'; return; }
    lvl.innerHTML = '<span class="spinner" style="display:inline-block;vertical-align:middle;margin-right:8px"></span>Scoring on this phone…';
    await nextFrame();
    if (mode === 'check') {
      const cid = await runCheck(m, y, source);
      location.hash = `#/result/${cid}`;
    } else {
      await db.put('clips', { machineId: m.id, ts: Date.now(), source, f: features(y) });
      if (m.model) { const r = await relearn(m); toast(`Added. Learned again from ${r.n} healthy clips.`); location.hash = `#/machine/${m.id}`; }
      else { const count = n + 1; toast(`Clip ${count} saved`); if (count >= ENROLL_TARGET) { await learnNow(m.id); } else { render(); } }
    }
  };
  btn.addEventListener('click', async () => {
    if (active) { return; }
    btn.classList.add('is-on'); btn.setAttribute('aria-label', 'Recording');
    lvl.textContent = 'Recording… keep the phone still'; lvl.className = 'rec__level';
    const rec = new Recorder({
      seconds: SECONDS,
      onTick: (t) => { ring.style.strokeDashoffset = String(C * (1 - t / SECONDS)); tEl.textContent = `0:${String(Math.floor(t)).padStart(2, '0')} / 0:${SECONDS}`; },
      onLevel: (peak, buf) => {
        waveDraw(wave, buf);
        if (peak < 0.01) { lvl.textContent = 'Very quiet: move a little closer'; lvl.className = 'rec__level is-low'; }
        else if (peak > 0.98) { lvl.textContent = 'Too loud: move a little away'; lvl.className = 'rec__level is-high'; }
        else { lvl.textContent = 'Recording… keep the phone still'; lvl.className = 'rec__level'; }
      },
    });
    active = rec;
    try {
      await rec.start();
      const y = await rec.finish();
      active = null; btn.classList.remove('is-on');
      await handle(y, 'mic');
    } catch (e) {
      active = null; btn.classList.remove('is-on'); rec.cancel();
      lvl.textContent = e?.name === 'NotAllowedError' ? 'Microphone blocked. Allow it in the browser settings, or upload a recording.' : (e?.message || 'Could not record. Try uploading a recording.');
      lvl.className = 'rec__level is-low';
    }
  });
  document.getElementById('upload').addEventListener('change', async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    lvl.textContent = 'Reading the recording…';
    try { await handle(await decodeFile(file), 'upload'); } catch { lvl.textContent = 'That file could not be read. Try a WAV or M4A recording.'; lvl.className = 'rec__level is-low'; }
  });
  view.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', async () => {
    const seedBase = mode === 'check' ? 1000 + Math.floor(Math.random() * 1000) : 100 + n;
    await handle(fanSound({ seed: seedBase, fault: b.dataset.sample === 'fault' }), 'sample');
  }));
}
async function learnNow(id) {
  const m = await db.get('machines', +id);
  view.innerHTML = '<section class="card rec"><span class="spinner"></span><p>Learning its healthy sound…</p></section>';
  await nextFrame();
  try {
    const r = await relearn(m);
    toast(`Learned from ${r.n} clips in ${Math.max(1, Math.round(r.ms))} ms. Alert line set.`);
    location.hash = `#/machine/${m.id}`;
  } catch (e) { toast(e.message); location.hash = `#/enroll/${m.id}`; }
}

async function vResult(id) {
  const c = await db.get('checks', +id);
  if (!c) { location.hash = '#/'; return; }
  const m = await db.get('machines', c.machineId);
  const t = (await db.byMachine('tickets', m.id)).find((x) => x.checkId === c.id);
  const lang = t?.ticket.language || (await db.setting('lang', 'en'));
  const label = { healthy: 'Healthy: sounds like its healthy clips', watch: 'Watch: slightly unusual', alert: 'Alert: the sound has clearly changed' }[c.status];
  const gaugePct = Math.min(100, (c.ratio / 2) * 100);
  const top = c.explanation.changes;
  view.innerHTML = `<a class="back" href="#/machine/${m.id}">${icon.back}${esc(m.name)}</a>
    <div class="page-head"><h1>${esc(m.name)} check</h1><p class="muted">${when(c.ts)}${c.source === 'sample' ? ' · synthetic sample sound' : c.source === 'upload' ? ' · uploaded recording' : ' · recorded on this phone'}</p></div>
    <div class="stack">
      <section class="status status--${c.status}" aria-label="Result">
        <div class="status__label">${c.status === 'healthy' ? icon.check : c.status === 'watch' ? icon.eye : icon.alert}${label}</div>
        <div class="status__big mono">${c.ratio.toFixed(2)}×</div>
        <p class="status__sub">of the alert line, set from ${m.model.nClips} healthy clips of this machine</p>
        <div class="gauge" aria-hidden="true"><b style="width:${gaugePct}%"></b><s></s></div>
        <div class="gauge__lbl" aria-hidden="true"><span>0</span><span>alert line 1.0</span><span>2.0+</span></div>
      </section>
      <div class="grid2">
        <section class="card"><div class="card__head"><h2>Two detectors</h2></div>
          <div class="det">
            <div class="det__row"><span>Pattern detector</span><span class="det__bar"><b class="${c.patternRatio > 1 ? 'is-over' : ''}" style="width:${Math.min(100, c.patternRatio * 50)}%"></b><s></s></span><span class="mono">${c.patternRatio.toFixed(2)}×</span></div>
            <div class="det__row"><span>Band detector</span><span class="det__bar"><b class="${c.bandRatio > 1 ? 'is-over' : ''}" style="width:${Math.min(100, c.bandRatio * 50)}%"></b><s></s></span><span class="mono">${c.bandRatio.toFixed(2)}×</span></div>
          </div>
          <p class="note" style="margin-top:12px">Either detector over its line raises the alert. The line is the highest score its own healthy clips reached.</p>
        </section>
        <section class="card"><div class="card__head"><h2>What changed</h2></div>
          ${bandChart(c.explanation)}
          <ul class="changes">${top.map((x) => `<li><span>${bandLabel(x.band)}</span><span class="mono">${x.changeDb > 0 ? '+' : ''}${x.changeDb.toFixed(1)} dB</span></li>`).join('')}</ul>
        </section>
      </div>
      ${t ? ticketCard(t, m) : `<section class="card stack"><h2>No ticket needed</h2><p class="muted">${esc(m.name)} sounds like its healthy recordings.</p></section>`}
      <div class="row">
        <a class="btn btn--primary btn--lg" href="#/check/${m.id}">${icon.mic}Check again</a>
        ${c.status !== 'healthy' ? `<button class="btn btn--secondary btn--lg" data-action="confirm-healthy" data-id="${c.id}">Inspected: it is fine</button>` : ''}
      </div>
      ${c.status !== 'healthy' ? '<p class="note">If a fitter inspects the machine and finds nothing wrong, “Inspected: it is fine” adds this recording to its healthy memory so the same sound is not flagged again.</p>' : ''}
    </div>`;
  bindTicket(t, m, c);
}
function ticketCard(t, m) {
  const k = t.ticket;
  return `<section class="card ticket" id="ticket" lang="${k.language}">
    <div class="ticket__sev"><span class="chip chip--${k.severity === 'watch' ? 'watch' : 'alert'}">${SEVERITY[k.language][k.severity]}</span>
      <span class="seg" role="group" aria-label="Ticket language"><button type="button" data-lang="en" aria-pressed="${k.language === 'en'}" lang="en">English</button><button type="button" data-lang="hi" aria-pressed="${k.language === 'hi'}" lang="hi">हिंदी</button></span></div>
    <h2>${esc(k.summary)}</h2>
    <h3>${k.language === 'hi' ? 'सबूत' : 'Evidence'}</h3>
    <ul>${k.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
    <h3>${k.language === 'hi' ? 'क्या जाँचें' : 'What to check'}</h3>
    <ol class="checklist">${k.checks.map((c, i) => `<li><label><input type="checkbox" data-tick="${i}" ${t.ticked?.includes(i) ? 'checked' : ''}><span>${esc(c)}</span></label></li>`).join('')}</ol>
    <p class="safety">${esc(k.safety)}</p>
    <div class="row">
      <button class="btn btn--secondary" data-action="speak">${icon.play}${k.language === 'hi' ? 'आवाज़ में सुनें' : 'Play voice note'}</button>
      <button class="btn btn--secondary" data-action="share">${icon.share}Share</button>
      <button class="btn btn--ghost" data-action="copy">${icon.copy}Copy</button>
    </div>
    <p class="src">${t.source === 'rules' ? 'Written on this phone from the measured numbers.' : `Written by ${esc(t.source)} and checked against the measured numbers.`} It says what to check, never a diagnosis.</p>
  </section>`;
}
function bindTicket(t, m, c) {
  if (!t) return;
  const card = document.getElementById('ticket');
  card.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.lang === t.ticket.language) return;
    await makeTicket(m, c.id, b.dataset.lang);
    render();
  }));
  card.querySelectorAll('[data-tick]').forEach((cb) => cb.addEventListener('change', async () => {
    const i = +cb.dataset.tick; const set = new Set(t.ticked || []); cb.checked ? set.add(i) : set.delete(i);
    t.ticked = [...set]; await db.put('tickets', t);
  }));
  card.querySelector('[data-action="speak"]').addEventListener('click', () => speak(t.ticket));
  card.querySelector('[data-action="share"]').addEventListener('click', async () => {
    const text = ticketText(t.ticket);
    if (navigator.share) { try { await navigator.share({ title: `MachineMitra: ${t.ticket.machine}`, text }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
  card.querySelector('[data-action="copy"]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(ticketText(t.ticket)); toast('Ticket copied'); } catch { toast('Copy is not allowed in this browser'); } });
}
function speak(k) {
  if (!('speechSynthesis' in window)) { toast('This browser has no voice output'); return; }
  speechSynthesis.cancel();
  const text = [SEVERITY[k.language][k.severity], k.whatChanged, ...k.checks.slice(0, 3)].join('. ');
  const u = new SpeechSynthesisUtterance(text);
  u.lang = k.language === 'hi' ? 'hi-IN' : 'en-IN';
  const v = speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith(k.language === 'hi' ? 'hi' : 'en-in')) || speechSynthesis.getVoices().find((x) => x.lang?.toLowerCase().startsWith(k.language));
  if (v) u.voice = v; else if (k.language === 'hi') toast('No Hindi voice on this device; it may read in another voice');
  u.rate = 0.95; speechSynthesis.speak(u);
}

async function vTickets() {
  const tickets = (await db.all('tickets')).sort((a, b) => b.ts - a.ts);
  const machines = Object.fromEntries((await db.all('machines')).map((m) => [m.id, m]));
  view.innerHTML = `<div class="page-head"><h1>Tickets</h1><p class="muted">Written when a check is over the alert line. Tick the checks as the fitter does them.</p></div>
    ${tickets.length ? `<div class="tlist">${tickets.map((t) => { const k = t.ticket, done = (t.ticked || []).length; return `
      <a class="tcard ${done >= k.checks.length ? 'is-done' : ''}" href="#/result/${t.checkId}" lang="${k.language}">
        <span class="row row--between"><span class="chip chip--${k.severity === 'watch' ? 'watch' : 'alert'}">${SEVERITY[k.language][k.severity]}</span><span class="note" lang="en">${when(t.ts)}</span></span>
        <h2>${esc(machines[t.machineId]?.name || k.machine)}</h2>
        <p class="muted">${esc(k.whatChanged)}</p>
        <span class="note" lang="en">${done} of ${k.checks.length} checks done</span>
      </a>`; }).join('')}</div>` : '<section class="card stack"><h2>No tickets</h2><p class="muted">When a check finds a changed sound, its ticket appears here.</p></section>'}`;
}

async function vSettings() {
  const lang = await db.setting('lang', 'en');
  view.innerHTML = `<div class="page-head"><h1>Settings</h1></div>
    <div class="stack">
      <section class="card set">
        <div class="set__row"><div><h3>Ticket language</h3><p>New tickets are written in this language.</p></div><span class="seg" role="group" aria-label="Ticket language"><button type="button" data-set-lang="en" aria-pressed="${lang === 'en'}">English</button><button type="button" data-set-lang="hi" aria-pressed="${lang === 'hi'}" lang="hi">हिंदी</button></span></div>
        <div class="set__row"><div><h3>Where checks run</h3><p>${server ? `On this phone. Tickets are written by the server's ${esc(server.model || 'LLM')}, then checked here.` : 'On this phone. Recordings are never uploaded.'}</p></div><span class="chip ${server ? '' : 'chip--healthy'}">${server ? 'Server' : 'This phone'}</span></div>
      </section>
      <section class="card set">
        <div class="set__row"><div><h3>Sample machine</h3><p>A synthetic fan with a week of checks and one alert.</p></div><button class="btn btn--secondary" data-action="sample">Add it</button></div>
        <div class="set__row"><div><h3>Delete all data</h3><p>Removes every machine, check and ticket from this browser.</p></div><button class="btn btn--ghost" data-action="wipe" style="color:var(--bad)">Delete all</button></div>
      </section>
      <section class="card set">
        <div class="set__row"><div><h3>About MachineMitra</h3><p>Early warning for changes in machine sound. It says what to check and never diagnoses.</p></div></div>
        <div class="set__row"><a class="linkbtn" href="../index.html">Website</a><a class="linkbtn" href="../privacy.html">Privacy</a><a class="linkbtn" href="../terms.html">Terms</a><a class="linkbtn" href="https://github.com/shreyas974/machinemitra">Source code</a></div>
      </section>
    </div>`;
  view.querySelectorAll('[data-set-lang]').forEach((b) => b.addEventListener('click', async () => { await db.setSetting('lang', b.dataset.setLang); render(); }));
}

// ---------------------------------------------------------------- sample machine
async function addSample() {
  if ((await db.all('machines')).some((m) => m.sample)) { toast('The sample machine is already here'); location.hash = '#/'; return; }
  view.innerHTML = '<section class="card rec"><span class="spinner"></span><p>Setting up the sample fan…</p></section>';
  await nextFrame();
  const id = await db.put('machines', { name: 'Sample fan', type: 'Fan', location: 'Bay 2', rpm: '1475', sample: true, createdAt: Date.now() });
  for (let s = 1; s <= 5; s++) await db.put('clips', { machineId: id, ts: Date.now() - 8 * 864e5, source: 'sample', f: features(fanSound({ seed: s })) });
  const m = await db.get('machines', id);
  await relearn(m);
  const plan = [[6, false], [5, false], [4, false], [3, false], [2, false], [1, false], [0.02, true]];
  for (const [days, fault] of plan) {
    const y = fanSound({ seed: 500 + Math.round(days * 10), fault });
    const f = features(y), s = score(m.model, f), st = status(s.ratio);
    const cid = await db.put('checks', { machineId: id, ts: Date.now() - days * 864e5, ratio: s.ratio, patternRatio: s.patternRatio, bandRatio: s.bandRatio, status: st, explanation: explain(m.model, f), source: 'sample', f });
    if (st !== 'healthy') await makeTicket(m, cid, await db.setting('lang', 'en'));
  }
  toast('Sample fan added with 7 checks');
  location.hash = `#/machine/${id}`;
}

// ---------------------------------------------------------------- actions and routing
view.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-action]'); if (!a) return;
  const act = a.dataset.action;
  if (act === 'sample') { await addSample(); }
  if (act === 'learn') { await learnNow(a.dataset.id); }
  if (act === 'delete-machine') {
    const m = await db.get('machines', +a.dataset.id);
    if (await confirmDialog(`Delete ${m.name}?`, 'Its healthy memory, checks and tickets are removed from this phone. This cannot be undone.')) { await db.deleteMachine(m.id); toast(`${m.name} deleted`); location.hash = '#/'; }
  }
  if (act === 'wipe') {
    if (await confirmDialog('Delete all data?', 'Every machine, check and ticket is removed from this browser. This cannot be undone.', 'Delete all')) { await db.clearAll(); toast('All data deleted'); location.hash = '#/'; render(); }
  }
  if (act === 'confirm-healthy') {
    const c = await db.get('checks', +a.dataset.id), m = await db.get('machines', c.machineId);
    await db.put('clips', { machineId: m.id, ts: Date.now(), source: `confirmed:${c.id}`, f: c.f });
    c.status = 'healthy'; c.confirmed = true; await db.put('checks', c);
    const r = await relearn(m);
    toast(`Added to its healthy memory: now ${r.n} clips`);
    location.hash = `#/machine/${m.id}`;
  }
});

const routes = [
  [/^#\/?$/, () => vMachines(), 'machines'],
  [/^#\/add$/, () => vAdd(), 'machines'],
  [/^#\/edit\/(\d+)$/, (id) => vAdd(id), 'machines'],
  [/^#\/machine\/(\d+)$/, (id) => vMachine(id), 'machines'],
  [/^#\/enroll\/(\d+)$/, (id) => vRecord(id, 'enroll'), 'machines'],
  [/^#\/check\/(\d+)$/, (id) => vRecord(id, 'check'), 'machines'],
  [/^#\/result\/(\d+)$/, (id) => vResult(id), 'machines'],
  [/^#\/tickets$/, () => vTickets(), 'tickets'],
  [/^#\/settings$/, () => vSettings(), 'settings'],
];
async function render() {
  if (active) { active.cancel(); active = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const h = location.hash || '#/';
  const r = routes.find(([re]) => re.test(h)) || routes[0];
  const m = h.match(r[0]) || [];
  document.querySelectorAll('[data-tab]').forEach((t) => (t.dataset.tab === r[2] ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
  try { await r[1](m[1]); } catch (err) { console.error(err); view.innerHTML = `<section class="card stack"><h2>Something went wrong</h2><p class="muted">${esc(err.message)}</p><a class="btn btn--secondary" href="#/">Back to machines</a></section>`; }
  view.focus({ preventScroll: true }); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

async function detectServer() {
  try {
    // config.json says whether a MachineMitra server sits behind this copy of the app (the static site ships
    // {"server": false}; the FastAPI backend answers true), so a phone without one never probes a missing API
    const cfg = await fetch('config.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    if (!cfg.server) return null;
    const res = await fetch('../api/health', { cache: 'no-store' });
    if (!res.ok) return null;
    const j = await res.json();
    return j?.service === 'machinemitra' ? { base: '..', llm: !!j.llm, model: j.model } : null;
  } catch { return null; }
}
(async () => {
  render();
  server = await detectServer();
  const mode = document.getElementById('mode');
  if (server?.llm) { mode.textContent = 'Phone + server'; mode.classList.add('is-server'); mode.title = `Checks on this phone; tickets by ${server.model}`; }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
})();
