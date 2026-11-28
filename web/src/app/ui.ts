// Small UI helpers shared by every screen: escaping, icons, dates, toast, confirm dialog and motion.

import type { Status } from '../core/types';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)] as T[];

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const icon = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  alert: svg('<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  play: svg('<path d="M7 5l12 7-12 7z"/>'),
  share: svg('<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
  upload: svg('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  wave: svg('<path d="M2 12h2M6 8v8M10 5v14M14 8v8M18 10v4M22 12h-2"/>'),
  cloud: svg('<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.4 4.3 4.3 0 0 0 7 18z"/>'),
  cloudOff: svg('<path d="M3 3l18 18M9.6 6.1A6 6 0 0 1 17.6 10a4 4 0 0 1 2.6 6.9M17 18H7a4.3 4.3 0 0 1-.9-8.6"/>'),
  phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  out: svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/>'),
  cube: svg('<path d="M12 2.8l8 4.6v9.2l-8 4.6-8-4.6V7.4z"/><path d="M4 7.4l8 4.6 8-4.6M12 12v9.2"/>'),
  download: svg('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>'),
  spark: svg('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>'),
};

export const STATUS_TEXT: Record<Status, string> = { healthy: 'Healthy', watch: 'Watch', alert: 'Alert' };
export const chip = (s: Status) => `<span class="chip chip--${s}">${STATUS_TEXT[s]}</span>`;
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'M';
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function when(ts: number): string {
  const d = new Date(ts), now = new Date(), mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${time}`;
}

let toastTimer = 0;
export function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('is-on'), 2800);
}

export function confirmDialog(title: string, text: string, ok = 'Delete', danger = true): Promise<boolean> {
  const d = $<HTMLDialogElement>('#dlg');
  $('#dlg-h').textContent = title; $('#dlg-p').textContent = text;
  const b = $('#dlg-ok'); b.textContent = ok; b.className = `btn ${danger ? 'btn--danger' : 'btn--primary'}`;
  return new Promise((resolve) => { d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true }); d.showModal(); });
}

export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Swap the screen with a cross-fade where the browser supports view transitions. */
export async function transition(update: () => Promise<void> | void, kind: 'forward' | 'back' | 'fade' = 'fade') {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || reducedMotion()) { await update(); return; }
  document.documentElement.dataset.vt = kind;
  const vt = doc.startViewTransition(update);
  try { await vt.finished; } catch { /* skipped */ } finally { delete document.documentElement.dataset.vt; }
}

/** Count numbers up from zero when they first appear: <b data-count="1.45" data-decimals="2" data-suffix="×">. */
export function countUp(root: ParentNode = document) {
  for (const el of $$<HTMLElement>('[data-count]', root)) {
    const to = parseFloat(el.dataset.count || '0'), dec = +(el.dataset.decimals || 0), suf = el.dataset.suffix || '';
    const fmt = (v: number) => `${v.toFixed(dec)}${suf}`;
    if (reducedMotion() || !Number.isFinite(to)) { el.textContent = fmt(to); continue; }
    const t0 = performance.now(), dur = 900;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(to * e);
      if (k < 1) requestAnimationFrame(step);
    };
    el.textContent = fmt(0);
    requestAnimationFrame(step);
  }
}
