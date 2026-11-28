"""Precompute the app's log-mel front end (mm/audio.py, identical to web/src/core/dsp.ts) for every DCASE clip.

Writes data/encoder/mels.npy (clips, 313 frames, 128 mels, float16, clip mean removed) and meta.json.
Run: python -m train.features
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from mm.audio import load, logmel

DATA = Path("data/dcase_parquet")
OUT = Path("data/encoder")
COLS = ["file_id", "split", "machine_type", "label", "domain", "section", "d1p", "d1v", "d2p", "d2v", "d3p", "d3v", "audio"]
FRAMES = 313


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for f in sorted(DATA.glob("train-*.parquet")) + sorted(DATA.glob("test-*.parquet")):
        rows += pq.read_table(f, columns=COLS).to_pylist()
    mels = np.zeros((len(rows), FRAMES, 128), np.float16)
    meta = []
    for i, r in enumerate(rows):
        s = logmel(load(r["audio"]["bytes"])).T  # frames x 128
        s = s - s.mean()
        n = min(FRAMES, s.shape[0])
        mels[i, :n] = s[:n]
        if n < FRAMES:
            mels[i, n:] = s[:FRAMES - n] if s.shape[0] >= FRAMES - n else 0
        meta.append({k: r[k] for k in COLS if k != "audio"})
        if i % 500 == 0:
            print(i, len(rows), flush=True)
    np.save(OUT / "mels.npy", mels)
    json.dump(meta, open(OUT / "meta.json", "w"))
    print("done", mels.shape)


if __name__ == "__main__":
    main()
