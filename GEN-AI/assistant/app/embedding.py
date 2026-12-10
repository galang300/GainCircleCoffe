"""Model embedding teks multilingual (lokal, ONNX via fastembed).

Dipakai bersama oleh:
- RAG (app/vector_store.py): embedding potongan pengetahuan + pertanyaan untuk FAISS
- Klasifikasi intent (models/intent_model.joblib): fitur kalimat untuk Logistic Regression

Model diunduh otomatis saat pertama dipakai ke FASTEMBED_CACHE_PATH (default .cache/fastembed).
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin

DEFAULT_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
_DEFAULT_CACHE = Path(__file__).resolve().parent.parent / ".cache" / "fastembed"

_lock = threading.Lock()
_model = None
_CACHE_MAX = 5000
_cache: dict[str, np.ndarray] = {}


class EmbeddingUnavailableError(RuntimeError):
    pass


def model_name() -> str:
    return os.getenv("EMBEDDING_MODEL", DEFAULT_MODEL)


def _load():
    global _model
    if _model is not None:
        return _model
    with _lock:
        if _model is None:
            try:
                from fastembed import TextEmbedding

                cache_dir = os.getenv("FASTEMBED_CACHE_PATH", str(_DEFAULT_CACHE))
                _model = TextEmbedding(model_name(), cache_dir=cache_dir)
            except Exception as exc:  # pragma: no cover - bergantung lingkungan
                raise EmbeddingUnavailableError(f"Model embedding gagal dimuat: {exc}") from exc
    return _model


def embed(texts: list[str]) -> np.ndarray:
    """Embedding ter-normalisasi L2 (cosine similarity = inner product)."""
    if not texts:
        return np.zeros((0, 0), dtype="float32")
    missing = [t for t in dict.fromkeys(texts) if t not in _cache]
    if missing:
        vectors = np.asarray(list(_load().embed(missing)), dtype="float32")
        norms = np.linalg.norm(vectors, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        if len(_cache) + len(missing) > _CACHE_MAX:
            _cache.clear()
        _cache.update(zip(missing, vectors / norms))
    return np.stack([_cache[t] for t in texts])


class SentenceEmbedding(BaseEstimator, TransformerMixin):
    """Transformer scikit-learn: teks -> vektor embedding (tanpa state yang dilatih)."""

    def fit(self, X, y=None):  # noqa: N803 - konvensi scikit-learn
        return self

    def transform(self, X):  # noqa: N803
        return embed([" ".join(str(t).split()) for t in X])
