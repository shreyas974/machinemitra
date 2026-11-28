// Recording: the same screen learns a machine (enroll) and checks it (check).

import { checkClip } from '../../core/dsp';
import { features } from '../../core/model';
import { fanSound } from '../../core/synth';
import type { Source } from '../../core/types';
import { relearn, runCheck } from '../analysis';
import { Recorder, decodeFile } from '../recorder';
import type { Machine } from '../repo';
import { ctx, go } from '../state';
import { esc, icon, nextFrame, toast } from '../ui';
import { ENROLL_MIN, ENROLL_TARGET } from './machine';

const SECONDS = 10;

function waveDraw(canvas: HTMLCanvasElement, buf: Float32Array) {
  const dpr = devicePixelRatio || 1;
  const ctx2 = canvas.getContext('2d')!, w = (canvas.width = canvas.clientWidth * dpr), h = (canvas.height = canvas.clientHeight * dpr);
  ctx2.clearRect(0, 0, w, h);
  const n = 64, step = Math.floor(buf.length / n), bw = w / n;
  ctx2.fillStyle = '#232323';
  for (let i = 0; i < n; i++) {
    let p = 0; for (let k = 0; k < step; k++) p = Math.max(p, Math.abs(buf[i * step + k]));
    const bh = Math.max(3 * dpr, Math.min(1, p * 4) * h * 0.9);
    ctx2.globalAlpha = 0.85; ctx2.beginPath();
    if (ctx2.roundRect) ctx2.roundRect(i * bw + bw * 0.25, (h - bh) / 2, bw * 0.5, bh, bw * 0.25); else ctx2.rect(i * bw + bw * 0.25, (h - bh) / 2, bw * 0.5, bh);
    ctx2.fill();
  }
}

export async function learnNow(id: string) {
  const m = await ctx.repo.machine(id);
  if (!m) return go('#/');
  ctx.view.innerHTML = '<section class="card rec busy"><span class="spinner"></span><p>Learning its healthy sound…</p></section>';
  await nextFrame();
  try {
    const r = await relearn(m);
    toast(`Learned from ${r.n} clips in ${Math.max(1, Math.round(r.ms))} ms. Alert line set.`);
    go(`#/machine/${m.id}`);
  } catch (e) { toast((e as Error).message); go(`#/enroll/${m.id}`); }
}

export async function vRecord(id: string, mode: 'enroll' | 'check') {
  const m = await ctx.repo.machine(id);
  if (!m) return go('#/');
  if (mode === 'check' && !m.hasModel) return go(`#/enroll/${m.id}`);
  const clips = await ctx.repo.clips(m.id);
  const enrolled = !!m.hasModel;
  const n = clips.length;
  if (mode === 'enroll' && enrolled && n < (m.nClips || 0)) { toast('Add healthy clips on the phone that learned this machine'); return go(`#/machine/${m.id}`); }
  const title = mode === 'check' ? `Check ${esc(m.name)}` : enrolled ? 'Add a healthy clip' : `Healthy clip ${Math.min(n + 1, ENROLL_TARGET)} of ${ENROLL_TARGET}`;
  const sub = mode === 'check' ? 'Record 10 seconds from the same spot as its healthy clips.' : `Record ${esc(m.name)} while it runs normally.`;
  const C = 2 * Math.PI * 58;
  ctx.view.innerHTML = `<a class="back" href="#/machine/${m.id}">${icon.back}${esc(m.name)}</a>
    <div class="page-head"><h1>${title}</h1><p class="muted">${sub}</p></div>
    <div class="grid2">
      <section class="card rec">
        ${mode === 'enroll' && !enrolled ? `<div class="steps" aria-label="${n} of ${ENROLL_TARGET} clips saved">${Array.from({ length: ENROLL_TARGET }, (_, i) => `<i class="${i < n ? 'is-done' : i === n ? 'is-now' : ''}"></i>`).join('')}</div>` : ''}
        <button class="rec__btn" id="recbtn" aria-label="Start recording">
          <span class="rec__halo" aria-hidden="true"></span>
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

  const btn = document.getElementById('recbtn') as HTMLButtonElement, ring = document.getElementById('ring')!, tEl = document.getElementById('rectime')!;
  const lvl = document.getElementById('reclevel')!, wave = document.getElementById('recwave') as HTMLCanvasElement;
  waveDraw(wave, new Float32Array(1024));
  const say = (text: string, cls = '') => { lvl.textContent = text; lvl.className = `rec__level ${cls}`; };

  const handle = async (y: Float32Array, source: Source) => {
    const problem = checkClip(y);
    if (problem) return say(problem, 'is-low');
    lvl.innerHTML = '<span class="spinner spinner--sm"></span>Scoring on this phone…';
    await nextFrame();
    if (mode === 'check') {
      const c = await runCheck(m, y, source);
      return go(`#/result/${c.id}`);
    }
    await ctx.repo.addClip(m.id, features(y), source);
    if (enrolled) {
      const r = await relearn(m as Machine);
      toast(`Added. Learned again from ${r.n} healthy clips.`);
      return go(`#/machine/${m.id}`);
    }
    const count = n + 1;
    toast(`Clip ${count} saved`);
    if (count >= ENROLL_TARGET) await learnNow(m.id); else await ctx.render();
  };

  btn.addEventListener('click', async () => {
    if (ctx.recorder) return;
    btn.classList.add('is-on'); btn.setAttribute('aria-label', 'Recording');
    say('Recording… keep the phone still');
    const rec = new Recorder({
      seconds: SECONDS,
      onTick: (t) => { ring.style.strokeDashoffset = String(C * (1 - t / SECONDS)); tEl.textContent = `0:${String(Math.floor(t)).padStart(2, '0')} / 0:${SECONDS}`; },
      onLevel: (peak, buf) => {
        waveDraw(wave, buf);
        btn.style.setProperty('--lvl', Math.min(1, peak * 3).toFixed(2));
        if (peak < 0.01) say('Very quiet: move a little closer', 'is-low');
        else if (peak > 0.98) say('Too loud: move a little away', 'is-high');
        else say('Recording… keep the phone still');
      },
    });
    ctx.recorder = rec;
    try {
      await rec.start();
      const y = await rec.finish();
      ctx.recorder = null; btn.classList.remove('is-on');
      await handle(y, 'mic');
    } catch (e) {
      ctx.recorder = null; btn.classList.remove('is-on'); rec.cancel();
      const err = e as DOMException;
      say(err?.name === 'NotAllowedError' ? 'Microphone blocked. Allow it in the browser settings, or upload a recording.' : (err?.message || 'Could not record. Try uploading a recording.'), 'is-low');
    }
  });
  (document.getElementById('upload') as HTMLInputElement).addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    say('Reading the recording…');
    try { await handle(await decodeFile(file), 'upload'); } catch { say('That file could not be read. Try a WAV or M4A recording.', 'is-low'); }
  });
  ctx.view.querySelectorAll<HTMLButtonElement>('[data-sample]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const seed = mode === 'check' ? 1000 + Math.floor(Math.random() * 1000) : 100 + n;
    await handle(fanSound({ seed, fault: b.dataset.sample === 'fault' }), 'sample');
  }));
}
