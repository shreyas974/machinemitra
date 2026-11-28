// What the trained encoder sees, in 3D: every recording of one machine type is a point placed at its true cosine
// distance from that machine's healthy memory (the score the app uses), in the direction of its first three
// principal components (train/report.py), drawn on a compressed radius (distance ^ 0.6) so the healthy core is
// visible; the order of distances, and so what falls inside or outside the alert line, is unchanged. Healthy
// memory is green, new healthy recordings grey, faults red; the translucent shell is the alert line. Rotates slowly; drag to turn; the points fly out from the centre.

import {
  AmbientLight, Color, DirectionalLight, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three';

export interface Space { points: [number, number, number, 0 | 1 | 2][]; auc: number }
export interface SpaceView { show(s: Space): void; dispose(): void }

const COLORS = [new Color('#2fbf71'), new Color('#9aa29b'), new Color('#e5484d')];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (k: number) => 1 - Math.pow(1 - k, 3);

export function mountSpace(el: HTMLElement): SpaceView {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'space3d__canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  el.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.1, 100);
  scene.add(new AmbientLight(0xffffff, 0.9));
  const sun = new DirectionalLight(0xffffff, 1.4); sun.position.set(3, 5, 4); scene.add(sun);
  const world = new Group(); scene.add(world);

  const shell = new Mesh(new SphereGeometry(1, 48, 32), new MeshBasicMaterial({ color: 0x2fbf71, transparent: true, opacity: 0.07, depthWrite: false }));
  const ring = new Mesh(new SphereGeometry(1, 48, 32), new MeshBasicMaterial({ color: 0x2fbf71, wireframe: true, transparent: true, opacity: 0.09 }));
  world.add(shell, ring);
  const dot = new IcosahedronGeometry(0.05, 1);
  let mesh: InstancedMesh | null = null, targets: Vector3[] = [], t = 0, raf = 0, visible = false, disposed = false;
  let yaw = 0.6, pitch = 0.35, dragYaw = 0, dragPitch = 0;
  const m4 = new Matrix4(), v = new Vector3();

  const size = () => {
    const w = el.clientWidth || 600, h = el.clientHeight || 420;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < 520 ? 44 : 34; camera.updateProjectionMatrix();
  };
  const frame = (now: number) => {
    raf = 0;
    if (disposed) return;
    if (t < 1) t = Math.min(1, t + 1 / 70);
    const k = ease(t);
    if (mesh) {
      targets.forEach((p, i) => {
        const delay = Math.min(1, Math.max(0, k * 1.6 - (i % 40) / 60));
        v.copy(p).multiplyScalar(ease(delay));
        m4.makeTranslation(v.x, v.y, v.z);
        mesh!.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    const sway = reduced() ? 0 : now / 9000;
    const a = yaw + sway + dragYaw, p = Math.max(-0.9, Math.min(0.9, pitch + dragPitch)), r = 4.6;
    camera.position.set(Math.sin(a) * Math.cos(p) * r, Math.sin(p) * r, Math.cos(a) * Math.cos(p) * r);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    if (visible && (!reduced() || t < 1)) raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf && !disposed) raf = requestAnimationFrame(frame); };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }, { rootMargin: '60px' });
  io.observe(el);
  const ro = new ResizeObserver(() => { size(); kick(); });
  ro.observe(el);
  size();

  let dragging = false, sx = 0, sy = 0, by = 0, bp = 0;
  el.addEventListener('pointerdown', (e) => { dragging = true; sx = e.clientX; sy = e.clientY; by = dragYaw; bp = dragPitch; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!dragging) return; dragYaw = by + (e.clientX - sx) / 160; dragPitch = bp + (e.clientY - sy) / 260; kick(); });
  const end = () => { dragging = false; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);

  return {
    show(s) {
      if (mesh) { world.remove(mesh); mesh.dispose(); }
      const scale = 1.35, squash = (r: number) => Math.pow(r, 0.6);
      targets = s.points.map(([x, y, z]) => { const r = Math.hypot(x, y, z) || 1; return new Vector3(x, y, z).multiplyScalar((squash(r) / r) * scale); });
      // the alert line: the 99th percentile of the healthy memory's own distances, on the same compressed scale
      const mem = s.points.filter((p) => p[3] === 0).map(([x, y, z]) => Math.hypot(x, y, z)).sort((a, b) => a - b);
      const line = squash(mem[Math.floor(mem.length * 0.99)]) * scale;
      shell.scale.setScalar(line); ring.scale.setScalar(line);
      mesh = new InstancedMesh(dot, new MeshStandardMaterial({ roughness: 0.4, metalness: 0.05 }), targets.length);
      s.points.forEach((p, i) => mesh!.setColorAt(i, COLORS[p[3]]));
      world.add(mesh);
      t = reduced() ? 1 : 0;
      kick();
    },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      mesh?.dispose(); dot.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
