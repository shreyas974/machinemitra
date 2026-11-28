"""Per-machine anomaly model learned from healthy recordings only.

Two complementary detectors, each calibrated on held-out healthy clips:
  1. Pattern detector: stacked log-mel frames vs a k-NN memory of healthy frames. The clip score is the
     mean of its largest nearest-neighbour distances, so short abnormal events are not averaged away.
  2. Band detector: the clip's average energy in each mel band vs the healthy mean and spread. Catches
     narrow changes (a new tone, a louder band) that barely move a distance over hundreds of dimensions.
The final score is the larger of the two scores divided by its own threshold, so 1.0 is the alert line.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from sklearn.neighbors import NearestNeighbors

from .audio import logmel

N_MELS = 64          # mel bands after pooling
CONTEXT = 5          # frames stacked per vector
STRIDE = 2           # frame step between vectors
MEMORY_PER_CLIP = 64 # vectors kept per enrollment clip
TOP_FRACTION = 0.1   # fraction of highest frame distances averaged into the clip score
TOP_BANDS = 1        # band detector uses the |z| of the most-changed band
MIN_BAND_STD = 0.75  # dB floor on the healthy spread, so few enrollment clips don't make it over-sensitive
MIN_BAND_Z = 4.0     # the band detector's alert line is never under 4 healthy spreads (3 dB at the floor)
THRESHOLD_PCT = 99.0


def pooled_logmel(y: np.ndarray) -> np.ndarray:
    """64-band log-mel with the clip's mean level removed: the shape of the sound, not its loudness, so a phone
    held closer or a different mic gain does not look like a fault."""
    s = logmel(y)
    s = s.reshape(N_MELS, -1, s.shape[1]).mean(axis=1)
    return s - s.mean()


def frame_vectors(y: np.ndarray, s: np.ndarray | None = None) -> np.ndarray:
    """Stack CONTEXT consecutive pooled log-mel frames into vectors, shape (n, CONTEXT*N_MELS)."""
    frames = (pooled_logmel(y) if s is None else s).T
    n = frames.shape[0] - CONTEXT + 1
    if n <= 0:
        return np.empty((0, CONTEXT * N_MELS), np.float32)
    return np.stack([frames[i:i + CONTEXT].ravel() for i in range(0, n, STRIDE)]).astype(np.float32)


def band_profile(s: np.ndarray) -> np.ndarray:
    return s.mean(axis=1)


def _threshold(scores: list[float]) -> float:
    return float(np.percentile(scores, THRESHOLD_PCT)) if len(scores) >= 10 else float(max(scores) * 1.1)


@dataclass
class MachineModel:
    """Healthy-sound model for one machine."""

    memory: np.ndarray | None = None
    mean: np.ndarray | None = None
    std: np.ndarray | None = None
    band_mean: np.ndarray | None = None
    band_std: np.ndarray | None = None
    t_pattern: float = float("inf")
    t_band: float = float("inf")
    threshold: float = 1.0
    enroll_scores: list[float] = field(default_factory=list)
    seed: int = 0
    _nn: NearestNeighbors | None = field(default=None, repr=False)

    # ---- detectors ----
    def _pattern(self, vecs: np.ndarray, nn: NearestNeighbors) -> float:
        d, _ = nn.kneighbors((vecs - self.mean) / self.std)
        d = np.sort(d[:, 0])[::-1]
        return float(d[:max(1, int(len(d) * TOP_FRACTION))].mean())

    @staticmethod
    def _band(profile: np.ndarray, mean: np.ndarray, std: np.ndarray) -> float:
        z = np.abs(profile - mean) / std
        return float(np.sort(z)[::-1][:TOP_BANDS].mean())

    def fit(self, clips: list[np.ndarray], calibrate: bool = True) -> "MachineModel":
        """Learn from healthy clips and calibrate both detectors on held-out healthy clips."""
        if len(clips) < 2:
            raise ValueError("Need at least 2 healthy recordings to enroll a machine.")
        rng = np.random.default_rng(self.seed)
        specs = [pooled_logmel(y) for y in clips]
        per_clip = []
        for s in specs:
            v = frame_vectors(None, s)
            if len(v) > MEMORY_PER_CLIP:
                v = v[rng.choice(len(v), MEMORY_PER_CLIP, replace=False)]
            per_clip.append(v)
        allv = np.concatenate(per_clip)
        self.mean, self.std = allv.mean(axis=0), allv.std(axis=0) + 1e-3
        self.memory = np.concatenate([(v - self.mean) / self.std for v in per_clip])
        self._nn = NearestNeighbors(n_neighbors=1).fit(self.memory)
        profiles = np.stack([band_profile(s) for s in specs])
        self.band_mean, self.band_std = profiles.mean(0), np.maximum(profiles.std(0), MIN_BAND_STD)
        if not calibrate:
            return self
        # Held-out scores: leave-one-out for a few clips, 5-fold for many.
        folds = np.arange(len(clips)) if len(clips) <= 20 else np.arange(len(clips)) % 5
        pat, band = [], []
        for f in np.unique(folds):
            keep, held = np.where(folds != f)[0], np.where(folds == f)[0]
            nn = NearestNeighbors(n_neighbors=1).fit(np.concatenate([(per_clip[j] - self.mean) / self.std for j in keep]))
            bm = profiles[keep].mean(0)
            bs = np.maximum(profiles[keep].std(0), MIN_BAND_STD)
            for i in held:
                pat.append(self._pattern(frame_vectors(None, specs[i]), nn))
                band.append(self._band(profiles[i], bm, bs))
        self.t_pattern, self.t_band = _threshold(pat), max(_threshold(band), MIN_BAND_Z)
        self.enroll_scores = [max(p / self.t_pattern, b / self.t_band) for p, b in zip(pat, band)]
        return self

    def detail(self, y: np.ndarray) -> dict:
        """Both detector scores (raw and relative to their thresholds) for one clip."""
        if self._nn is None:
            self._nn = NearestNeighbors(n_neighbors=1).fit(self.memory)
        s = pooled_logmel(y)
        p = self._pattern(frame_vectors(None, s), self._nn)
        b = self._band(band_profile(s), self.band_mean, self.band_std)
        return {"pattern": p, "band": b, "pattern_ratio": p / self.t_pattern, "band_ratio": b / self.t_band}

    def score(self, y: np.ndarray) -> float:
        """Anomaly score relative to the alert line (>1.0 means above threshold)."""
        d = self.detail(y)
        if not np.isfinite(self.t_pattern):  # uncalibrated (benchmark mode): rank by summed z-like scores
            return d["pattern"] + d["band"]
        return max(d["pattern_ratio"], d["band_ratio"])

    def status(self, score: float) -> str:
        """Traffic-light status relative to the alert line."""
        if score <= self.threshold:
            return "healthy"
        return "watch" if score <= self.threshold * 1.25 else "alert"

    def save(self, path: Path) -> None:
        np.savez_compressed(path, memory=self.memory, mean=self.mean, std=self.std, band_mean=self.band_mean,
                            band_std=self.band_std, t_pattern=self.t_pattern, t_band=self.t_band,
                            enroll_scores=np.array(self.enroll_scores))

    @classmethod
    def load(cls, path: Path) -> "MachineModel":
        z = np.load(path)
        return cls(memory=z["memory"], mean=z["mean"], std=z["std"], band_mean=z["band_mean"],
                   band_std=z["band_std"], t_pattern=float(z["t_pattern"]), t_band=float(z["t_band"]),
                   enroll_scores=z["enroll_scores"].tolist())
