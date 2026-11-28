// Ask MachineMitra: the maintenance copilot. The question goes to /api/agent with the facts this phone holds
// about the person's machines (scores, changed bands, open tickets); the answer is checked on the server before
// it is shown. Needs a signed-in, verified account, and the server's language model switched on.

import { bandLabel } from '../../core/dsp';
import { idToken } from '../../shared/session';
import { ctx } from '../state';
import { esc, icon, when } from '../ui';

const SUGGEST = {
  en: ['Which machine needs attention first?', 'Why did the last alert happen?', 'What should the fitter check today?'],
  hi: ['सबसे पहले किस मशीन पर ध्यान देना चाहिए?', 'पिछला अलर्ट क्यों आया?', 'आज फ़िटर को क्या जाँचना चाहिए?'],
};
type Msg = { who: 'you' | 'ai'; text: string; next?: string[]; source?: string };
const thread: Msg[] = [];

async function facts() {
  const machines = await ctx.repo.machines();
  const tickets = await ctx.repo.tickets();
  return {
    today: new Date().toISOString().slice(0, 10),
    machines: await Promise.all(machines.map(async (m) => {
      const checks = (await ctx.repo.checks(m.id)).slice(-5);
      return {
        name: m.name, type: m.type, location: m.location || undefined, healthyClips: m.nClips,
        checks: checks.map((c) => ({
          date: new Date(c.ts).toISOString().slice(0, 10), score: +c.ratio.toFixed(2), status: c.status,
          changes: c.explanation.changes.slice(0, 2).map((x) => `${bandLabel(x.band)} ${x.changeDb > 0 ? '+' : ''}${x.changeDb.toFixed(1)} dB`),
        })),
        openTickets: tickets.filter((t) => t.machineId === m.id && !t.done).map((t) => ({ severity: t.ticket.severity, summary: t.ticket.summary })),
      };
    })),
  };
}

export async function vAsk() {
  const lang = await ctx.repo.lang();
  const a = ctx.account;
  const head = `<div class="page-head"><p class="eyebrow">AI copilot</p><h1>Ask MachineMitra</h1><p class="muted">Ask about your machines in English or Hindi. Answers come only from your own checks and tickets, checked against the measured numbers.</p></div>`;
  if (!a) {
    ctx.view.innerHTML = `${head}<section class="card stack"><h2>Sign in to ask the copilot</h2><p class="muted">The copilot runs on the MachineMitra server, so it needs an account. Checks keep working on this phone without one.</p><a class="btn btn--primary" href="/signin/?next=${encodeURIComponent('/app/#/ask')}">Sign in</a></section>`;
    return;
  }
  if (!a.verified) {
    ctx.view.innerHTML = `${head}<section class="card stack"><h2>Verify your email first</h2><p class="muted">Open the link we sent to ${esc(a.email || 'your address')}, then come back.</p></section>`;
    return;
  }
  if (!ctx.api?.llm) {
    ctx.view.innerHTML = `${head}<section class="card stack"><h2>The copilot is resting</h2><p class="muted">This server has no language model switched on right now. Tickets are still written on this phone from the measured numbers.</p></section>`;
    return;
  }
  ctx.view.innerHTML = `${head}
    <section class="card chat">
      <div class="chat__log" id="log" aria-live="polite">${thread.map(bubble).join('') || `<p class="muted small">Try one of these:</p>`}</div>
      <div class="chat__suggest">${SUGGEST[lang].map((q) => `<button class="chip-btn" data-q="${esc(q)}" lang="${lang}">${esc(q)}</button>`).join('')}</div>
      <form class="chat__form" id="ask"><label class="sr" for="q">Your question</label><input id="q" name="q" maxlength="400" autocomplete="off" placeholder="${lang === 'hi' ? 'अपना सवाल लिखें' : 'Ask about your machines'}"><button class="btn btn--primary" type="submit">${icon.spark}<span>Ask</span></button></form>
      <p class="note">Answers are advice, not a diagnosis. Stop the machine and isolate power before any inspection.</p>
    </section>`;
  const log = document.getElementById('log')!, input = document.getElementById('q') as HTMLInputElement;
  const send = async (q: string) => {
    if (!q.trim()) return;
    thread.push({ who: 'you', text: q.trim() });
    log.innerHTML = thread.map(bubble).join('') + '<div class="bubble bubble--ai is-typing"><span></span><span></span><span></span></div>';
    log.scrollTop = log.scrollHeight;
    try {
      const token = await idToken();
      const res = await fetch('/api/agent', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ question: q, language: lang, facts: await facts() }) });
      const j = await res.json() as { answer?: string; next?: string[]; source?: string; error?: string };
      thread.push(res.ok && j.answer ? { who: 'ai', text: j.answer, next: j.next, source: j.source } : { who: 'ai', text: j.error === 'rate' ? 'Too many questions in a minute. Try again shortly.' : 'The copilot could not answer that safely. Try asking another way.' });
    } catch {
      thread.push({ who: 'ai', text: 'No connection to the copilot. Your checks still work on this phone.' });
    }
    log.innerHTML = thread.map(bubble).join('');
    log.scrollTop = log.scrollHeight;
  };
  document.getElementById('ask')!.addEventListener('submit', (e) => { e.preventDefault(); const q = input.value; input.value = ''; void send(q); });
  ctx.view.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => b.addEventListener('click', () => void send(b.dataset.q!)));
}

function bubble(m: Msg) {
  return `<div class="bubble bubble--${m.who}"><p>${esc(m.text)}</p>${m.next?.length ? `<ul>${m.next.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}${m.source ? `<span class="bubble__src">${esc(m.source)} · checked against your data · ${when(Date.now())}</span>` : ''}</div>`;
}
