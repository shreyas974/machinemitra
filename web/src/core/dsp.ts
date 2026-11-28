// Signal processing for MachineMitra, matching the Python reference (mm/audio.py, mm/explain.py):
// librosa-style log-mel (n_fft 1024, hop 512, 128 Slaney mels, power_to_db with top_db 80) and a
// Welch spectrum for the band explanation. Pure functions: no DOM, so Node can test them.

export const SR = 16000;
export const N_FFT = 1024;
export const HOP = 512;
export const N_MELS = 128;

// ---------------------------------------------------------------- FFT (in place, radix 2)
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const windows = new Map<number, Float64Array>();
function hann(n: number): Float64Array { // periodic Hann, as scipy.signal.get_window('hann', n)
  let w = windows.get(n);
  if (!w) {
    w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    windows.set(n, w);
  }
  return w;
}

// ---------------------------------------------------------------- mel filterbank (librosa, htk=False, norm='slaney')
const F_SP = 200 / 3, MIN_LOG_HZ = 1000, MIN_LOG_MEL = MIN_LOG_HZ / F_SP, LOGSTEP = Math.log(6.4) / 27;
const hzToMel = (f: number) => (f < MIN_LOG_HZ ? f / F_SP : MIN_LOG_MEL + Math.log(f / MIN_LOG_HZ) / LOGSTEP);
const melToHz = (m: number) => (m < MIN_LOG_MEL ? F_SP * m : MIN_LOG_HZ * Math.exp(LOGSTEP * (m - MIN_LOG_MEL)));

type SparseRow = [bin: number, weight: number][];
let MEL: SparseRow[] | null = null;
function melBank(): SparseRow[] {
  if (MEL) return MEL;
  const nBins = N_FFT / 2 + 1;
  const freqs = Float64Array.from({ length: nBins }, (_, i) => (i * SR) / N_FFT);
  const mMin = hzToMel(0), mMax = hzToMel(SR / 2);
  const hz = Array.from({ length: N_MELS + 2 }, (_, i) => melToHz(mMin + ((mMax - mMin) * i) / (N_MELS + 1)));
  const bank: SparseRow[] = [];
  for (let m = 0; m < N_MELS; m++) {
    const lo = hz[m], c = hz[m + 1], hi = hz[m + 2], enorm = 2 / (hi - lo);
    const row: SparseRow = [];
    for (let k = 0; k < nBins; k++) {
      const w = Math.max(0, Math.min((freqs[k] - lo) / (c - lo), (hi - freqs[k]) / (hi - c)));
      if (w > 0) row.push([k, w * enorm]);
    }
    bank.push(row);
  }
  MEL = bank;
  return bank;
}

