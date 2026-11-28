// Sample machine sounds for trying the app without a machine nearby. They are synthetic and labelled so in the UI:
// a fan motor (rotation, blade pass and its harmonics over airflow noise). The "fault" adds a bearing-like tone
// at 3.15 kHz and a 25 Hz wobble, the kind of change the band and pattern detectors are built to catch.

import { SR } from './dsp';

function rand(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function fanSound({ seconds = 10, seed = 1, fault = false }: { seconds?: number; seed?: number; fault?: boolean } = {}): Float32Array {
  const r = rand(seed), n = Math.round(seconds * SR), y = new Float32Array(n);
  const rot = 24.6 + (r() - 0.5) * 0.1;           // rotation, Hz
  const blade = rot * 5;                           // five blades
  const ph = Array.from({ length: 8 }, () => r() * Math.PI * 2);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0.06 * Math.sin(2 * Math.PI * rot * t + ph[0]);
    for (let k = 1; k <= 5; k++) s += (0.09 / k) * Math.sin(2 * Math.PI * blade * k * t + ph[k]);
    s += 0.02 * Math.sin(2 * Math.PI * 100 * t + ph[6]);   // mains hum of the motor
    const w = r() * 2 - 1; lp += 0.08 * (w - lp); lp2 += 0.3 * (w - lp2);
    s += 0.18 * lp + 0.03 * lp2;                          // airflow noise, mostly low
    s *= 1 + 0.03 * Math.sin(2 * Math.PI * 0.4 * t + ph[7]);
    if (fault) {
      s *= 1 + 0.25 * Math.sin(2 * Math.PI * 25 * t);
      s += 0.05 * Math.sin(2 * Math.PI * 3150 * t) * (0.8 + 0.2 * Math.sin(2 * Math.PI * rot * t));
    }
    y[i] = s * 0.8;
  }
  return y;
}
