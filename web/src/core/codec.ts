// Packing a model's healthy memory for the cloud: 320-dimensional vectors as IEEE half floats, so a machine
// learned from 5 clips (320 vectors) is 200 KB instead of 400 KB and fits a Firestore document many times over.

import type { Model } from './types';

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);          // inf, nan
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;                                  // overflow to inf
  if (e <= 0) {                                                         // subnormal or zero
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    let h = mant >>> shift;
    if ((mant >>> (shift - 1)) & 1) h += 1;                             // round half up
    return sign | h;
  }
  let h = sign | (e << 10) | (mant >>> 13);
  if (mant & 0x1000) h += 1;                                            // round to nearest
  return h;
}

export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const e = (h >>> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return sign * m * 2 ** -24;
  if (e === 0x1f) return m ? NaN : sign * Infinity;
  return sign * (1 + m / 1024) * 2 ** (e - 15);
}

/** Vectors of one length to half-float bytes (little endian). */
export function packVectors(vs: Float32Array[]): Uint8Array {
  const dim = vs[0]?.length ?? 0;
  const out = new Uint8Array(vs.length * dim * 2);
  const dv = new DataView(out.buffer);
  let o = 0;
  for (const v of vs) for (let d = 0; d < dim; d++, o += 2) dv.setUint16(o, toHalf(v[d]), true);
  return out;
}

export function unpackVectors(bytes: Uint8Array, dim: number): Float32Array[] {
  const n = Math.floor(bytes.byteLength / 2 / dim);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Float32Array[] = [];
  let o = 0;
  for (let i = 0; i < n; i++) {
    const v = new Float32Array(dim);
    for (let d = 0; d < dim; d++, o += 2) v[d] = fromHalf(dv.getUint16(o, true));
    out.push(v);
  }
  return out;
}

/** The cloud form of a model: everything as numbers and arrays, the memory as half-float bytes. */
export interface PackedModel extends Omit<Model, 'memory'> { dim: number; count: number; memory: Uint8Array }

export function packModel(m: Model): PackedModel {
  const { memory, ...rest } = m;
  return { ...rest, dim: memory[0]?.length ?? 0, count: memory.length, memory: packVectors(memory) };
}

export function unpackModel(p: PackedModel): Model {
  const { memory, dim, count, ...rest } = p;
  const vs = unpackVectors(memory, dim);
  if (vs.length !== count) throw new Error('A machine model arrived incomplete. Open the app on the phone that learned it.');
  return { ...rest, memory: vs };
}
