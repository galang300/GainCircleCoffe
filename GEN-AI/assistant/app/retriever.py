"""Retrieval untuk RAG.

Utama: pencarian vektor FAISS + embedding multilingual (app/vector_store.py).
Cadangan: pencocokan kata kunci deterministik, dipakai bila RAG_BACKEND=keyword atau
model embedding tidak dapat dimuat (mis. server tanpa akses unduh).
"""

import json
import logging
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

_KNOWLEDGE_PATH = Path(__file__).resolve().parent.parent / "knowledge" / "glossary.json"

MIN_TOKEN_LENGTH = 2
INTENT_MATCH_WEIGHT = 3.0
KEYWORD_HIT_WEIGHT = 2.0
CONTENT_HIT_WEIGHT = 0.5

_STOPWORDS = frozenset(
    {
        "yang",
        "dan",
        "di",
        "ke",
        "dari",
        "untuk",
        "apa",
        "ini",
        "itu",
        "bisa",
        "dengan",
        "pada",
        "adalah",
        "atau",
        "saya",
        "kamu",
        "bagaimana",
        "kenapa",
        "mengapa",
    }
)


@dataclass(frozen=True)
class GlossaryChunk:
    id: str
    title: str
    content: str
    intents: frozenset[str]
    keyword_tokens: frozenset[str]
    content_tokens: frozenset[str]


def tokenize(text: str) -> frozenset[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    return frozenset(token for token in tokens if len(token) >= MIN_TOKEN_LENGTH and token not in _STOPWORDS)


@lru_cache(maxsize=1)
def load_glossary() -> tuple[GlossaryChunk, ...]:
    with _KNOWLEDGE_PATH.open("r", encoding="utf-8") as handle:
        raw_chunks = json.load(handle)

    chunks: list[GlossaryChunk] = []
    for raw in raw_chunks:
        keyword_tokens: set[str] = set()
        for keyword in raw.get("keywords", []):
            keyword_tokens.update(tokenize(keyword))
        chunks.append(
            GlossaryChunk(
                id=raw["id"],
                title=raw["title"],
                content=raw["content"],
                intents=frozenset(raw.get("intents", [])),
                keyword_tokens=frozenset(keyword_tokens),
                content_tokens=tokenize(raw.get("content", "")),
            )
        )
    return tuple(chunks)


logger = logging.getLogger(__name__)
_vector_failed = False


def retrieval_backend() -> str:
    if os.getenv("RAG_BACKEND", "vector").strip().lower() == "keyword" or _vector_failed:
        return "keyword"
    return "vector"


def retrieve(query: str, intent: str, top_k: int = 2) -> list:
    """Kembalikan potongan pengetahuan (memiliki .title dan .content) paling relevan."""
    global _vector_failed
    if retrieval_backend() == "vector":
        try:
            from app.vector_store import get_vector_store

            return [hit.chunk for hit in get_vector_store().search(query, intent, top_k=top_k)]
        except Exception as exc:  # embedding/FAISS tidak tersedia -> cadangan kata kunci
            logger.warning("RAG vektor tidak tersedia, memakai pencarian kata kunci: %s", exc)
            _vector_failed = True
    return keyword_retrieve(query, intent, top_k)


def keyword_retrieve(query: str, intent: str, top_k: int = 2) -> list[GlossaryChunk]:
    query_tokens = tokenize(query)
    scored: list[tuple[float, int, GlossaryChunk]] = []

    for idx, chunk in enumerate(load_glossary()):
        score = INTENT_MATCH_WEIGHT if intent in chunk.intents else 0.0
        if query_tokens:
            keyword_hits = len(query_tokens & chunk.keyword_tokens)
            content_hits = len(query_tokens & chunk.content_tokens)
            score += keyword_hits * KEYWORD_HIT_WEIGHT + content_hits * CONTENT_HIT_WEIGHT
        if score > 0:
            scored.append((score, -idx, chunk))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:top_k]]
