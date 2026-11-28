// Microphone capture in the browser: raw PCM through the Web Audio API (works in Chrome and Safari), then
// resampled to 16 kHz with an OfflineAudioContext. Echo cancellation, noise suppression and auto gain are off,
// because they would change a machine's sound between recordings.

import { SR } from './dsp.js';

export class Recorder {
  constructor({ seconds = 10, onLevel, onTick } = {}) {
    this.seconds = seconds; this.onLevel = onLevel; this.onTick = onTick;
    this.chunks = []; this.stopped = false;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record audio. Open the app in Chrome or Safari over HTTPS.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.rate = this.ctx.sampleRate;
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    // an AudioWorklet copies each block of samples off the audio thread; older browsers fall back to ScriptProcessor
    if (this.ctx.audioWorklet && window.AudioWorkletNode) {
      const code = "registerProcessor('mm-tap', class extends AudioWorkletProcessor { process(i) { if (i[0] && i[0][0]) this.port.postMessage(i[0][0].slice(0)); return true; } });";
      const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      this.proc = new AudioWorkletNode(this.ctx, 'mm-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
      this.proc.port.onmessage = (e) => { if (!this.stopped) this.chunks.push(e.data); };
      src.connect(this.proc);
    } else {
      this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
      this.proc.onaudioprocess = (e) => { if (!this.stopped) this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
      src.connect(this.proc); this.proc.connect(this.ctx.destination);
    }
    this.t0 = performance.now();
    const buf = new Float32Array(this.analyser.fftSize);
    const loop = () => {
      if (this.stopped) return;
      this.analyser.getFloatTimeDomainData(buf);
      let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v));
      const t = (performance.now() - this.t0) / 1000;
      this.onLevel?.(peak, buf);
      this.onTick?.(Math.min(t, this.seconds));
      if (t >= this.seconds) { this.done?.(); return; }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return new Promise((resolve) => { this.done = resolve; });
  }

  async finish() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.proc?.disconnect(); this.stream?.getTracks().forEach((t) => t.stop());
    const n = this.chunks.reduce((a, c) => a + c.length, 0);
    const raw = new Float32Array(n); let o = 0; for (const c of this.chunks) { raw.set(c, o); o += c.length; }
    await this.ctx?.close();
    return resample(raw, this.rate);
  }

  cancel() { this.stopped = true; cancelAnimationFrame(this.raf); this.proc?.disconnect(); this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close(); }
}

export async function resample(y, rate) {
  if (rate === SR) return y;
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const frames = Math.round((y.length * SR) / rate);
  const off = new Off(1, frames, SR);
  const buf = off.createBuffer(1, y.length, rate); buf.copyToChannel ? buf.copyToChannel(y, 0) : buf.getChannelData(0).set(y);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return new Float32Array(out.getChannelData(0));
}

/** Decode an uploaded audio file (wav, m4a, mp3...) to 16 kHz mono. */
export async function decodeFile(file) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  await ctx.close();
  const ch = buf.numberOfChannels, n = buf.length, mono = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  return resample(mono, buf.sampleRate);
}
