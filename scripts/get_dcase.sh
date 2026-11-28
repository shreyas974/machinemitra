#!/usr/bin/env bash
# Download the DCASE 2025 Task 2 development set (about 1.9 GB) used by eval/ and scripts/seed_demo.py.
# Official release: https://dcase.community/challenge2025/task-first-shot-unsupervised-anomalous-sound-detection-for-machine-condition-monitoring
# This script reads the Hugging Face parquet mirror HTill/dcase2025_task2_dev.
set -euo pipefail
mkdir -p data/dcase_parquet
for f in test-00000-of-00001 train-00000-of-00004 train-00001-of-00004 train-00002-of-00004 train-00003-of-00004; do
  curl -L --fail -o "data/dcase_parquet/$f.parquet" \
    "https://huggingface.co/datasets/HTill/dcase2025_task2_dev/resolve/main/data/$f.parquet"
done
echo "done: data/dcase_parquet"
