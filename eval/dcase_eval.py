"""Evaluate the healthy-only scorer on the DCASE 2025 Task 2 development set.

Trains one model per machine type on normal training clips only and reports
AUC (source / target domain) and pAUC (FPR <= 0.1), as in the DCASE challenge.

Usage: python -m eval.dcase_eval [--max-train 400] [--types fan bearing ...]
"""
from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
from scipy.stats import hmean
from sklearn.metrics import roc_auc_score, roc_curve

from mm.audio import load
from mm.scorer import MachineModel

DATA = Path("data/dcase_parquet")
TYPES = {0: "bearing", 1: "fan", 2: "gearbox", 3: "slider", 6: "valve"}
COLS = ["machine_type", "label", "domain", "section", "audio"]


def read_rows(pattern: str, machine_type: int) -> list[dict]:
    rows = []
    for f in sorted(DATA.glob(pattern)):
        t = pq.read_table(f, columns=COLS, filters=[("machine_type", "=", machine_type)])
        rows += t.to_pylist()
    return rows


def pauc(y_true: np.ndarray, scores: np.ndarray, max_fpr: float = 0.1) -> float:
    """Partial AUC for FPR <= max_fpr, as computed by the DCASE baseline (sklearn, McClish-standardised)."""
    return float(roc_auc_score(y_true, scores, max_fpr=max_fpr))


def evaluate(mtype: int, max_train: int, seed: int = 0) -> dict:
    train = [r for r in read_rows("train-*.parquet", mtype) if r["label"] == 0]
    rng = np.random.default_rng(seed)
    target = [r for r in train if r["domain"] == 1]
    source = [r for r in train if r["domain"] == 0]
    if len(source) > max_train - len(target):
        source = [source[i] for i in rng.choice(len(source), max_train - len(target), replace=False)]
    t0 = time.time()
    model = MachineModel(seed=seed).fit([load(r["audio"]["bytes"]) for r in source + target])
    fit_s = time.time() - t0

    test = read_rows("test-*.parquet", mtype)
    t0 = time.time()
    scores = np.array([model.score(load(r["audio"]["bytes"])) for r in test])
    ms_per_clip = (time.time() - t0) / len(test) * 1000
    labels = np.array([r["label"] for r in test])
    domains = np.array([r["domain"] for r in test])

    out = {"type": TYPES[mtype], "n_train": len(source) + len(target), "n_test": len(test),
           "fit_s": fit_s, "ms_per_clip": ms_per_clip}
    for dname, d in (("source", 0), ("target", 1)):
        # DCASE: AUC per domain uses that domain's anomalies vs all normals of that domain.
        m = domains == d
        out[f"auc_{dname}"] = roc_auc_score(labels[m], scores[m])
    out["pauc"] = pauc(labels, scores)
    return out


def few_shot(mtype: int, k: int, repeats: int = 5) -> tuple[float, float | None]:
    """App-like setting: enroll from k healthy source-domain clips, test on source-domain clips.

    Returns (AUC with mixed operating conditions, AUC when enrollment and test share one operating
    condition). The second mirrors one machine at its usual setting; None if the type has no
    condition labels."""
    cols = COLS + ["d1v"]
    def rows(pattern):
        out = []
        for f in sorted(DATA.glob(pattern)):
            out += pq.read_table(f, columns=cols, filters=[("machine_type", "=", mtype)]).to_pylist()
        return out
    train = [r for r in rows("train-*.parquet") if r["label"] == 0 and r["domain"] == 0]
    test = [r for r in rows("test-*.parquet") if r["domain"] == 0]
    for r in train + test:
        r["y"] = load(r["audio"]["bytes"])

    def run(tr, te):
        labels = np.array([r["label"] for r in te])
        aucs = []
        for seed in range(repeats):
            idx = np.random.default_rng(seed).choice(len(tr), k, replace=False)
            model = MachineModel(seed=seed).fit([tr[i]["y"] for i in idx])
            aucs.append(roc_auc_score(labels, [model.score(r["y"]) for r in te]))
        return float(np.mean(aucs))

    mixed = run(train, test)
    conds = sorted({r["d1v"] for r in test})
    if len(conds) < 2:
        return mixed, None
    matched = [run([r for r in train if r["d1v"] == c], [r for r in test if r["d1v"] == c]) for c in conds]
    return mixed, float(np.mean(matched))


