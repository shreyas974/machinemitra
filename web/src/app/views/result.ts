// A check's result: status, the two detectors, what changed (as bands and in 3D), and the ticket.

import { SEVERITY, ticketText } from '../../core/agent';
import { bandLabel } from '../../core/dsp';
import type { Ticket } from '../../core/types';
import type { Sound3D } from '../../viz/sound3d';
import { makeTicket } from '../analysis';
import { bandChart } from '../charts';
import type { Check, Machine, TicketRec } from '../repo';
import { chartWidth, ctx, go } from '../state';
import { countUp, esc, icon, toast, when } from '../ui';

let view3d: Sound3D | null = null;
export const disposeResult = () => { view3d?.dispose(); view3d = null; };

const LABEL = { healthy: 'Healthy: sounds like its healthy clips', watch: 'Watch: slightly unusual', alert: 'Alert: the sound has clearly changed' };

export async function vResult(id: string) {
  const c = await ctx.repo.check(id);
  if (!c) return go('#/');
  const m = await ctx.repo.machine(c.machineId);
  if (!m) return go('#/');
  const t = await ctx.repo.ticketFor(c.id, m.id);
  const gauge = Math.min(100, (c.ratio / 2) * 100);
  const on: Record<string, string> = { iPhone: 'an iPhone', 'Android phone': 'an Android phone', Computer: 'a computer' };
  const from = c.source === 'sample' ? 'synthetic sample sound' : c.source === 'upload' ? 'uploaded recording' : ctx.account && c.device ? `recorded on ${on[c.device] || 'a phone'}` : 'recorded on this phone';
  ctx.view.innerHTML = `<a class="back" href="#/machine/${m.id}">${icon.back}${esc(m.name)}</a>
    <div class="page-head"><h1>${esc(m.name)} check</h1><p class="muted">${when(c.ts)} · ${from}</p></div>
    <div class="stack">
      <section class="status status--${c.status} rise" aria-label="Result">
        <div class="status__label">${c.status === 'healthy' ? icon.check : c.status === 'watch' ? icon.eye : icon.alert}${LABEL[c.status]}</div>
        <div class="status__big mono"><span data-count="${c.ratio}" data-decimals="2" data-suffix="×">${c.ratio.toFixed(2)}×</span></div>
        <p class="status__sub">of the alert line, set from ${m.nClips || 'its'} healthy clips of this machine</p>
        <div class="gauge" aria-hidden="true"><b style="--w:${gauge}%"></b><s></s></div>
        <div class="gauge__lbl" aria-hidden="true"><span>0</span><span>alert line 1.0</span><span>2.0+</span></div>
      </section>
      <div class="grid2">
        <section class="card"><div class="card__head"><h2>${c.neuralRatio !== undefined ? 'Three detectors' : 'Two detectors'}</h2></div>
          <div class="det">
            ${c.neuralRatio !== undefined ? detRow('Neural encoder', c.neuralRatio, true) : ''}
            ${detRow('Pattern detector', c.patternRatio)}
            ${detRow('Band detector', c.bandRatio)}
          </div>
          <p class="note" style="margin-top:12px">${c.neuralRatio !== undefined ? 'The neural encoder, a network trained on 5,000 machine recordings and running on this phone, decides. The pattern and band detectors show what changed.' : 'Either detector over its line raises the alert.'} Each line is set from this machine's own healthy clips.</p>
        </section>
        <section class="card"><div class="card__head"><h2>What changed</h2></div>
          ${bandChart(c.explanation, chartWidth(true))}
          <ul class="changes">${c.explanation.changes.map((x) => `<li><span>${bandLabel(x.band)}</span><span class="mono">${x.changeDb > 0 ? '+' : ''}${x.changeDb.toFixed(1)} dB</span></li>`).join('')}</ul>
        </section>
      </div>
      ${c.spec ? `<section class="card s3d-card"><div class="card__head"><h2>The sound in 3D</h2><span class="note">Drag to turn</span></div>
        <div class="s3d" id="s3d" role="img" aria-label="This check's sound as a 3D surface: frequency from 50 Hz to 8 kHz across, 10 seconds of time back to front, level up. Bands outside their healthy range are red."></div>
        <p class="note">Frequency across, time back to front, level up. Red: bands outside this machine's healthy range.</p></section>` : ''}
      ${t ? ticketCard(t) : `<section class="card stack"><h2>No ticket needed</h2><p class="muted">${esc(m.name)} sounds like its healthy recordings.</p></section>`}
      <div class="row">
        <a class="btn btn--primary btn--lg" href="#/check/${m.id}">${icon.mic}Check again</a>
        ${c.status !== 'healthy' && c.f ? `<button class="btn btn--secondary btn--lg" data-action="confirm-healthy" data-id="${c.id}">Inspected: it is fine</button>` : ''}
      </div>
      ${c.status !== 'healthy' ? `<p class="note">${c.f ? 'If a fitter inspects the machine and finds nothing wrong, “Inspected: it is fine” adds this recording to its healthy memory so the same sound is not flagged again.' : 'To add this recording to the healthy memory, open it on the phone that recorded it.'}</p>` : ''}
    </div>`;
  countUp(ctx.view);
  bindTicket(t, m, c);
  if (c.spec) void mount3d(c);
}

const detRow = (name: string, r: number, ai = false) => `<div class="det__row"><span>${name}${ai ? ' <span class="ai-tag">AI</span>' : ''}</span><span class="det__bar"><b class="${r > 1 ? 'is-over' : ''}" style="--w:${Math.min(100, r * 50)}%"></b><s></s></span><span class="mono">${r.toFixed(2)}×</span></div>`;

async function mount3d(c: Check) {
  const host = document.getElementById('s3d');
  if (!host || !c.spec) return;
  const { mountSound3D, webglAvailable } = await import('../../viz/sound3d');
  if (!webglAvailable() || !document.body.contains(host)) { host.closest('.s3d-card')?.remove(); return; }
  disposeResult();
  const top = c.explanation.changes[0];
  view3d = mountSound3D(host, {
    spec: c.spec, deviation: c.bandZ,
    labels: { low: '50 Hz', high: '8 kHz', time: '10 s', mark: top && c.status !== 'healthy' ? `${bandLabel(top.band)} ${top.changeDb > 0 ? '+' : ''}${top.changeDb.toFixed(1)} dB` : '' },
  });
}

function ticketCard(t: TicketRec) {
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
      <button class="btn btn--secondary" data-act="speak">${icon.play}${k.language === 'hi' ? 'आवाज़ में सुनें' : 'Play voice note'}</button>
      <button class="btn btn--secondary" data-act="share">${icon.share}Share</button>
      <button class="btn btn--ghost" data-act="copy">${icon.copy}Copy</button>
    </div>
    <p class="src" lang="en">${t.source === 'rules' ? 'Written on this phone from the measured numbers.' : `Written by ${esc(t.source)} and checked against the measured numbers.`} It says what to check, never a diagnosis.</p>
  </section>`;
}

