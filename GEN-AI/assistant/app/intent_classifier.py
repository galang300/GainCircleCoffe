"""Model klasifikasi intent (dilatih dengan scripts/train_intent.py).

Pipeline: embedding multilingual (app/embedding.py) + Logistic Regression, 8 intent.
Bila file model atau model embedding tidak tersedia, predict() mengembalikan None dan
guardrails memakai aturan regex sebagai cadangan.
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

DEFAULT_MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "intent_model.joblib"

_lock = threading.Lock()
_bundle: dict[str, Any] | None = None
_failed = False


def min_confidence() -> float:
    return float(os.getenv("INTENT_MIN_CONFIDENCE", "0.35"))


def _load() -> dict[str, Any] | None:
    global _bundle, _failed
    if _bundle is not None or _failed:
        return _bundle
    with _lock:
        if _bundle is None and not _failed:
            if os.getenv("INTENT_BACKEND", "model").strip().lower() == "rules":
                _failed = True
                return None
            try:
                import joblib

                path = Path(os.getenv("INTENT_MODEL_PATH", str(DEFAULT_MODEL_PATH)))
                _bundle = joblib.load(path)
            except Exception as exc:  # pragma: no cover - bergantung lingkungan
                logger.warning("Model intent tidak dapat dimuat, memakai aturan regex: %s", exc)
                _failed = True
    return _bundle


def predict(text: str) -> tuple[str, float] | None:
    """Intent dengan probabilitas tertinggi, atau None bila model tidak tersedia."""
    global _failed
    bundle = _load()
    if bundle is None:
        return None
    try:
        pipeline = bundle["pipeline"]
        proba = pipeline.predict_proba([text])[0]
    except Exception as exc:  # model embedding gagal dimuat saat inferensi
        logger.warning("Prediksi intent gagal, memakai aturan regex: %s", exc)
        _failed = True
        return None
    best = int(proba.argmax())
    return str(pipeline.classes_[best]), round(float(proba[best]), 4)


def info() -> dict[str, Any]:
    bundle = _load()
    if bundle is None:
        return {"backend": "rules"}
    return {
        "backend": "model",
        "model_name": bundle.get("model_name"),
        "model_version": bundle.get("model_version"),
        "labels": bundle.get("labels"),
        "metrics": bundle.get("metrics"),
    }
