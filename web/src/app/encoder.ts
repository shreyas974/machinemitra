// The trained MachineMitra sound encoder (train/, exported to web/public/models/encoder.onnx), run on this
// phone with ONNX Runtime Web on WebAssembly. Loaded on first use; the recording never leaves the device.
// If it cannot load (an old browser, no WebAssembly), checks fall back to the two statistical detectors.

import { logmel } from '../core/dsp';

type Runner = (x: Float32Array, frames: number) => Promise<Float32Array>;
let runner: Promise<Runner> | null = null;
export let encoderMs = 0;

async function load(): Promise<Runner> {
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const session = await ort.InferenceSession.create('/models/encoder.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return async (x, frames) => {
    const out = await session.run({ mel: new ort.Tensor('float32', x, [1, frames, 128]) });
    return out.embedding.data as Float32Array;
  };
}

/** Start loading the encoder in the background (when a machine page opens), so a check does not wait. */
export function warmEncoder() { runner ??= load().catch((e) => { runner = null; throw e; }); }

/** The 128-number embedding of a clip, or null when the encoder is not available on this device. */
export async function embed(y: Float32Array): Promise<number[] | null> {
  try {
    warmEncoder();
    const run = await runner!;
    const t0 = performance.now();
    const frames = logmel(y);
    const x = new Float32Array(frames.length * 128);
    frames.forEach((f, i) => x.set(f, i * 128));
    let mean = 0;
    for (let i = 0; i < x.length; i++) mean += x[i];
    mean /= x.length;
    for (let i = 0; i < x.length; i++) x[i] -= mean; // the clip's level removed, as in training
    const e = await run(x, frames.length);
    encoderMs = performance.now() - t0;
    return Array.from(e, (v) => +v.toFixed(6));
  } catch (err) {
    console.warn('sound encoder unavailable on this device', err);
    return null;
  }
}
