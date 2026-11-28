import numpy as np
import pytest

from mm import explain
from mm.audio import SR, check_clip
from mm.scorer import MachineModel


def hum(freq=120.0, seconds=6.0, noise=0.02, seed=0, extra=None):
    """Synthetic machine hum: fundamental + harmonics + noise, optional extra tone."""
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * SR)) / SR
    y = sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, 6)) * 0.1
    if extra:
        y = y + 0.08 * np.sin(2 * np.pi * extra * t)
    return (y + noise * rng.standard_normal(t.size)).astype(np.float32)


def test_check_clip_rejects_short_and_silent():
    assert check_clip(np.zeros(SR)) is not None
    assert check_clip(np.zeros(5 * SR, np.float32)) is not None
    assert check_clip(hum()) is None


def test_scorer_flags_changed_sound():
    model = MachineModel().fit([hum(seed=s) for s in range(5)])
    healthy = model.score(hum(seed=99))
    faulty = model.score(hum(seed=98, extra=3150.0))
    assert faulty > healthy
    assert model.status(healthy) == "healthy"
    assert model.status(faulty) != "healthy"


def test_band_alert_line_has_a_floor():
    model = MachineModel().fit([hum(seed=s) for s in range(4)])
    assert model.t_band >= 4.0


def test_threshold_and_save_load(tmp_path):
    model = MachineModel().fit([hum(seed=s) for s in range(4)])
    assert np.isfinite(model.t_pattern) and model.t_pattern > 0
    p = tmp_path / "m.npz"
    model.save(p)
    m2 = MachineModel.load(p)
    y = hum(seed=7)
    assert m2.score(y) == pytest.approx(model.score(y), rel=1e-5)


def test_explain_finds_added_tone():
    base = explain.baseline([hum(seed=s) for s in range(4)])
    r = explain.explain(hum(seed=9, extra=3150.0), base)
    top = r["changes"][0]
    lo = top["band"].split("–")[0]
    hz = float(lo.split()[0]) * (1000 if "kHz" in lo else 1)
    assert 2000 <= hz <= 3200 and top["direction"] == "louder"
