// The website's 3D sound demo, computed once from the app's own detector: the sample fan learned from 5 healthy
// clips, then one clip running well and one with the simulated bearing fault. Run: npx tsx scripts/site-sound.ts
import fs from 'node:fs';
import { bandLabel, spectrogramBytes } from '../web/src/core/dsp';
import { bandDeviation, explain, features, fit, score } from '../web/src/core/model';
import { fanSound } from '../web/src/core/synth';

const model = fit([1, 2, 3, 4, 5].map((s) => features(fanSound({ seed: s }))));
const clip = (fault: boolean) => {
  const y = fanSound({ seed: 99, fault });
  const f = features(y), s = score(model, f), top = explain(model, f).changes[0];
  return {
    spec: Buffer.from(spectrogramBytes(y)).toString('base64'),
    dev: bandDeviation(model, f.profile).map((z) => Math.round(z * 10) / 10),
    ratio: +s.ratio.toFixed(2), pattern: +s.patternRatio.toFixed(2), band: +s.bandRatio.toFixed(2),
    mark: `${bandLabel(top.band)} ${top.changeDb > 0 ? '+' : ''}${top.changeDb.toFixed(1)} dB`,
  };
};
const out = { nBands: 64, nFrames: 96, ok: clip(false), fault: clip(true) };
fs.writeFileSync(new URL('../web/public/sound/fan-3d.json', import.meta.url), JSON.stringify(out));
console.log('ok', out.ok.ratio, out.ok.mark, '| fault', out.fault.ratio, out.fault.pattern, out.fault.band, out.fault.mark);
