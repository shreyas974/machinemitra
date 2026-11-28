// Compare the browser detector with the Python reference on the same WAV files.
// Run: python -m scripts.make_demo_audio && npx tsx scripts/parity.ts demo_audio
import fs from 'node:fs';
import { logmel } from '../web/src/core/dsp';
import { explain, features, fit, score } from '../web/src/core/model';

function readWav(path: string): Float32Array { // PCM16 or float32 mono/stereo
  const b = fs.readFileSync(path);
  let p = 12, fmt = 0, data: [number, number] = [0, 0];
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = p + 8;
    if (id === 'data') data = [p + 8, sz];
    p += 8 + sz + (sz & 1);
  }
  const tag = b.readUInt16LE(fmt), ch = b.readUInt16LE(fmt + 2), bits = b.readUInt16LE(fmt + 14);
  const n = data[1] / (bits / 8) / ch, y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) { const o = data[0] + (i * ch + c) * (bits / 8); s += tag === 3 ? b.readFloatLE(o) : b.readInt16LE(o) / 32768; }
    y[i] = s / ch;
  }
  return y;
}

const dir = process.argv[2] || 'demo_audio';
const y = readWav(`${dir}/fan_healthy.wav`);
const lm = logmel(y);
console.log(JSON.stringify({ frames: lm.length, first: Array.from(lm[10].slice(0, 6), (v) => +v.toFixed(3)), mean: +(lm.flatMap((f) => Array.from(f)).reduce((a, b) => a + b, 0) / (lm.length * 128)).toFixed(4) }));
const enroll = [1, 2, 3, 4].map((i) => features(readWav(`${dir}/enroll_fan_${i}.wav`)));
const t0 = Date.now(); const model = fit(enroll); const fitMs = Date.now() - t0;
const out: Record<string, unknown> = { tPattern: +model.tPattern.toFixed(3), tBand: +model.tBand.toFixed(3), fitMs };
for (const name of ['fan_healthy', 'fan_SIMULATED_fault']) {
  const t1 = Date.now(); const f = features(readWav(`${dir}/${name}.wav`)); const s = score(model, f);
  out[name] = { ratio: +s.ratio.toFixed(3), patternRatio: +s.patternRatio.toFixed(3), bandRatio: +s.bandRatio.toFixed(3), ms: Date.now() - t1, top: explain(model, f).changes[0] };
}
console.log(JSON.stringify(out));
