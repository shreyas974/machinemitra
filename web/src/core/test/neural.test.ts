import { describe, expect, it } from 'vitest';
import { NEURAL_FLOOR, fitNeural, nearest, neuralRatio } from '../neural';

const unit = (v: number[]) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

describe('neural memory', () => {
  const memory = [unit([1, 0.01, 0]), unit([1, -0.02, 0.01]), unit([1, 0.015, -0.01])];
  const m = fitNeural(memory);

  it('sets the alert line from held-out clips, never under the floor', () => {
    expect(m.threshold).toBeGreaterThanOrEqual(NEURAL_FLOOR);
    expect(m.memory.length).toBe(3);
  });

  it('keeps a healthy-like clip under the line and puts a different one far over it', () => {
    expect(neuralRatio(m, unit([1, 0, 0.005]))).toBeLessThan(1);
    expect(neuralRatio(m, unit([0.4, 0.9, 0.1]))).toBeGreaterThan(1.25);
    expect(nearest(m.memory, memory[0])).toBeLessThan(1e-4);
  });
});
