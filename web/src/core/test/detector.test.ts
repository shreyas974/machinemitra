import { describe, expect, it } from 'vitest';
import { fanSound } from '../synth';
import { explain, features, fit, score, status } from '../model';
import { bandLabel, spectrogramBytes } from '../dsp';

// the sample machine: five healthy clips of the synthetic fan, then new clips with and without the fault
const model = fit([1, 2, 3, 4, 5].map((s) => features(fanSound({ seed: s }))));

describe('detector on the sample fan', () => {
  it('keeps new healthy clips under the alert line', () => {
    for (const seed of [7, 99, 512]) expect(score(model, features(fanSound({ seed }))).ratio).toBeLessThan(1);
  });

  it('flags the bearing fault well over the alert line, in the band of the new tone', () => {
    for (const seed of [8, 99]) {
      const f = features(fanSound({ seed, fault: true }));
      const s = score(model, f);
      expect(s.ratio).toBeGreaterThan(1.25);
      expect(status(s.ratio)).toBe('alert');
      expect(bandLabel(explain(model, f).changes[0].band)).toBe('3.1 kHz–4.2 kHz');
    }
  });

  it('ignores a uniform change in level (phone closer, other mic gain)', () => {
    for (const g of [0.5, 1.6, 3]) {
      const ok = fanSound({ seed: 99 }).map((v) => v * g), bad = fanSound({ seed: 99, fault: true }).map((v) => v * g);
      expect(score(model, features(ok)).ratio).toBeLessThan(1);
      expect(score(model, features(bad)).ratio).toBeGreaterThan(1.25);
    }
  });

  it('draws a 96 x 64 spectrogram for the 3D view', () => {
    const b = spectrogramBytes(fanSound({ seed: 3 }));
    expect(b.length).toBe(96 * 64);
    expect(Math.max(...b)).toBeGreaterThan(200);
  });
});
