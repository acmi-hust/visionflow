"""Download the official MediaPipe Hand Landmarker task model if not already present."""

from __future__ import annotations

import pathlib
import sys
import urllib.request

MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)
MODEL_DIR = pathlib.Path(__file__).resolve().parent / "models"
MODEL_PATH = MODEL_DIR / "hand_landmarker.task"
MIN_SIZE_BYTES = 1_000_000


def ensure_model() -> pathlib.Path:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    if MODEL_PATH.exists() and MODEL_PATH.stat().st_size >= MIN_SIZE_BYTES:
        return MODEL_PATH

    tmp_path = MODEL_PATH.with_suffix(".tmp")
    print(f"[model] Downloading {MODEL_URL} -> {MODEL_PATH}", flush=True)
    urllib.request.urlretrieve(MODEL_URL, tmp_path)
    size = tmp_path.stat().st_size
    if size < MIN_SIZE_BYTES:
        tmp_path.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded model too small ({size} bytes)")
    tmp_path.replace(MODEL_PATH)
    print(f"[model] Ready ({size / (1024 * 1024):.2f} MB)", flush=True)
    return MODEL_PATH


if __name__ == "__main__":
    try:
        path = ensure_model()
        print(path)
    except Exception as exc:
        print(f"[model] Failed to download model: {exc}", file=sys.stderr)
        sys.exit(1)
