# The app's setting: a machine learned from 5 healthy clips

DCASE 2025 Task 2 development set, source domain. For each machine type, 10 random draws of 5 healthy training clips are the enrollment; the 100 source-domain test clips (50 healthy, 50 anomalous) are the checks. AUC ranks all checks; the last two columns use the app's own alert line (ratio over 1).

Neural alert line: the largest held-out distance among the 5 clips × 1.25 (the app also keeps a floor of 0.02, which only matters for near-identical clips such as the synthetic sample fan).

| Machine | Detector | AUC | Healthy checks alarmed | Anomalies caught |
|---|---|---|---|---|
| bearing | statistical | 55.4% | 10% | 11% |
| bearing | neural | 61.1% | 15% | 34% |
| bearing | both | 62.6% | 21% | 39% |
| fan | statistical | 54.1% | 6% | 10% |
| fan | neural | 55.1% | 8% | 9% |
| fan | both | 54.7% | 10% | 14% |
| gearbox | statistical | 54.2% | 23% | 22% |
| gearbox | neural | 64.1% | 17% | 27% |
| gearbox | both | 57.6% | 28% | 37% |
| slider | statistical | 55.2% | 17% | 21% |
| slider | neural | 57.0% | 10% | 19% |
| slider | both | 57.8% | 23% | 33% |
| valve | statistical | 44.4% | 6% | 6% |
| valve | neural | 76.1% | 28% | 40% |
| valve | both | 53.2% | 32% | 45% |
| **mean** | statistical | 52.7% | 13% | 14% |
| **mean** | neural | 62.7% | 15% | 26% |
| **mean** | both | 57.2% | 23% | 33% |
