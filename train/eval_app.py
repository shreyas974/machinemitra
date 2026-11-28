"""The app's own setting on DCASE 2025: a machine learned from 5 healthy clips, then checked.

For each machine type, 10 random draws of 5 healthy source-domain training clips are the enrollment; the
source-domain test clips (50 healthy, 50 anomalous) are the checks. Compared: the statistical detectors
(mm/scorer.py, the same as the app's model.ts), the trained neural encoder, and both together (the larger
ratio to its alert line). Reported: AUC, and at the app's own alert line (ratio > 1): how many healthy checks
raise an alarm and how many anomalous checks are caught. Also calibrates the neural alert line's floor.

Run: python -m train.eval_app   -> docs/results_neural.md
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import torch
from sklearn.metrics import roc_auc_score

from mm.audio import load
from mm.scorer import MachineModel
from train.encoder import Encoder

TYPES = {0: "bearing", 1: "fan", 2: "gearbox", 3: "slider", 6: "valve"}
DATA = Path("data/dcase_parquet")
ENC = Path("data/encoder")
K, DRAWS, MARGIN = 5, 10, 1.25


def rows(pattern, t):
    out = []
    for f in sorted(DATA.glob(pattern)):
        out += pq.read_table(f, columns=["label", "domain", "audio", "file_id"], filters=[("machine_type", "=", t)]).to_pylist()
    return out


def main():
    model = Encoder()
    model.load_state_dict(torch.load(ENC / "encoder.pt", map_location="cpu"))
    model.eval()
    mels = np.load(ENC / "mels.npy", mmap_mode="r")
    meta = json.load(open(ENC / "meta.json"))
    pos = {m["file_id"]: i for i, m in enumerate(meta)}

    @torch.no_grad()
    def emb(ids):
        return model(torch.from_numpy(np.stack([mels[pos[i]] for i in ids]).astype(np.float32))).numpy()

    rng = np.random.default_rng(0)
    res = {}
    for t, name in TYPES.items():
        train = [r for r in rows("train-*.parquet", t) if r["label"] == 0 and r["domain"] == 0]
        test = [r for r in rows("test-*.parquet", t) if r["domain"] == 0]
        lab = np.array([r["label"] for r in test])
        e_test = emb([r["file_id"] for r in test])
        y_test = [load(r["audio"]["bytes"]) for r in test]
        acc = {k: {"auc": [], "fa": [], "det": []} for k in ("statistical", "neural", "both")}
        for _ in range(DRAWS):
            enr = [train[i] for i in rng.choice(len(train), K, replace=False)]
            # statistical detectors
            mm = MachineModel(seed=0).fit([load(r["audio"]["bytes"]) for r in enr])
            stat = np.array([mm.score(y) for y in y_test])
            # neural: held-out distances set the line, with the floor applied later
            e_enr = emb([r["file_id"] for r in enr])
            held = [1 - max(float(e_enr[i] @ e_enr[j]) for j in range(K) if j != i) for i in range(K)]
            d = 1 - (e_test @ e_enr.T).max(1)
            # calibration checks: 50 other healthy training clips, never the test set
            enr_ids = {r["file_id"] for r in enr}
            others = [r["file_id"] for r in train if r["file_id"] not in enr_ids]
            cal = [others[i] for i in rng.choice(len(others), 50, replace=False)]
            d_cal = 1 - (emb(cal) @ e_enr.T).max(1)
            acc["_raw"] = acc.get("_raw", []) + [(d, max(held), stat, d_cal)]
        res[name] = (lab, acc)

    # floor: the smallest line that keeps alarms on new healthy training clips near 5% (calibration only)
    best_floor, best_fa = 0.0, 1.0
    for floor in np.arange(0.0, 0.3, 0.0025):
        fas = []
        for name, (lab, acc) in res.items():
            for d, h, _, d_cal in acc["_raw"]:
                fas.append(float(np.mean(d_cal / max(floor, h * MARGIN) > 1)))
        fa = float(np.mean(fas))
        if fa <= 0.05:
            best_floor, best_fa = float(floor), fa
            break
    table = []
    for name, (lab, acc) in res.items():
        out = {}
        for d, h, stat, _ in acc["_raw"]:
            neu = d / max(best_floor, h * MARGIN)
            both = np.maximum(neu, stat)
            for k, s in (("statistical", stat), ("neural", neu), ("both", both)):
                out.setdefault(k, {"auc": [], "fa": [], "det": []})
                out[k]["auc"].append(roc_auc_score(lab, s))
                out[k]["fa"].append(float(np.mean(s[lab == 0] > 1)))
                out[k]["det"].append(float(np.mean(s[lab == 1] > 1)))
        table.append((name, {k: {m: float(np.mean(v)) for m, v in out[k].items()} for k in out}))
    mean = {k: {m: float(np.mean([r[k][m] for _, r in table])) for m in ("auc", "fa", "det")} for k in ("statistical", "neural", "both")}
    lines = ["# The app's setting: a machine learned from 5 healthy clips", "",
             f"DCASE 2025 Task 2 development set, source domain. For each machine type, {DRAWS} random draws of {K} healthy training clips are the enrollment; the 100 source-domain test clips (50 healthy, 50 anomalous) are the checks. AUC ranks all checks; the last two columns use the app's own alert line (ratio over 1).", "",
             f"Neural alert line: the largest held-out distance among the {K} clips x {MARGIN}, never under {best_floor:.4f} (calibrated on other healthy training clips, never the test set, so about 5% of them raise an alarm: {best_fa * 100:.1f}%).", "",
             "| Machine | Detector | AUC | Healthy checks alarmed | Anomalies caught |", "|---|---|---|---|---|"]
    for name, r in table + [("**mean**", mean)]:
        for k in ("statistical", "neural", "both"):
            lines.append(f"| {name} | {k} | {r[k]['auc'] * 100:.1f}% | {r[k]['fa'] * 100:.0f}% | {r[k]['det'] * 100:.0f}% |")
    Path("docs/results_neural.md").write_text("\n".join(lines) + "\n")
    json.dump({"floor": best_floor, "margin": MARGIN, "mean": mean, "table": table}, open(ENC / "eval_app.json", "w"), indent=1)
    print("\n".join(lines[-18:]))
    print("floor", best_floor, "fa", best_fa)


if __name__ == "__main__":
    main()
