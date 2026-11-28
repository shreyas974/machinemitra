"""Write demo_audio/ from the DCASE 2025 development set, for the Python-JavaScript parity test.

- enroll_fan_1..4.wav: healthy fan clips of one operating condition
- fan_healthy.wav: another healthy clip of that fan
- fan_SIMULATED_fault.wav: the healthy clip with an added 3.15 kHz tone and a 25 Hz wobble (a simulated fault)

Usage: python -m scripts.make_demo_audio   (needs data/dcase_parquet from scripts/get_dcase.sh)
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import soundfile as sf

from mm.audio import SR, load

DATA = Path("data/dcase_parquet")


def simulated_fault(y: np.ndarray) -> np.ndarray:
    t = np.arange(y.size) / SR
    rms = np.sqrt(np.mean(y ** 2))
    return (y * (1 + 0.25 * np.sin(2 * np.pi * 25 * t)) + 1.2 * rms * np.sqrt(2) * np.sin(2 * np.pi * 3150 * t)).astype(np.float32)


def main() -> None:
    rows = []
    for f in sorted(DATA.glob("train-*.parquet")):
        rows += pq.read_table(f, columns=["machine_type", "label", "domain", "d1v", "audio"],
                              filters=[("machine_type", "=", 1)]).to_pylist()
    fan = [r for r in rows if r["label"] == 0 and r["domain"] == 0 and r["d1v"] == 3]
    out = Path("demo_audio"); out.mkdir(exist_ok=True)
    for i, r in enumerate(fan[-5:-1]):
        sf.write(out / f"enroll_fan_{i + 1}.wav", load(r["audio"]["bytes"]), SR)
    healthy = load(fan[-1]["audio"]["bytes"])
    sf.write(out / "fan_healthy.wav", healthy, SR)
    sf.write(out / "fan_SIMULATED_fault.wav", simulated_fault(healthy), SR)
    print("demo_audio/ written")


if __name__ == "__main__":
    main()
