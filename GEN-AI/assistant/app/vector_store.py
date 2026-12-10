"""Vector database FAISS untuk RAG Asisten AI Arus Kas.

Setiap potongan pengetahuan (knowledge/glossary.json) di-embed dengan model multilingual
(app/embedding.py) lalu disimpan di indeks FAISS (inner product atas vektor ter-normalisasi
= cosine similarity). Indeks disimpan di knowledge/index/ dan dibangun ulang otomatis bila
isi basis pengetahuan atau model embedding berubah.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from dataclasses import dataclass
from pathlib import Path


from app.embedding import embed, model_name

logger = logging.getLogger(__name__)

_KNOWLEDGE_DIR = Path(__file__).resolve().parent.parent / "knowledge"
GLOSSARY_PATH = _KNOWLEDGE_DIR / "glossary.json"
INDEX_DIR = _KNOWLEDGE_DIR / "index"

# Bobot tambahan bila potongan ditandai relevan untuk intent hasil klasifikasi
INTENT_BOOST = 0.10
# Bobot per kata kunci potongan yang muncul di pertanyaan (pencarian hybrid), maksimal KEYWORD_CAP
KEYWORD_WEIGHT = 0.08
KEYWORD_CAP = 0.24
# Skor minimum (cosine + boost) agar potongan dianggap relevan
MIN_SCORE = 0.20


def _normalize(text: str) -> str:
    return " " + " ".join(re.findall(r"[a-z0-9%]+", text.lower())) + " "


@dataclass(frozen=True)
class KnowledgeChunk:
    id: str
    title: str
    content: str
    intents: frozenset[str]
    keywords: tuple[str, ...] = ()


@dataclass(frozen=True)
class SearchHit:
    chunk: KnowledgeChunk
    score: float


def _load_chunks(path: Path) -> tuple[list[KnowledgeChunk], str]:
    raw = path.read_bytes()
    items = json.loads(raw)
    chunks = [
        KnowledgeChunk(
            id=item["id"],
            title=item["title"],
            content=item["content"],
            intents=frozenset(item.get("intents", [])),
            keywords=tuple(_normalize(k).strip() for k in item.get("keywords", []) if k.strip()),
        )
        for item in items
    ]
    return chunks, hashlib.sha256(raw).hexdigest()


def _document_text(chunk: KnowledgeChunk) -> str:
    return f"{chunk.title.removeprefix('Glosarium: ')}. {chunk.content}"


class VectorStore:
    def __init__(self, glossary_path: Path = GLOSSARY_PATH, index_dir: Path | None = INDEX_DIR) -> None:
        import faiss

        self._faiss = faiss
        self.chunks, digest = _load_chunks(glossary_path)
        self.signature = {"embedding_model": model_name(), "glossary_sha256": digest}
        self.index = self._load(index_dir) or self._build(index_dir)

    def _load(self, index_dir: Path | None):
        if index_dir is None:
            return None
        meta_path, index_path = index_dir / "meta.json", index_dir / "faiss.index"
        if not (meta_path.exists() and index_path.exists()):
            return None
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if meta.get("signature") != self.signature or meta.get("ids") != [c.id for c in self.chunks]:
            logger.info("Indeks FAISS usang, dibangun ulang")
            return None
        return self._faiss.read_index(str(index_path))

    def _build(self, index_dir: Path | None):
        vectors = embed([_document_text(c) for c in self.chunks])
        index = self._faiss.IndexFlatIP(vectors.shape[1])
        index.add(vectors)
        if index_dir is not None:
            try:
                index_dir.mkdir(parents=True, exist_ok=True)
                self._faiss.write_index(index, str(index_dir / "faiss.index"))
                meta = {"signature": self.signature, "ids": [c.id for c in self.chunks], "dim": int(vectors.shape[1])}
                (index_dir / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
            except OSError as exc:  # pragma: no cover - disk read-only di server
                logger.warning("Indeks FAISS tidak dapat disimpan: %s", exc)
        return index

    def search(self, query: str, intent: str | None = None, top_k: int = 2) -> list[SearchHit]:
        query_vec = embed([query])
        scores, ids = self.index.search(query_vec, len(self.chunks))
        normalized_query = _normalize(query)
        hits = []
        for score, idx in zip(scores[0], ids[0]):
            if idx < 0:
                continue
            chunk = self.chunks[idx]
            keyword_hits = sum(1 for k in chunk.keywords if f" {k} " in normalized_query)
            boosted = (
                float(score)
                + (INTENT_BOOST if intent and intent in chunk.intents else 0.0)
                + min(KEYWORD_CAP, keyword_hits * KEYWORD_WEIGHT)
            )
            if boosted >= MIN_SCORE:
                hits.append(SearchHit(chunk, round(boosted, 4)))
        hits.sort(key=lambda h: h.score, reverse=True)
        return hits[:top_k]


_store: VectorStore | None = None
_store_lock = threading.Lock()


def get_vector_store() -> VectorStore:
    global _store
    if _store is None:
        with _store_lock:
            if _store is None:
                _store = VectorStore()
    return _store


def build_index() -> VectorStore:
    """Bangun ulang indeks secara eksplisit (dipakai scripts/build_index.py)."""
    global _store
    for name in ("faiss.index", "meta.json"):
        (INDEX_DIR / name).unlink(missing_ok=True)
    _store = VectorStore()
    return _store


__all__ = ["KnowledgeChunk", "SearchHit", "VectorStore", "build_index", "get_vector_store"]
