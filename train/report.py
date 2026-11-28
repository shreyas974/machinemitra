"""Write docs/results_encoder.md from the training log, and the website's 3D embedding-space data.

The 3D view puts each recording at its true cosine distance from the machine's healthy memory (the anomaly
score the app uses), in the direction of its first three principal components, so the picture is the score.
Run: python -m train.report
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import torch
from scipy.stats import hmean

from train.encoder import Encoder

ENC = Path("data/encoder")
TYPES = {0: "bearing", 1: "fan", 2: "gearbox", 3: "slider", 6: "valve"}
BASE = {"MSE AE": 56.3, "MAHALA AE": 56.9}


def main():
    log = json.load(open(ENC / "train_log.json"))
    f = log["final"]
    rows = f["rows"]
    old = Path("docs/results_dcase.md").read_text()
    lines = ["# The MachineMitra sound encoder on DCASE 2025 Task 2", "",
             f"A {sum(p.numel() for p in Encoder().parameters()):,}-parameter CNN trained for {log['args']['epochs']} epochs on the 5,000 healthy clips of the development set (bearing, fan, gearbox, slider, valve), to classify each machine type's 21 operating conditions and four synthetic fault-like versions of every clip (train/encoder.py, train/train_encoder.py). The reported model is the last epoch, fixed before training; no epoch was picked by its test score.", "",
             "Scoring: cosine distance of a test clip's embedding to the nearest healthy training embedding of its machine type (source or target memory). Metrics as the challenge: AUC per domain and pAUC (FPR ≤ 0.1).", "",
             "| Machine | AUC source | AUC target | pAUC |", "|---|---|---|---|"]
    for name, r in rows.items():
        lines.append(f"| {name} | {r['auc_source'] * 100:.1f} | {r['auc_target'] * 100:.1f} | {r['pauc'] * 100:.1f} |")
    lines += ["", f"**Harmonic mean over all AUC and pAUC values: {f['hmean'] * 100:.1f}%**", "",
              "| System | Harmonic mean |", "|---|---|",
              f"| MachineMitra sound encoder (this) | **{f['hmean'] * 100:.1f}%** |",
              "| MachineMitra statistical detectors (docs/results_dcase.md) | 57.8% |",
              "| DCASE 2025 baseline, MSE autoencoder | 56.3% |", "| DCASE 2025 baseline, Mahalanobis autoencoder | 56.9% |", "",
              "Checkpoints during training (for transparency; the reported number is the last row): " + ", ".join(f"epoch {e['epoch']} {e['hmean'] * 100:.1f}%" for e in log["log"]) + "."]
    Path("docs/results_encoder.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines[8:16]))

    # ---- 3D embedding space for the website
    model = Encoder(); model.load_state_dict(torch.load(ENC / "encoder.pt", map_location="cpu")); model.eval()
    mels = np.load(ENC / "mels.npy", mmap_mode="r"); meta = json.load(open(ENC / "meta.json"))
    rng = np.random.default_rng(1)
    out = {}
    for t, name in TYPES.items():
        if name not in ("valve", "gearbox", "fan"):
            continue
        tr = [i for i, m in enumerate(meta) if m["split"] == "train" and m["machine_type"] == t and m["domain"] == 0]
        te = [i for i, m in enumerate(meta) if m["split"] == "test" and m["machine_type"] == t and m["domain"] == 0]
        mem = sorted(rng.choice(tr, 120, replace=False).tolist())
        with torch.no_grad():
            E = lambda idx: model(torch.from_numpy(np.stack([mels[i] for i in idx]).astype(np.float32))).numpy()
            em, et = E(mem), E(te)
        lab = np.array([meta[i]["label"] for i in te])
        d_test = 1 - (et @ em.T).max(1)
        d_mem = np.array([1 - np.sort(em[i] @ em.T)[-2] for i in range(len(mem))])
        X = np.vstack([em, et]); X = X - X.mean(0)
        _, _, vt = np.linalg.svd(X, full_matrices=False)
        dirs = X @ vt[:3].T
        dirs /= np.linalg.norm(dirs, axis=1, keepdims=True) + 1e-9
        scale = float(np.percentile(np.concatenate([d_mem, d_test]), 98))
        r = np.concatenate([d_mem, d_test]) / scale
        pts = dirs * r[:, None]
        kind = [0] * len(mem) + [1 if l == 0 else 2 for l in lab]
        from sklearn.metrics import roc_auc_score
        out[name] = {"points": [[round(float(x), 3) for x in p] + [k] for p, k in zip(pts, kind)], "auc": round(float(roc_auc_score(lab, d_test)) * 100, 1)}
    Path("web/public/sound/embedding-space.json").write_text(json.dumps(out))
    print("embedding-space.json", {k: (len(v["points"]), v["auc"]) for k, v in out.items()})


if __name__ == "__main__":
    main()
