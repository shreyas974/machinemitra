"""Explain what changed in a recording compared with the machine's healthy baseline."""
from __future__ import annotations

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy.signal import welch

from .audio import SR

N_BANDS = 16
EDGES = np.geomspace(50, SR / 2, N_BANDS + 1)


def band_energy_db(y: np.ndarray) -> np.ndarray:
    """Mean power (dB) in N_BANDS log-spaced frequency bands."""
    f, p = welch(y, fs=SR, nperseg=2048)
    out = []
    for lo, hi in zip(EDGES[:-1], EDGES[1:]):
        m = (f >= lo) & (f < hi)
        out.append(10 * np.log10(p[m].mean() + 1e-12))
    return np.array(out)


def baseline(clips: list[np.ndarray]) -> dict:
    """Mean and spread of each healthy clip's band shape (its bands less their own mean), and the mean level."""
    e = np.stack([band_energy_db(y) for y in clips])
    shape = e - e.mean(axis=1, keepdims=True)
    return {"mean": shape.mean(0), "std": shape.std(0) + 0.5, "level": float(e.mean())}


def band_label(i: int) -> str:
    lo, hi = EDGES[i], EDGES[i + 1]
    fmt = lambda v: f"{v / 1000:.1f} kHz" if v >= 1000 else f"{v:.0f} Hz"
    return f"{fmt(lo)}–{fmt(hi)}"


def explain(y: np.ndarray, base: dict, top: int = 3) -> dict:
    """Top changed bands (dB change and z-score vs healthy spread) and an overall loudness change."""
    e = band_energy_db(y)
    delta = (e - e.mean()) - base["mean"]
    z = delta / base["std"]
    order = np.argsort(-np.abs(z))[:top]
    changes = [{"band": band_label(i), "change_db": round(float(delta[i]), 1), "z": round(float(z[i]), 1),
                "direction": "louder" if delta[i] > 0 else "quieter"} for i in order]
    return {"changes": changes, "overall_db": round(float(e.mean() - base.get("level", e.mean())), 1),
            "band_db": (e - e.mean()).tolist()}


def figure(base: dict, result: dict, title: str = "Sound profile vs healthy baseline"):
    """Bar chart of the band-energy change in dB, with the healthy spread shaded."""
    fig, ax = plt.subplots(figsize=(7, 3.2), dpi=110)
    x = np.arange(N_BANDS)
    delta = np.array(result["band_db"]) - base["mean"]
    colors = ["#c0392b" if abs(d / s) > 2 else "#7f8c8d" for d, s in zip(delta, base["std"])]
    ax.fill_between(x, -2 * base["std"], 2 * base["std"], color="#2e86c1", alpha=0.12, label="normal range (±2σ)")
    ax.bar(x, delta, color=colors)
    ax.axhline(0, color="black", lw=0.8)
    ax.set_xticks(x[::2])
    ax.set_xticklabels([band_label(i).split("–")[0] for i in x[::2]], fontsize=7, rotation=30)
    ax.set_ylabel("change (dB)")
    ax.set_xlabel("frequency band (start)")
    ax.set_title(title, fontsize=10)
    ax.legend(fontsize=7, loc="upper left")
    fig.tight_layout()
    return fig
