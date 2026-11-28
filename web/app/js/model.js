// The healthy-only machine model, the same algorithm as mm/scorer.py:
//   1. pattern detector: stacked log-mel frames vs a 1-NN memory of healthy frames (mean of the top 10% distances)
//   2. band detector: per-band deviation of the clip's average log-mel from the healthy mean (largest |z|)
// Each is calibrated on held-out healthy clips; the score is the larger ratio to its threshold (1.0 = alert line).

import { bandEnergyDb, logmel, pool } from './dsp.js';

const CONTEXT = 5, STRIDE = 2, MEMORY_PER_CLIP = 64, TOP_FRACTION = 0.1, TOP_BANDS = 1, MIN_BAND_STD = 0.75, PCT = 99;
const MIN_BAND_Z = 4; // the band alert line is never under 4 healthy spreads (3 dB at the floor)
const DIM_BANDS = 64;

/** Everything one clip contributes, computed once: frame vectors, band profile, explanation spectrum. */
export function features(y) {
  const s = pool(logmel(y), DIM_BANDS); // frames x 64
  // compare the shape of the sound, not its loudness: a phone held closer or a different mic gain shifts every
  // band by the same dB, so each clip's mean level is removed (the change in level is reported separately)
  let level = 0; for (const f of s) for (let b = 0; b < DIM_BANDS; b++) level += f[b];
  level /= s.length * DIM_BANDS;
  for (const f of s) for (let b = 0; b < DIM_BANDS; b++) f[b] -= level;
  const n = s.length - CONTEXT + 1;
  const vecs = [];
  for (let i = 0; i < n; i += STRIDE) {
    const v = new Float32Array(CONTEXT * DIM_BANDS);
    for (let c = 0; c < CONTEXT; c++) v.set(s[i + c], c * DIM_BANDS);
    vecs.push(v);
  }
  const profile = new Float64Array(DIM_BANDS);
  for (const f of s) for (let b = 0; b < DIM_BANDS; b++) profile[b] += f[b];
  for (let b = 0; b < DIM_BANDS; b++) profile[b] /= s.length;
  return { vecs, profile, bands: bandEnergyDb(y), level };
}

const avg = (xs) => Array.from(xs).reduce((a, b) => a + b, 0) / xs.length;
const shapeOf = (bands) => { const m = avg(bands); return Array.from(bands, (b) => b - m); };

// a small seeded generator so a machine's memory is the same on every rebuild
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function sample(arr, k, rand) {
  if (arr.length <= k) return arr.slice();
  const idx = arr.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, k).map((i) => arr[i]);
}
function percentile(xs, p) { // numpy's default linear interpolation
  const a = [...xs].sort((x, y) => x - y); const r = (p / 100) * (a.length - 1); const lo = Math.floor(r), hi = Math.ceil(r);
  return a[lo] + (a[hi] - a[lo]) * (r - lo);
}
const thresholdOf = (xs) => (xs.length >= 10 ? percentile(xs, PCT) : Math.max(...xs) * 1.1);

function nnScore(vecs, memory, mean, std) {
  const D = mean.length, ds = new Float64Array(vecs.length), q = new Float64Array(D);
  for (let i = 0; i < vecs.length; i++) {
    const v = vecs[i];
    for (let d = 0; d < D; d++) q[d] = (v[d] - mean[d]) / std[d];
    let best = Infinity;
    for (const m of memory) {
      let s = 0;
      for (let d = 0; d < D && s < best; d++) { const x = q[d] - m[d]; s += x * x; }
      if (s < best) best = s;
    }
    ds[i] = Math.sqrt(best);
  }
  const sorted = Array.from(ds).sort((a, b) => b - a);
  const k = Math.max(1, Math.floor(sorted.length * TOP_FRACTION));
  let t = 0; for (let i = 0; i < k; i++) t += sorted[i];
  return t / k;
}
function bandScore(profile, bMean, bStd) {
  const z = Array.from(profile, (p, b) => Math.abs(p - bMean[b]) / bStd[b]).sort((a, b) => b - a);
  let t = 0; for (let i = 0; i < TOP_BANDS; i++) t += z[i];
  return t / TOP_BANDS;
}
function meanStd(rows, floor = 0) {
  const D = rows[0].length, mean = new Float64Array(D), std = new Float64Array(D);
  for (const r of rows) for (let d = 0; d < D; d++) mean[d] += r[d];
  for (let d = 0; d < D; d++) mean[d] /= rows.length;
  for (const r of rows) for (let d = 0; d < D; d++) std[d] += (r[d] - mean[d]) ** 2;
  for (let d = 0; d < D; d++) std[d] = Math.sqrt(std[d] / rows.length);
  return { mean, std, floor };
}