function bindTicket(t: TicketRec | null, m: Machine, c: Check) {
  if (!t) return;
  const card = document.getElementById('ticket')!;
  card.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.lang === t.ticket.language) return;
    b.disabled = true;
    await makeTicket(m, c.id, b.dataset.lang as 'en' | 'hi');
    await ctx.render();
  }));
  card.querySelectorAll<HTMLInputElement>('[data-tick]').forEach((cb) => cb.addEventListener('change', async () => {
    const i = +cb.dataset.tick!; const set = new Set(t.ticked || []);
    if (cb.checked) set.add(i); else set.delete(i);
    t.ticked = [...set].sort();
    t.done = t.ticked.length >= t.ticket.checks.length;
    await ctx.repo.saveTicket(t);
  }));
  card.querySelector('[data-act="speak"]')!.addEventListener('click', () => speak(t.ticket));
  card.querySelector('[data-act="share"]')!.addEventListener('click', async () => {
    const text = ticketText(t.ticket);
    if (navigator.share) { try { await navigator.share({ title: `MachineMitra: ${t.ticket.machine}`, text }); return; } catch (e) { if ((e as DOMException)?.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
  card.querySelector('[data-act="copy"]')!.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ticketText(t.ticket)); toast('Ticket copied'); } catch { toast('Copy is not allowed in this browser'); }
  });
}

function speak(k: Ticket) {
  if (!('speechSynthesis' in window)) { toast('This browser has no voice output'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance([SEVERITY[k.language][k.severity], k.whatChanged, ...k.checks.slice(0, 3)].join('. '));
  u.lang = k.language === 'hi' ? 'hi-IN' : 'en-IN';
  const voices = speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang?.toLowerCase().startsWith(k.language === 'hi' ? 'hi' : 'en-in')) || voices.find((x) => x.lang?.toLowerCase().startsWith(k.language));
  if (v) u.voice = v; else if (k.language === 'hi') toast('No Hindi voice on this device; it may read in another voice');
  u.rate = 0.95;
  speechSynthesis.speak(u);
}
