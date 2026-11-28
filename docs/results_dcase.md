# DCASE 2025 Task 2 development set results

Model: MachineMitra two-detector scorer (k-NN on stacked log-mel frames + per-band deviation), CPU only, no neural-network training.
Training: up to 400 normal clips per machine type (all target-domain clips + random source clips). No anomalous clips used for training.

| Machine | AUC (source) | AUC (target) | pAUC (FPR≤0.1) | Train clips | ms / clip |
|---|---|---|---|---|---|
| bearing | 58.7 | 54.7 | 55.7 | 400 | 101 |
| fan | 57.5 | 56.6 | 53.9 | 400 | 102 |
| gearbox | 55.8 | 58.5 | 51.1 | 400 | 101 |
| slider | 63.9 | 58.8 | 51.0 | 400 | 104 |
| valve | 78.8 | 65.0 | 56.6 | 400 | 109 |

**Harmonic mean over all AUC and pAUC values: 57.8%**

## Comparison with the official DCASE 2025 baselines

Same machine types, same metrics. Baseline numbers from Table 1 of the DCASE 2025 Task 2 paper (arXiv:2506.10097).

| System | bearing src / tgt / pAUC | fan src / tgt / pAUC | gearbox src / tgt / pAUC | slider src / tgt / pAUC | valve src / tgt / pAUC | Harmonic mean |
|---|---|---|---|---|---|---|
| Baseline AE (MSE) | 66.5 / 53.1 / 61.1 | 71.0 / 38.8 / 49.5 | 64.8 / 50.5 / 52.5 | 70.1 / 48.8 / 52.3 | 63.5 / 67.2 / 57.4 | 56.3 |
| Baseline AE (MAHALA) | 63.6 / 59.0 / 61.9 | 78.0 / 38.6 / 50.8 | 73.3 / 51.6 / 55.1 | 73.8 / 50.3 / 53.6 | 56.2 / 61.0 / 52.5 | 56.9 |
| **MachineMitra** | 58.7 / 54.7 / 55.7 | 57.5 / 56.6 / 53.9 | 55.8 / 58.5 / 51.1 | 63.9 / 58.8 / 51.0 | 78.8 / 65.0 / 56.6 | **57.8** |

AUC and pAUC are computed as in the DCASE challenge (pAUC: sklearn `roc_auc_score(max_fpr=0.1)`, as in the official baseline code).
Data: DCASE 2025 Task 2 development set (official release on Zenodo; read here from the Hugging Face mirror HTill/dcase2025_task2_dev). The audio is not redistributed in this repository.
