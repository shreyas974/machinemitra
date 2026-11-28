import { describe, expect, it } from 'vitest';
import { fromHalf, packModel, toHalf, unpackModel } from '../codec';
import { fanSound } from '../synth';
import { features, fit, score } from '../model';

describe('half-float packing of a model', () => {
  it('round-trips values within half precision', () => {
    for (const v of [0, 1, -1, 0.333, -2.75, 7.5, 1e-5, 60000]) {
      expect(Math.abs(fromHalf(toHalf(v)) - v)).toBeLessThanOrEqual(Math.abs(v) * 1e-3 + 1e-7);
    }
  });

  it('scores a clip the same after the model goes through the cloud form', () => {
    const m = fit([1, 2, 3, 4].map((s) => features(fanSound({ seed: s }))));
    const back = unpackModel(packModel(m));
    expect(back.memory.length).toBe(m.memory.length);
    for (const o of [{ seed: 50 }, { seed: 51, fault: true }]) {
      const f = features(fanSound(o));
      expect(Math.abs(score(back, f).ratio - score(m, f).ratio)).toBeLessThan(0.01);
    }
  });
});