# Official DCASE 2025 Task 2 baselines on the development set (AUC source, AUC target, pAUC; %),
# Table 1 of Nishida et al., arXiv:2506.10097. Mean of five trials, trained on all 1,000 normal clips.
BASELINES = {
    "MSE": {"bearing": (66.53, 53.15, 61.12), "fan": (70.96, 38.75, 49.46), "gearbox": (64.80, 50.49, 52.49),
            "slider": (70.10, 48.77, 52.32), "valve": (63.53, 67.18, 57.35)},
    "MAHALA": {"bearing": (63.63, 59.03, 61.86), "fan": (77.99, 38.56, 50.82), "gearbox": (73.26, 51.61, 55.07),
               "slider": (73.79, 50.27, 53.61), "valve": (56.22, 61.00, 52.53)},
}


def baseline_comparison(results: list[dict], hm: float) -> list[str]:
    """Markdown comparing our numbers with the official autoencoder baselines on the same machine types."""
    types = [r["type"] for r in results]
    out = ["## Comparison with the official DCASE 2025 baselines", "",
           "Same machine types, same metrics. Baseline numbers from Table 1 of the DCASE 2025 Task 2 paper (arXiv:2506.10097).", "",
           "| System | " + " | ".join(f"{t} src / tgt / pAUC" for t in types) + " | Harmonic mean |",
           "|---|" + "---|" * (len(types) + 1)]
    for name, table in BASELINES.items():
        vals = [v for t in types for v in table[t]]
        out.append(f"| Baseline AE ({name}) | " + " | ".join(" / ".join(f"{v:.1f}" for v in table[t]) for t in types)
                   + f" | {hmean(vals):.1f} |")
    out.append("| **MachineMitra** | " + " | ".join(
        f"{r['auc_source']*100:.1f} / {r['auc_target']*100:.1f} / {r['pauc']*100:.1f}" for r in results) + f" | **{hm*100:.1f}** |")
    return out


def learning_curve(ks=(5, 25, 100, 400)) -> None:
    """Source-domain AUC vs number of healthy enrollment clips, averaged over machine types."""
    lines = ["# Learning curve: accuracy vs amount of healthy sound", "",
             "Source-domain test AUC (%) when the model is enrolled from K healthy clips (10 s each), mean of 3 random draws.", "",
             "| Machine | " + " | ".join(f"K={k}" for k in ks) + " |", "|---|" + "---|" * len(ks)]
    table = []
    for mt, name in TYPES.items():
        train = [r for r in read_rows("train-*.parquet", mt) if r["label"] == 0 and r["domain"] == 0]
        test = [r for r in read_rows("test-*.parquet", mt) if r["domain"] == 0]
        ys = [load(r["audio"]["bytes"]) for r in test]
        labels = np.array([r["label"] for r in test])
        row = []
        for k in ks:
            aucs = []
            for seed in range(3 if k < 400 else 1):
                idx = np.random.default_rng(seed).choice(len(train), k, replace=False)
                model = MachineModel(seed=seed).fit([load(train[i]["audio"]["bytes"]) for i in idx])
                aucs.append(roc_auc_score(labels, [model.score(y) for y in ys]))
            row.append(float(np.mean(aucs)))
        table.append(row)
        print(name, [round(a, 3) for a in row], flush=True)
        lines.append(f"| {name} | " + " | ".join(f"{a * 100:.1f}" for a in row) + " |")
    mean = np.mean(table, axis=0)
    lines.append("| **mean** | " + " | ".join(f"**{a * 100:.1f}**" for a in mean) + " |")
    Path("docs").mkdir(exist_ok=True)
    Path("docs/results_curve.md").write_text("\n".join(lines) + "\n")
    print("mean", [round(a, 3) for a in mean])


