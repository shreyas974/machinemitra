"""Train the MachineMitra sound encoder on the DCASE 2025 Task 2 development set and evaluate it.

Training sees healthy clips only (as the challenge requires). Evaluation scores each test clip by its cosine
distance to the nearest healthy training embedding of its machine type, and reports AUC (source and target
domain) and pAUC exactly as eval/dcase_eval.py does, plus the app's setting: a machine learned from 5 clips.

Run: python -m train.train_encoder [--epochs 40]   -> data/encoder/encoder.pt, docs/results_encoder.md
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from scipy.stats import hmean
from sklearn.metrics import roc_auc_score

from train.encoder import AUGS, ArcFace, Encoder

TYPES = {0: "bearing", 1: "fan", 2: "gearbox", 3: "slider", 6: "valve"}
OUT = Path("data/encoder")
CROP = 128


def load():
    mels = np.load(OUT / "mels.npy")
    meta = json.load(open(OUT / "meta.json"))
    return mels, meta


def class_ids(meta):
    keys = sorted({(m["machine_type"], m["d1p"], m["d1v"], m["d2p"], m["d2v"], m["d3p"], m["d3v"]) for m in meta if m["split"] == "train"})
    idx = {k: i for i, k in enumerate(keys)}
    return np.array([idx.get((m["machine_type"], m["d1p"], m["d1v"], m["d2p"], m["d2v"], m["d3p"], m["d3v"]), -1) for m in meta]), len(keys)


@torch.no_grad()
def embed(model, mels, idx, dev, bs=64):
    model.eval()
    out = []
    for i in range(0, len(idx), bs):
        x = torch.from_numpy(mels[idx[i:i + bs]].astype(np.float32)).to(dev)
        out.append(model(x).cpu())
    return torch.cat(out).numpy()


def nn_dist(q, mem):
    return 1 - (q @ mem.T).max(1)


def evaluate(model, mels, meta, dev, seed=0):
    rng = np.random.default_rng(seed)
    meta_np = {k: np.array([m[k] for m in meta]) for k in ("split", "machine_type", "label", "domain")}
    rows, fs = {}, {}
    for t, name in TYPES.items():
        tr = np.where((meta_np["split"] == "train") & (meta_np["machine_type"] == t))[0]
        te = np.where((meta_np["split"] == "test") & (meta_np["machine_type"] == t))[0]
        etr, ete = embed(model, mels, tr, dev), embed(model, mels, te, dev)
        dom_tr = meta_np["domain"][tr]
        src, tgt = etr[dom_tr == 0], etr[dom_tr == 1]
        score = np.minimum(nn_dist(ete, src), nn_dist(ete, tgt))
        lab, dom = meta_np["label"][te], meta_np["domain"][te]
        rows[name] = {"auc_source": roc_auc_score(lab[dom == 0], score[dom == 0]), "auc_target": roc_auc_score(lab[dom == 1], score[dom == 1]),
                      "pauc": roc_auc_score(lab, score, max_fpr=0.1)}
        # the app's setting: 5 healthy clips of one machine, checked against new clips from the same domain
        aucs = []
        for _ in range(5):
            mem = src[rng.choice(len(src), 5, replace=False)]
            m = dom == 0
            aucs.append(roc_auc_score(lab[m], nn_dist(ete[m], mem)))
        fs[name] = float(np.mean(aucs))
    allv = [v for r in rows.values() for v in r.values()]
    return rows, float(hmean(allv)), fs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=40)
    ap.add_argument("--bs", type=int, default=64)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    torch.manual_seed(a.seed); np.random.seed(a.seed)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    mels, meta = load()
    cls, n_base = class_ids(meta)
    train_idx = np.array([i for i, m in enumerate(meta) if m["split"] == "train"])
    n_var = 1 + len(AUGS)
    model, head = Encoder().to(dev), ArcFace(n_base * n_var).to(dev)
    params = list(model.parameters()) + list(head.parameters())
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=1e-4)
    steps_per_epoch = len(train_idx) // a.bs
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=a.epochs * steps_per_epoch, pct_start=0.1)
    g = torch.Generator().manual_seed(a.seed)
    print(f"device {dev}, {len(train_idx)} healthy clips, {n_base} conditions x {n_var} variants, {sum(p.numel() for p in model.parameters()):,} parameters", flush=True)
    log = []
    t0 = time.time()
    for ep in range(1, a.epochs + 1):
        model.train(); head.train()
        perm = np.random.permutation(train_idx)
        tot = 0.0
        for s in range(steps_per_epoch):
            b = perm[s * a.bs:(s + 1) * a.bs]
            st = np.random.randint(0, mels.shape[1] - CROP, len(b))
            x = torch.from_numpy(np.stack([mels[i, o:o + CROP] for i, o in zip(b, st)]).astype(np.float32)).to(dev)
            y = torch.from_numpy(cls[b]).to(dev) * n_var
            var = torch.randint(0, n_var * 2, (len(b),), generator=g).clamp(max=n_var - 1).to(dev)  # about half original
            for v in range(1, n_var):
                m = var == v
                if m.any():
                    x[m] = AUGS[v - 1](x[m], g)
            y = y + var
            loss = F.cross_entropy(head(model(x), y), y)
            opt.zero_grad(set_to_none=True); loss.backward(); opt.step(); sched.step()
            tot += loss.item()
        msg = f"epoch {ep:3d}  loss {tot / steps_per_epoch:.3f}  {time.time() - t0:.0f}s"
        if ep % 5 == 0 or ep == a.epochs:
            rows, hm, fs = evaluate(model, mels, meta, dev)
            msg += f"  DCASE hmean {hm * 100:.1f}%  5-clip AUC " + " ".join(f"{k} {v * 100:.0f}" for k, v in fs.items())
            log.append({"epoch": ep, "hmean": hm, "rows": rows, "fewshot": fs})
        print(msg, flush=True)
    # the reported model is the last epoch, fixed in advance: no epoch is picked by its test score
    torch.save(model.state_dict(), OUT / "encoder.pt")
    final = log[-1]
    json.dump({"final": final, "log": log, "args": vars(a)}, open(OUT / "train_log.json", "w"), indent=1)
    print("final", final["epoch"], f"{final['hmean'] * 100:.1f}%", flush=True)


if __name__ == "__main__":
    main()
