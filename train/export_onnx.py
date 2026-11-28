"""Export the trained sound encoder to ONNX for the browser (onnxruntime-web) and check it against PyTorch.

Run: python -m train.export_onnx   -> web/public/models/encoder.onnx (+ a parity check on 20 clips)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import torch

from train.encoder import Encoder

OUT = Path("web/public/models")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    model = Encoder()
    model.load_state_dict(torch.load("data/encoder/encoder.pt", map_location="cpu"))
    model.eval()
    x = torch.randn(1, 313, 128) * 10
    path = OUT / "encoder.onnx"
    torch.onnx.export(model, (x,), str(path), input_names=["mel"], output_names=["embedding"],
                      dynamic_axes={"mel": {0: "batch", 1: "frames"}, "embedding": {0: "batch"}}, opset_version=17, dynamo=False)
    import onnxruntime as ort
    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    mels = np.load("data/encoder/mels.npy", mmap_mode="r")
    worst = 0.0
    for i in range(0, 6000, 300):
        m = mels[i:i + 1].astype(np.float32)
        a = model(torch.from_numpy(m)).detach().numpy()
        b = sess.run(None, {"mel": m})[0]
        worst = max(worst, float(np.abs(a - b).max()))
    size = path.stat().st_size
    json.dump({"file": "encoder.onnx", "bytes": size, "inputs": "mel (1, frames, 128) dB, clip mean removed", "outputs": "embedding (1, 128), unit length",
               "max_abs_diff_vs_torch": worst}, open(OUT / "encoder.json", "w"), indent=1)
    print(f"encoder.onnx {size / 1e6:.2f} MB, max |torch - onnx| {worst:.2e}")


if __name__ == "__main__":
    main()
