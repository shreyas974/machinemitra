# DCASE 2025 Task 2 development set results

Model: MachineMitra two-detector scorer (k-NN on stacked log-mel frames + per-band deviation), CPU only, no neural-network training.
Training: up to 400 normal clips per machine type (all target-domain clips + random source clips). No anomalous clips used for training.

| Machine | AUC (source) | AUC (target) | pAUC (FPR≤0.1) | Train clips | ms / clip |
|---|---|---|---|---|---|
| bearing | 59.2 | 56.2 | 56.4 | 400 | 109 |
| fan | 56.8 | 67.0 | 55.3 | 400 | 108 |
| gearbox | 53.3 | 57.8 | 50.6 | 400 | 108 |
| slider | 63.3 | 57.6 | 50.8 | 400 | 107 |
| valve | 74.8 | 59.6 | 55.8 | 400 | 105 |

**Harmonic mean over all AUC and pAUC values: 57.7%**

## Comparison with the official DCASE 2025 baselines

Same machine types, same metrics. Baseline numbers from Table 1 of the DCASE 2025 Task 2 paper (arXiv:2506.10097).

| System | bearing src / tgt / pAUC | fan src / tgt / pAUC | gearbox src / tgt / pAUC | slider src / tgt / pAUC | valve src / tgt / pAUC | Harmonic mean |
|---|---|---|---|---|---|---|
| Baseline AE (MSE) | 66.5 / 53.1 / 61.1 | 71.0 / 38.8 / 49.5 | 64.8 / 50.5 / 52.5 | 70.1 / 48.8 / 52.3 | 63.5 / 67.2 / 57.4 | 56.3 |
| Baseline AE (MAHALA) | 63.6 / 59.0 / 61.9 | 78.0 / 38.6 / 50.8 | 73.3 / 51.6 / 55.1 | 73.8 / 50.3 / 53.6 | 56.2 / 61.0 / 52.5 | 56.9 |
| **MachineMitra** | 59.2 / 56.2 / 56.4 | 56.8 / 67.0 / 55.3 | 53.3 / 57.8 / 50.6 | 63.3 / 57.6 / 50.8 | 74.8 / 59.6 / 55.8 | **57.7** |

AUC and pAUC are computed as in the DCASE challenge (pAUC: sklearn `roc_auc_score(max_fpr=0.1)`, as in the official baseline code).
Data: DCASE 2025 Task 2 development set (official release on Zenodo; read here from the Hugging Face mirror HTill/dcase2025_task2_dev). The audio is not redistributed in this repository.
