# The MachineMitra sound encoder on DCASE 2025 Task 2

A 684,576-parameter CNN trained for 40 epochs on the 5,000 healthy clips of the development set (bearing, fan, gearbox, slider, valve), to classify each machine type's 21 operating conditions and four synthetic fault-like versions of every clip (train/encoder.py, train/train_encoder.py). The reported model is the last epoch, fixed before training; no epoch was picked by its test score.

Scoring: cosine distance of a test clip's embedding to the nearest healthy training embedding of its machine type (source or target memory). Metrics as the challenge: AUC per domain and pAUC (FPR ≤ 0.1).

| Machine | AUC source | AUC target | pAUC |
|---|---|---|---|
| bearing | 65.6 | 64.9 | 60.6 |
| fan | 61.5 | 57.2 | 52.6 |
| gearbox | 64.2 | 61.1 | 57.1 |
| slider | 68.6 | 57.0 | 52.0 |
| valve | 95.6 | 69.4 | 71.2 |

**Harmonic mean over all AUC and pAUC values: 62.6%**

| System | Harmonic mean |
|---|---|
| MachineMitra sound encoder (this) | **62.6%** |
| MachineMitra statistical detectors (docs/results_dcase.md) | 57.8% |
| DCASE 2025 baseline, MSE autoencoder | 56.3% |
| DCASE 2025 baseline, Mahalanobis autoencoder | 56.9% |

Checkpoints during training (for transparency; the reported number is the last row): epoch 5 62.5%, epoch 10 60.0%, epoch 15 62.5%, epoch 20 61.6%, epoch 25 60.9%, epoch 30 62.1%, epoch 35 62.3%, epoch 40 62.6%.
