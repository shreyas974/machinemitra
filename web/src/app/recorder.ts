// Microphone capture in the browser: raw PCM through the Web Audio API (works in Chrome and Safari), then
// resampled to 16 kHz with an OfflineAudioContext. Echo cancellation, noise suppression and auto gain are off,
// because they would change a machine's sound between recordings.

import { SR } from '../core/dsp';

type AudioCtor = typeof AudioContext;
const AC = (): AudioCtor => window.AudioContext || (window as unknown as { webkitAudioContext: AudioCtor }).webkitAudioContext;

export class Recorder {
  private chunks: Float32Array[] = [];
  private stopped = false;
  private stream?: MediaStream;
  private ctx?: AudioContext;
  private proc?: AudioNode;
  private raf = 0;
  private rate = SR;
  private done?: () => void;

  constructor(private opts: { seconds: number; onLevel?: (peak: number, buf: Float32Array) => void; onTick?: (t: number) => void }) {}

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot record audio. Open the app in Chrome or Safari over HTTPS.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const ctx = new (AC())();
    this.ctx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
    src.connect(analyser);
    // an AudioWorklet copies each block of samples off the audio thread; older browsers fall back to ScriptProcessor
    if (ctx.audioWorklet && 'AudioWorkletNode' in window) {
      await ctx.audioWorklet.addModule('/app/tap-worklet.js');
      const node = new AudioWorkletNode(ctx, 'mm-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
      node.port.onmessage = (e: MessageEvent<Float32Array>) => { if (!this.stopped) this.chunks.push(e.data); };
      src.connect(node);
      this.proc = node;
    } else {
      const sp = ctx.createScriptProcessor(4096, 1, 1);
      sp.onaudioprocess = (e) => { if (!this.stopped) this.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
      src.connect(sp); sp.connect(ctx.destination);
      this.proc = sp;
    }
    const t0 = performance.now();
    const buf = new Float32Array(analyser.fftSize);
    const loop = () => {
      if (this.stopped) return;
      analyser.getFloatTimeDomainData(buf);
      let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v));
      const t = (performance.now() - t0) / 1000;
      this.opts.onLevel?.(peak, buf);
      this.opts.onTick?.(Math.min(t, this.opts.seconds));
      if (t >= this.opts.seconds) { this.done?.(); return; }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return new Promise((resolve) => { this.done = resolve; });
  }

  async finish(): Promise<Float32Array> {
    this.release();
    const n = this.chunks.reduce((a, c) => a + c.length, 0);
    const raw = new Float32Array(n); let o = 0; for (const c of this.chunks) { raw.set(c, o); o += c.length; }
    await this.ctx?.close();
    return resample(raw, this.rate);
  }

  cancel() { this.release(); void this.ctx?.close().catch(() => {}); }

  private release() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.proc?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
  }
}

export async function resample(y: Float32Array, rate: number): Promise<Float32Array> {
  if (rate === SR) return y;
  const frames = Math.round((y.length * SR) / rate);
  const off = new OfflineAudioContext(1, frames, SR);
  const buf = off.createBuffer(1, y.length, rate);
  buf.getChannelData(0).set(y);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  return new Float32Array(out.getChannelData(0));
}

/** Decode an uploaded audio file (wav, m4a, mp3...) to 16 kHz mono. */
export async function decodeFile(file: File): Promise<Float32Array> {
  const ctx = new (AC())();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  await ctx.close();
  const ch = buf.numberOfChannels, n = buf.length, mono = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  return resample(mono, buf.sampleRate);
}