def main() -> None:
    import sys
    if "--curve" in sys.argv:
        learning_curve()
        return
    ap = argparse.ArgumentParser()
    ap.add_argument("--max-train", type=int, default=400)
    ap.add_argument("--types", nargs="*", default=list(TYPES.values()))
    ap.add_argument("--few-shot", type=int, default=0, help="also report source AUC when enrolling from only K clips")
    args = ap.parse_args()
    wanted = [k for k, v in TYPES.items() if v in args.types]
    if args.few_shot:
        lines = [f"# Few-shot enrollment (K = {args.few_shot} healthy clips)", "",
                 "Same scorer, enrolled from only K random healthy source-domain clips. Mean of 5 random draws.",
                 "- **Mixed conditions:** test on all source-domain test clips, which span several operating settings (speeds/loads) the K clips may not cover.",
                 "- **Same condition:** enroll and test within one labelled operating setting, then average over settings. This mirrors the app, where one machine is enrolled at its usual setting.", "",
                 "| Machine | AUC, mixed conditions | AUC, same condition |", "|---|---|---|"]
        for mt in wanted:
            a, b = few_shot(mt, args.few_shot)
            print(f"{TYPES[mt]:8s} few-shot K={args.few_shot} mixed {a:.3f} same-condition {b if b is None else round(b, 3)}", flush=True)
            lines.append(f"| {TYPES[mt]} | {a * 100:.1f} | {'—' if b is None else f'{b * 100:.1f}'} |")
        Path("docs").mkdir(exist_ok=True)
        Path("docs/results_fewshot.md").write_text("\n".join(lines) + "\n")
        return
    results = []
    for mt in wanted:
        r = evaluate(mt, args.max_train)
        results.append(r)
        print(f"{r['type']:8s} AUC src {r['auc_source']:.3f}  AUC tgt {r['auc_target']:.3f}  "
              f"pAUC {r['pauc']:.3f}  ({r['n_train']} train clips, {r['ms_per_clip']:.0f} ms/clip)", flush=True)

    allm = [v for r in results for v in (r["auc_source"], r["auc_target"], r["pauc"])]
    hm = hmean(allm)
    lines = ["# DCASE 2025 Task 2 development set results", "",
             "Model: MachineMitra two-detector scorer (k-NN on stacked log-mel frames + per-band deviation), CPU only, no neural-network training.",
             f"Training: up to {args.max_train} normal clips per machine type (all target-domain clips + random source clips). No anomalous clips used for training.",
             "", "| Machine | AUC (source) | AUC (target) | pAUC (FPR≤0.1) | Train clips | ms / clip |",
             "|---|---|---|---|---|---|"]
    for r in results:
        lines.append(f"| {r['type']} | {r['auc_source']*100:.1f} | {r['auc_target']*100:.1f} | {r['pauc']*100:.1f} | {r['n_train']} | {r['ms_per_clip']:.0f} |")
    lines += ["", f"**Harmonic mean over all AUC and pAUC values: {hm*100:.1f}%**", ""]
    lines += baseline_comparison(results, hm)
    lines += ["", "AUC and pAUC are computed as in the DCASE challenge (pAUC: sklearn `roc_auc_score(max_fpr=0.1)`, as in the official baseline code).",
              "Data: DCASE 2025 Task 2 development set (official release on Zenodo; read here from the Hugging Face mirror HTill/dcase2025_task2_dev). The audio is not redistributed in this repository."]
    Path("docs").mkdir(exist_ok=True)
    Path("docs/results_dcase.md").write_text("\n".join(lines) + "\n")
    print(f"harmonic mean {hm*100:.1f}%  -> docs/results_dcase.md")


if __name__ == "__main__":
    main()
