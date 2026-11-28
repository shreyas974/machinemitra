// Website extras on top of the design kit: the nav knows whether this browser is signed in (without loading
// Firebase), and #detect shows the app's own 3D sound view of the sample fan, running well and with a bearing fault.

import { hasSessionHint } from '../shared/session';

const signin = document.querySelector<HTMLAnchorElement>('[data-signin]');
if (signin && hasSessionHint()) { signin.textContent = 'My account'; signin.href = '/app/#/settings'; }

interface Clip { spec: string; dev: number[]; ratio: number; pattern: number; band: number; mark: string }
interface Demo { nBands: number; nFrames: number; ok: Clip; fault: Clip }

// The design kit lays out its frames after load and may replace nodes, so the view is looked up again then, and
// once more a moment later if it has not mounted.
function watch() {
  const host = document.getElementById('site3d');
  if (!host || host.dataset.mounted) return;
  const io = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    if (!host.isConnected) return watch();
    host.dataset.mounted = '1';
    try { await mountDemo(host); } catch (err) { delete host.dataset.mounted; console.warn('3D view unavailable', err); }
  }, { rootMargin: '400px' });
  io.observe(host);
}
if (document.readyState === 'complete') watch(); else addEventListener('load', watch, { once: true });
setTimeout(watch, 3000);

async function mountDemo(el: HTMLElement) {
  const [{ mountSound3D, webglAvailable }, demo] = await Promise.all([
    import('../viz/sound3d'),
    fetch('/sound/fan-3d.json').then((r) => r.json() as Promise<Demo>),
  ]);
  if (!webglAvailable()) return; // the still bars stay
  const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const specs = { ok: bytes(demo.ok.spec), fault: bytes(demo.fault.spec) };
  el.querySelector('.s3d__still')?.remove();
  const view = mountSound3D(el, { spec: specs.ok, deviation: demo.ok.dev, nBands: demo.nBands, labels: { low: '50 Hz', high: '8 kHz', time: '10 s', mark: demo.fault.mark } });

  const chip = document.getElementById('s3d-chip')!, ratio = document.getElementById('s3d-ratio')!;
  const pat = document.getElementById('s3d-p')!, band = document.getElementById('s3d-b')!;
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-s3d]')];
  const show = (k: 'ok' | 'fault') => {
    const c = demo[k];
    view.morph(specs[k], c.dev);
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s3d === k)));
    chip.className = `chip ${k === 'fault' ? 'chip--bad' : ''}`;
    chip.innerHTML = `<i></i>${k === 'fault' ? 'Alert' : 'Healthy'}`;
    ratio.textContent = `${c.ratio.toFixed(2)}×`;
    ratio.classList.toggle('is-bad', k === 'fault');
    pat.textContent = `${c.pattern.toFixed(2)}×`;
    band.textContent = `${c.band.toFixed(2)}×`;
  };
  show('ok');
  buttons.forEach((b) => b.addEventListener('click', () => { auto = false; show(b.dataset.s3d as 'ok' | 'fault'); }));

  // once, when it is first seen: the fault arrives, so the change is shown without a click
  let auto = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const seen = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting || !auto) return;
    seen.disconnect();
    setTimeout(() => { if (auto) show('fault'); }, 1800);
  }, { threshold: 0.6 });
  seen.observe(el);
}
