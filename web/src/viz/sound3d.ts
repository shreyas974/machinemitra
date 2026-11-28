// The sound in 3D: a check's spectrogram as a surface (frequency across, time back, level up), coloured by how
// far each frequency band sits from the machine's healthy sound. The app shows it on a check's result; the website
// shows the sample fan running well and with a bearing fault. three.js, loaded only when the view is near.

import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer,
} from 'three';

export interface Sound3DOptions {
  spec: Uint8Array;          // nFrames x nBands, time-major, 0..255 over the clip's 80 dB range
  nBands?: number;
  deviation?: number[];      // per band: (level - healthy mean) / healthy spread; red where it leaves the normal range
  theme?: 'light' | 'dark';
  interactive?: boolean;     // drag to turn (never captures the wheel or vertical swipes)
  labels?: { low: string; high: string; time: string; mark?: string };
  onReady?: () => void;
}

export interface Sound3D { morph(spec: Uint8Array, deviation?: number[]): void; dispose(): void }

const W = 8, D = 6, H = 1.9;
const ease = (k: number) => 1 - Math.pow(1 - k, 3);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function webglAvailable(): boolean {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

export function mountSound3D(el: HTMLElement, o: Sound3DOptions): Sound3D {
  const nBands = o.nBands ?? 64, nFrames = Math.round(o.spec.length / nBands);
  const dark = o.theme === 'dark';
  const pal = dark
    ? { low: new Color('#26302a'), mid: new Color('#3f8f68'), high: new Color('#a1ffcb'), bad: new Color('#ff6b6b'), wire: 0xffffff, wireOp: 0.05 }
    : { low: new Color('#eef2ee'), mid: new Color('#8fd3ad'), high: new Color('#12704a'), bad: new Color('#e5484d'), wire: 0x232323, wireOp: 0.035 };

  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 's3d__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  el.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 100);
  scene.add(new AmbientLight(0xffffff, dark ? 0.55 : 0.75));
  const sun = new DirectionalLight(0xffffff, dark ? 1.6 : 1.35); sun.position.set(-3, 6, 4); scene.add(sun);
  const rim = new DirectionalLight(0xffffff, 0.5); rim.position.set(4, 2, -5); scene.add(rim);

  // the surface: a grid of nBands x nFrames vertices lying in x (frequency) and z (time)
  const plane = new PlaneGeometry(W, D, nBands - 1, nFrames - 1);
  plane.rotateX(-Math.PI / 2);
  const geo = new BufferGeometry();
  geo.setAttribute('position', plane.getAttribute('position').clone());
  geo.setIndex(plane.getIndex());
  plane.dispose();
  const pos = geo.getAttribute('position') as BufferAttribute;
  const colors = new BufferAttribute(new Float32Array(pos.count * 3), 3);
  geo.setAttribute('color', colors);

  const group = new Group();
  const surface = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.04, side: DoubleSide }));
  const wire = new Mesh(geo, new MeshBasicMaterial({ color: pal.wire, wireframe: true, transparent: true, opacity: pal.wireOp }));
  group.add(surface, wire);
  scene.add(group);

  // heights and colours: current values ease toward targets on a morph
  const heights = new Float32Array(nBands * nFrames), target = new Float32Array(nBands * nFrames);
  const tint = new Float32Array(nBands), tintTarget = new Float32Array(nBands);
  // heights use the clip's own range (from near its quietest to its loudest), so the relief reads on any machine
  const setTargets = (spec: Uint8Array, dev?: number[]) => {
    const sorted = Array.from(spec).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)], hi = Math.max(lo + 1, sorted[sorted.length - 1]);
    for (let t = 0; t < nFrames; t++) for (let b = 0; b < nBands; b++) target[t * nBands + b] = Math.pow(Math.max(0, (spec[t * nBands + b] - lo) / (hi - lo)), 1.1) * H;
    for (let b = 0; b < nBands; b++) tintTarget[b] = dev ? Math.max(0, Math.min(1, (Math.abs(dev[b]) - 2) / 3)) : 0;
  };
  // PlaneGeometry orders vertices row by row from the far edge; row r is time step (nFrames - 1 - r) so time runs toward the viewer
  const apply = () => {
    const c = new Color();
    for (let r = 0; r < nFrames; r++) {
      const t = nFrames - 1 - r;
      for (let b = 0; b < nBands; b++) {
        const i = r * nBands + b, h = heights[t * nBands + b];
        pos.setY(i, h);
        const k = Math.min(1, (h / H) * 1.1);
        if (k < 0.5) c.copy(pal.low).lerp(pal.mid, k * 2); else c.copy(pal.mid).lerp(pal.high, (k - 0.5) * 2);
        c.lerp(pal.bad, tint[b] * 0.92);
        colors.setXYZ(i, c.r, c.g, c.b);
      }
    }
    pos.needsUpdate = true; colors.needsUpdate = true;
    geo.computeVertexNormals();
  };

  // HTML labels pinned to points of the surface
  const overlay = document.createElement('div');
  overlay.className = 's3d__labels';
  overlay.setAttribute('aria-hidden', 'true');
  el.appendChild(overlay);
  const label = (text: string, cls = '') => { const s = document.createElement('span'); s.className = `s3d__label ${cls}`; s.textContent = text; overlay.appendChild(s); return s; };
  const L = o.labels ?? { low: '50 Hz', high: '8 kHz', time: '10 s' };
  const pins: { el: HTMLSpanElement; at: () => Vector3 }[] = [
    { el: label(L.low), at: () => new Vector3(-W / 2, 0, D / 2 + 0.45) },
    { el: label(L.high), at: () => new Vector3(W / 2, 0, D / 2 + 0.45) },
    { el: label(L.time), at: () => new Vector3(W / 2 + 0.55, 0, -D / 2 + 0.3) },
  ];
  let markBand = -1;
  const mark = label(L.mark || '', 's3d__label--mark');
  pins.push({ el: mark, at: () => new Vector3(-W / 2 + (markBand / (nBands - 1)) * W, H * 1.05, -D / 2 + 0.6) });
  const updateMark = () => {
    let best = -1, bv = 0.5;
    for (let b = 0; b < nBands; b++) if (tintTarget[b] > bv) { bv = tintTarget[b]; best = b; }
    markBand = best;
    mark.style.visibility = best >= 0 && L.mark ? '' : 'hidden';
  };

  // camera: a slow sway around a three-quarter view; drag turns it
  let yaw = -0.5, pitch = 0.64, dragYaw = 0, dragPitch = 0, t0 = performance.now();
  const place = (now: number) => {
    const sway = reduced() ? 0 : Math.sin((now - t0) / 6000) * 0.18;
    const a = yaw + sway + dragYaw, p = Math.max(0.18, Math.min(1.05, pitch + dragPitch)), r = 12.5;
    camera.position.set(Math.sin(a) * Math.cos(p) * r, Math.sin(p) * r, Math.cos(a) * Math.cos(p) * r);
    camera.lookAt(0, 0.25, 0);
  };
  const size = () => {
    const w = el.clientWidth || 600, h = el.clientHeight || 360;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 520 ? 40 : 30;
    camera.updateProjectionMatrix();
  };
  const project = () => {
    const w = el.clientWidth, h = el.clientHeight, v = new Vector3();
    for (const p of pins) {
      v.copy(p.at()).applyMatrix4(group.matrixWorld).project(camera);
      // keep every label inside the view: half its width from the left and right edges
      const half = p.el.offsetWidth / 2 + 6;
      const x = Math.max(half, Math.min(w - half, ((v.x + 1) / 2) * w)), y = Math.max(14, Math.min(h - 14, ((1 - v.y) / 2) * h));
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  };

  let rise = 0, morphFrom: Float32Array | null = null, tintFrom: Float32Array | null = null, morphT = 0, visible = false, raf = 0, disposed = false;
  const frame = (now: number) => {
    raf = 0;
    if (disposed) return;
    let busy = false;
    if (rise < 1) { rise = Math.min(1, rise + 1 / 66); busy = true; }
    if (morphFrom && tintFrom) {
      morphT = Math.min(1, morphT + 1 / 54);
      const k = ease(morphT);
      for (let i = 0; i < heights.length; i++) heights[i] = morphFrom[i] + (target[i] - morphFrom[i]) * k;
      for (let b = 0; b < nBands; b++) tint[b] = tintFrom[b] + (tintTarget[b] - tintFrom[b]) * k;
      apply();
      if (morphT >= 1) { morphFrom = null; tintFrom = null; } else busy = true;
    }
    group.scale.set(1, Math.max(0.001, ease(rise)), 1);
    place(now);
    renderer.render(scene, camera);
    project();
    if (visible && (busy || !reduced())) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf && !disposed) raf = requestAnimationFrame(frame); };

  setTargets(o.spec, o.deviation);
  heights.set(target); tint.set(tintTarget);
  apply(); updateMark(); size();
  if (reduced()) rise = 1;

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }, { rootMargin: '80px' });
  io.observe(el);
  const ro = new ResizeObserver(() => { size(); kick(); });
  ro.observe(el);

  // drag to turn: horizontal moves only, so a vertical swipe still scrolls the page (touch-action: pan-y in CSS)
  let dragging = false, sx = 0, sy = 0, by = 0, bp = 0;
  if (o.interactive !== false) {
    el.addEventListener('pointerdown', (e) => { dragging = true; sx = e.clientX; sy = e.clientY; by = dragYaw; bp = dragPitch; el.setPointerCapture(e.pointerId); el.classList.add('is-dragging'); });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dragYaw = by + (e.clientX - sx) / 160;
      dragPitch = bp + (e.clientY - sy) / 300;
      kick();
    });
    const end = () => { dragging = false; el.classList.remove('is-dragging'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  o.onReady?.();

  return {
    morph(spec, deviation) {
      morphFrom = heights.slice(); tintFrom = tint.slice(); morphT = reduced() ? 1 : 0;
      setTargets(spec, deviation); updateMark(); kick();
    },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      geo.dispose(); (surface.material as MeshStandardMaterial).dispose(); (wire.material as MeshBasicMaterial).dispose();
      renderer.dispose(); canvas.remove(); overlay.remove();
    },
  };
}
