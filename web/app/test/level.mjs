// A uniform change in level (phone closer, different mic gain) must not raise an alert by itself.
import { fanSound } from '../js/synth.js';
import { features, fit, score } from '../js/model.js';
const m = fit([1, 2, 3, 4, 5].map((s) => features(fanSound({ seed: s }))));
for (const g of [0.5, 1, 1.6, 3]) {
  const ok = fanSound({ seed: 99 }).map((v) => v * g), bad = fanSound({ seed: 99, fault: true }).map((v) => v * g);
  const a = score(m, features(ok)), b = score(m, features(bad));
  console.log(`gain ${g}: healthy ${a.ratio.toFixed(2)} (p ${a.patternRatio.toFixed(2)} b ${a.bandRatio.toFixed(2)})  fault ${b.ratio.toFixed(2)}`);
}