/** Log-mel spectrogram in dB, as an array of frames (each a Float32Array of N_MELS). */
export function logmel(y: Float32Array): Float32Array[] {
  const pad = N_FFT / 2;
  const n = y.length;
  const nFrames = 1 + Math.floor(n / HOP);
  const w = hann(N_FFT), bank = melBank();
  const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
  const frames: Float32Array[] = [];
  let maxDb = -Infinity;
  for (let t = 0; t < nFrames; t++) {
    const start = t * HOP - pad; // zero padding on both sides (librosa pad_mode 'constant')
    for (let i = 0; i < N_FFT; i++) {
      const j = start + i;
      re[i] = j >= 0 && j < n ? y[j] * w[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    const out = new Float32Array(N_MELS);
    for (let m = 0; m < N_MELS; m++) {
      let s = 0;
      for (const [k, wt] of bank[m]) s += wt * (re[k] * re[k] + im[k] * im[k]);
      const db = 10 * Math.log10(Math.max(1e-10, s + 1e-10));
      out[m] = db;
      if (db > maxDb) maxDb = db;
    }
    frames.push(out);
  }
  const floor = maxDb - 80; // top_db
  for (const f of frames) for (let m = 0; m < N_MELS; m++) if (f[m] < floor) f[m] = floor;
  return frames;
}

/** Pool 128 mel bands to 64 by averaging neighbouring pairs (as reshape(64, 2, T).mean(1)). */
export function pool(frames: Float32Array[], nOut = 64): Float32Array[] {
  const g = N_MELS / nOut;
  return frames.map((f) => {
    const o = new Float32Array(nOut);
    for (let b = 0; b < nOut; b++) { let s = 0; for (let k = 0; k < g; k++) s += f[b * g + k]; o[b] = s / g; }
    return o;
  });
}

// ---------------------------------------------------------------- Welch spectrum and the 16 explanation bands
export const N_BANDS = 16;
export const EDGES: number[] = Array.from({ length: N_BANDS + 1 }, (_, i) => 50 * Math.pow(SR / 2 / 50, i / N_BANDS));

export function bandEnergyDb(y: Float32Array): Float64Array {
  const nper = 2048, step = 1024, w = hann(nper);
  let wss = 0; for (let i = 0; i < nper; i++) wss += w[i] * w[i];
  const nBins = nper / 2 + 1, acc = new Float64Array(nBins);
  const re = new Float64Array(nper), im = new Float64Array(nper);
  let segs = 0;
  for (let s = 0; s + nper <= y.length; s += step) {
    let mean = 0; for (let i = 0; i < nper; i++) mean += y[s + i]; mean /= nper;
    for (let i = 0; i < nper; i++) { re[i] = (y[s + i] - mean) * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < nBins; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    segs++;
  }
  const scale = 1 / (SR * wss * Math.max(1, segs));
  const out = new Float64Array(N_BANDS);
  for (let b = 0; b < N_BANDS; b++) {
    let s = 0, c = 0;
    for (let k = 0; k < nBins; k++) {
      const f = (k * SR) / nper;
      if (f >= EDGES[b] && f < EDGES[b + 1]) { s += acc[k] * scale * (k === 0 || k === nBins - 1 ? 1 : 2); c++; }
    }
    out[b] = 10 * Math.log10((c ? s / c : 0) + 1e-12);
  }
  return out;
}

export function bandLabel(i: number): string {
  const fmt = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
  return `${fmt(EDGES[i])}–${fmt(EDGES[i + 1])}`;
}

/** A short problem description, or null if the clip is usable. */
export function checkClip(y: Float32Array, minSeconds = 2): string | null {
  if (y.length < minSeconds * SR) return `Recording is too short (${(y.length / SR).toFixed(1)} s). Record at least ${minSeconds} seconds.`;
  let e = 0; for (let i = 0; i < y.length; i++) e += y[i] * y[i];
  if (Math.sqrt(e / y.length) < 1e-4) return 'Recording is silent. Allow the microphone and hold the phone close to the machine.';
  return null;
}

/**
 * A small picture of the sound for the 3D view: the pooled log-mel (64 bands) averaged into `nFrames` time
 * steps, each value scaled from [floor, floor + 80 dB] to 0..255. 64 x 96 bytes, kept with a check.
 */
export function spectrogramBytes(y: Float32Array, nFrames = 96, nBands = 64): Uint8Array {
  const frames = pool(logmel(y), nBands);
  const out = new Uint8Array(nFrames * nBands);
  let max = -Infinity;
  for (const f of frames) for (let b = 0; b < nBands; b++) if (f[b] > max) max = f[b];
  const floor = max - 80;
  for (let t = 0; t < nFrames; t++) {
    const a = Math.floor((t * frames.length) / nFrames), z = Math.max(a + 1, Math.floor(((t + 1) * frames.length) / nFrames));
    for (let b = 0; b < nBands; b++) {
      let s = 0; for (let k = a; k < z; k++) s += frames[k][b];
      out[t * nBands + b] = Math.max(0, Math.min(255, Math.round(((s / (z - a) - floor) / 80) * 255)));
    }
  }
  return out;
}
