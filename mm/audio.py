"""Audio loading and log-mel features."""
from __future__ import annotations

import io

import librosa
import numpy as np
import soundfile as sf

SR = 16_000
N_FFT = 1024
HOP = 512
N_MELS = 128


def load(source, sr: int = SR) -> np.ndarray:
    """Load audio from a path, raw bytes, or a (rate, array) tuple as mono float32 at `sr`."""
    if isinstance(source, tuple):  # Gradio numpy audio: (rate, data)
        rate, data = source
        y = np.asarray(data, dtype=np.float32)
        if np.issubdtype(np.asarray(data).dtype, np.integer):
            y = y / np.iinfo(np.asarray(data).dtype).max
    elif isinstance(source, (bytes, bytearray)):
        y, rate = sf.read(io.BytesIO(source), dtype="float32", always_2d=False)
    else:
        y, rate = sf.read(str(source), dtype="float32", always_2d=False)
    if y.ndim > 1:
        y = y.mean(axis=1)
    if rate != sr:
        y = librosa.resample(y, orig_sr=rate, target_sr=sr)
    return y.astype(np.float32)


def check_clip(y: np.ndarray, sr: int = SR, min_seconds: float = 2.0) -> str | None:
    """Return a user-facing problem description, or None if the clip is usable."""
    if y.size < min_seconds * sr:
        return f"Recording is too short ({y.size / sr:.1f} s). Please record at least {min_seconds:.0f} seconds."
    if float(np.sqrt(np.mean(y ** 2))) < 1e-4:
        return "Recording is silent. Check microphone permission and hold the phone close to the machine."
    return None


def logmel(y: np.ndarray, sr: int = SR) -> np.ndarray:
    """Log-mel spectrogram in dB, shape (n_mels, frames)."""
    m = librosa.feature.melspectrogram(y=y, sr=sr, n_fft=N_FFT, hop_length=HOP, n_mels=N_MELS, power=2.0)
    return librosa.power_to_db(m + 1e-10).astype(np.float32)
