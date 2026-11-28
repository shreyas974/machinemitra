"""MachineMitra sound encoder: a compact CNN that turns 10 s of machine sound into a 128-number embedding.

Trained on the DCASE 2025 Task 2 development set (healthy clips only) to tell apart each machine type's
operating conditions and four synthetic "fault-like" versions of every clip (a new tone, a frequency shift,
an amplitude wobble, a time stretch). An embedding that separates those learns what a change in a machine's
sound looks like; at use time a check is scored by its distance to the machine's own healthy embeddings.

The input is the app's own front end (web/src/core/dsp.ts, mm/audio.py): 128 Slaney mel bands in dB with
top_db 80, the clip's mean level removed. The network has only convolutions, batch norm, ReLU and pooling, so
it exports to ONNX and runs in the browser.
"""
from __future__ import annotations

import torch
from torch import nn
import torch.nn.functional as F

N_MELS = 128
EMB = 128
SCALE = 20.0  # dB per unit after the clip mean is removed


class Block(nn.Module):
    def __init__(self, cin: int, cout: int, pool: tuple[int, int]):
        super().__init__()
        self.c1 = nn.Conv2d(cin, cout, 3, padding=1, bias=False)
        self.b1 = nn.BatchNorm2d(cout)
        self.c2 = nn.Conv2d(cout, cout, 3, padding=1, bias=False)
        self.b2 = nn.BatchNorm2d(cout)
        self.skip = nn.Conv2d(cin, cout, 1, bias=False) if cin != cout else nn.Identity()
        self.pool = nn.MaxPool2d(pool)

    def forward(self, x):
        y = F.relu(self.b1(self.c1(x)))
        y = self.b2(self.c2(y))
        return self.pool(F.relu(y + self.skip(x)))


class Encoder(nn.Module):
    """(batch, frames, 128 mels) in dB with the clip mean removed -> (batch, 128) unit-length embedding."""

    def __init__(self):
        super().__init__()
        self.stem = nn.Sequential(nn.Conv2d(1, 32, 3, padding=1, bias=False), nn.BatchNorm2d(32), nn.ReLU())
        self.blocks = nn.Sequential(Block(32, 48, (2, 2)), Block(48, 64, (2, 2)), Block(64, 96, (2, 2)), Block(96, 128, (2, 2)))
        self.freq = nn.Conv2d(128, 128, (1, N_MELS // 16), bias=False)  # each frequency region its own weights
        self.head = nn.Sequential(nn.BatchNorm1d(128 * 2), nn.Linear(128 * 2, EMB))

    def forward(self, mel):
        x = (mel / SCALE).unsqueeze(1)                 # (b, 1, t, 128)
        x = self.blocks(self.stem(x))                   # (b, 128, t/16, 8)
        x = F.relu(self.freq(x)).squeeze(-1)            # (b, 128, t/16)
        x = torch.cat([x.mean(-1), x.amax(-1)], 1)      # average and peak over time
        return F.normalize(self.head(x), dim=1)


class ArcFace(nn.Module):
    def __init__(self, n_classes: int, s: float = 30.0, m: float = 0.3):
        super().__init__()
        self.w = nn.Parameter(torch.randn(n_classes, EMB) * 0.01)
        self.s, self.m = s, m

    def forward(self, emb, y=None):
        cos = emb @ F.normalize(self.w, dim=1).t()
        if y is None:
            return cos * self.s
        theta = torch.acos(cos.clamp(-1 + 1e-6, 1 - 1e-6))
        target = torch.cos(theta + self.m)
        onehot = F.one_hot(y, cos.shape[1]).bool()
        return torch.where(onehot, target, cos) * self.s


# ---------------------------------------------------------------- fault-like augmentations on the log-mel
def add_tone(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """A narrow band that becomes louder: a new tone such as a bearing whine."""
    b, t, f = x.shape
    out = x.clone()
    for i in range(b):
        c = int(torch.randint(8, f - 4, (1,), generator=g))
        w = int(torch.randint(1, 4, (1,), generator=g))
        db = 6 + 14 * float(torch.rand(1, generator=g))
        out[i, :, c:c + w] = torch.maximum(out[i, :, c:c + w], out[i, :, c:c + w].mean() + db)
    return out - out.mean(dim=(1, 2), keepdim=True)


def shift_freq(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """The whole sound moves up or down a few mel bands: a change in speed or resonance."""
    s = int(torch.randint(2, 6, (1,), generator=g)) * (1 if float(torch.rand(1, generator=g)) < 0.5 else -1)
    return torch.roll(x, s, dims=2)


def wobble(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """Loudness that rises and falls a few times a second: imbalance or a loose part."""
    b, t, f = x.shape
    period = 4 + 10 * float(torch.rand(1, generator=g))
    depth = 3 + 5 * float(torch.rand(1, generator=g))
    phase = torch.arange(t, device=x.device, dtype=x.dtype) * (2 * torch.pi / period)
    return x + depth * torch.sin(phase)[None, :, None]


def stretch(x: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """The rhythm runs faster or slower: a different cycle time."""
    r = 1.0 + (0.15 + 0.2 * float(torch.rand(1, generator=g))) * (1 if float(torch.rand(1, generator=g)) < 0.5 else -1)
    b, t, f = x.shape
    y = F.interpolate(x.permute(0, 2, 1), size=max(8, int(t * r)), mode='linear', align_corners=False).permute(0, 2, 1)
    if y.shape[1] >= t:
        return y[:, :t]
    return torch.cat([y, y[:, : t - y.shape[1]]], 1)


AUGS = [add_tone, shift_freq, wobble, stretch]
