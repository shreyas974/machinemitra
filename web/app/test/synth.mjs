import { fanSound } from '../js/synth.js';
import { features, fit, score, explain, status } from '../js/model.js';
import { bandLabel } from '../js/dsp.js';
const enroll = [1, 2, 3, 4, 5].map((s) => features(fanSound({ seed: s })));
const m = fit(enroll);
console.log('thresholds', m.tPattern.toFixed(2), m.tBand.toFixed(2), 'enroll', m.enrollScores.map((x) => x.toFixed(2)).join(' '));
for (const [name, o] of [['healthy 99', { seed: 99 }], ['healthy 7', { seed: 7 }], ['fault 99', { seed: 99, fault: true }], ['fault 8', { seed: 8, fault: true }]]) {
  const f = features(fanSound(o)); const s = score(m, f); const e = explain(m, f);
  console.log(name, s.ratio.toFixed(2), status(s.ratio), 'p', s.patternRatio.toFixed(2), 'b', s.bandRatio.toFixed(2), bandLabel(e.changes[0].band), e.changes[0].changeDb);
}
