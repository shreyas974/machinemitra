import type { NeuralModel } from './neural';

// Shared types of the detector, the ticket agent and the stored records. The core modules are pure: no DOM,
// so the browser, Node tests and the Vercel API all run the same code.

export type Status = 'healthy' | 'watch' | 'alert';
export type Lang = 'en' | 'hi';
export type Severity = 'watch' | 'inspect-soon' | 'stop-and-inspect';
export type Source = 'mic' | 'upload' | 'sample';

/** Everything one clip contributes to the model, computed once. */
export interface ClipFeatures {
  vecs: Float32Array[];   // stacked log-mel frames, 5 x 64 each
  profile: Float64Array;  // the clip's mean 64-band log-mel shape
  bands: Float64Array;    // 16 Welch bands in dB, for the explanation
  level: number;          // the clip's mean level, removed from vecs and profile
}

/** A machine's learned healthy sound. Plain data: stored on the device and, packed, in the cloud. */
export interface Model {
  version: 1;
  nClips: number;
  seed: number;
  mean: number[];
  std: number[];
  memory: Float32Array[];
  bandMean: number[];
  bandStd: number[];
  tPattern: number;
  tBand: number;
  enrollScores: number[];
  explainMean: number[];
  explainStd: number[];
  explainLevel: number;
  neural?: NeuralModel;   // the trained encoder's healthy memory, when the clips have embeddings
}

export interface Score {
  pattern: number;
  band: number;
  patternRatio: number;
  bandRatio: number;
  neuralRatio?: number;
  ratio: number;
}

export interface Change {
  band: number;
  changeDb: number;
  z: number;
  direction: 'louder' | 'quieter';
}

export interface Explanation {
  changes: Change[];
  overallDb: number;
  delta: number[];
  spread: number[];
}

export interface Facts {
  machine: { name: string; type?: string; location?: string };
  ratio: number;
  patternRatio: number;
  bandRatio: number;
  history: { ratio: number; status: Status }[];
  changes: (Change & { label: string })[];
  overallDb: number;
}

export interface Ticket {
  machine: string;
  severity: Severity;
  language: Lang;
  summary: string;
  evidence: string[];
  whatChanged: string;
  checks: string[];
  safety: string;
}