/** Learn a machine from the features of 2 or more healthy clips. Returns a plain, storable object. */
export function fit(clipFeatures, seed = 0) {
  if (clipFeatures.length < 2) throw new Error('Record at least 2 healthy clips to enroll a machine.');
  const rand = rng(seed + 1);
  const perClip = clipFeatures.map((f) => sample(f.vecs, MEMORY_PER_CLIP, rand));
  const all = perClip.flat();
  const { mean, std } = meanStd(all);
  for (let d = 0; d < std.length; d++) std[d] += 1e-3;
  const norm = (v) => Float32Array.from(v, (x, d) => (x - mean[d]) / std[d]);
  const memByClip = perClip.map((vs) => vs.map(norm));
  const profiles = clipFeatures.map((f) => f.profile);
  const bs = meanStd(profiles);
  const bandStd = bs.std.map((x) => Math.max(x, MIN_BAND_STD));

  // held-out calibration: leave-one-out for a few clips, 5-fold for many
  const n = clipFeatures.length;
  const fold = (i) => (n <= 20 ? i : i % 5);
  const folds = [...new Set(clipFeatures.map((_, i) => fold(i)))];
  const pat = [], band = [];
  for (const f of folds) {
    const keep = [], held = [];
    clipFeatures.forEach((_, i) => (fold(i) === f ? held : keep).push(i));
    const mem = keep.flatMap((i) => memByClip[i]);
    const kp = meanStd(keep.map((i) => profiles[i]));
    const kstd = kp.std.map((x) => Math.max(x, MIN_BAND_STD));
    for (const i of held) {
      pat.push(nnScore(clipFeatures[i].vecs, mem, mean, std));
      band.push(bandScore(profiles[i], kp.mean, kstd));
    }
  }
  const tPattern = thresholdOf(pat), tBand = Math.max(thresholdOf(band), MIN_BAND_Z);
  // the explanation baseline: mean and spread of each clip's 16-band shape (its bands less their own mean)
  const eb = meanStd(clipFeatures.map((f) => shapeOf(f.bands)));
  const levelMean = clipFeatures.reduce((a, f) => a + avg(f.bands), 0) / n;
  return {
    version: 1, nClips: n, seed,
    mean: Array.from(mean), std: Array.from(std),
    memory: memByClip.flat(), // Float32Arrays; IndexedDB stores them as they are
    bandMean: Array.from(bs.mean), bandStd: Array.from(bandStd),
    tPattern, tBand,
    enrollScores: pat.map((p, i) => Math.max(p / tPattern, band[i] / tBand)),
    explainMean: Array.from(eb.mean), explainStd: Array.from(eb.std, (x) => x + 0.5), explainLevel: levelMean,
  };
}

/** Score one clip's features against a fitted model. */
export function score(model, f) {
  const pattern = nnScore(f.vecs, model.memory, model.mean, model.std);
  const band = bandScore(f.profile, model.bandMean, model.bandStd);
  const patternRatio = pattern / model.tPattern, bandRatio = band / model.tBand;
  return { pattern, band, patternRatio, bandRatio, ratio: Math.max(patternRatio, bandRatio) };
}

export function status(ratio) {
  if (ratio <= 1) return 'healthy';
  return ratio <= 1.25 ? 'watch' : 'alert';
}

/** Which of the 16 bands moved most against the healthy baseline. */
export function explain(model, f, top = 3) {
  const delta = Array.from(shapeOf(f.bands), (b, i) => b - model.explainMean[i]);
  const z = delta.map((d, i) => d / model.explainStd[i]);
  const order = z.map((v, i) => [Math.abs(v), i]).sort((a, b) => b[0] - a[0]).slice(0, top).map(([, i]) => i);
  const overall = avg(f.bands) - (model.explainLevel ?? avg(f.bands));
  return {
    changes: order.map((i) => ({ band: i, changeDb: +delta[i].toFixed(1), z: +z[i].toFixed(1), direction: delta[i] > 0 ? 'louder' : 'quieter' })),
    overallDb: +overall.toFixed(1),
    delta: delta.map((d) => +d.toFixed(2)),
    spread: model.explainStd.map((s) => +s.toFixed(2)),
  };
}
