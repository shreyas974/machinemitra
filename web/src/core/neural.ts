// The neural detector's arithmetic: a machine's healthy memory is the encoder embeddings of its healthy clips
// (128 numbers each, unit length); a check scores its cosine distance to the nearest of them. The alert line
// comes from the healthy clips themselves, each held out in turn (train/eval_app.py measures this rule on
// DCASE 2025), with a small floor so a machine learned from near-identical clips is not over-sensitive.

export const NEURAL_VERSION = 1;
export const NEURAL_FLOOR = 0.02;    // cosine distance; near-identical healthy clips otherwise set a hair-trigger line
export const NEURAL_MARGIN = 1.25;   // the held-out distances are multiplied by this before they become the line

export interface NeuralModel { version: number; dim: number; memory: number[][]; threshold: number }

export const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Cosine distance to the nearest embedding in memory (embeddings are unit length). */
export function nearest(memory: ArrayLike<number>[], e: ArrayLike<number>): number {
  let best = Infinity;
  for (const m of memory) best = Math.min(best, 1 - dot(m, e));
  return best;
}

/** Learn a machine's neural memory from 2 or more healthy clip embeddings. */
export function fitNeural(embs: number[][]): NeuralModel {
  if (embs.length < 2) throw new Error('Record at least 2 healthy clips to enroll a machine.');
  const held = embs.map((e, i) => nearest(embs.filter((_, j) => j !== i), e));
  const threshold = Math.max(NEURAL_FLOOR, Math.max(...held) * NEURAL_MARGIN);
  return { version: NEURAL_VERSION, dim: embs[0].length, memory: embs.map((e) => e.map((v) => +v.toFixed(5))), threshold };
}

/** The check's distance divided by the alert line: 1.0 is the line, as for the other detectors. */
export const neuralRatio = (m: NeuralModel, e: ArrayLike<number>) => nearest(m.memory, e) / m.threshold;
