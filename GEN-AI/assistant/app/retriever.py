import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

_KNOWLEDGE_PATH = Path(__file__).resolve().parent.parent / "knowledge" / "glossary.json"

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
    return frozenset(t for t in tokens if len(t) > 1 and t not in _STOPWORDS)


@lru_cache(maxsize=1)
def load_glossary() -> tuple[GlossaryChunk, ...]:
    with _KNOWLEDGE_PATH.open("r", encoding="utf-8") as handle:
        raw_chunks = json.load(handle)

    chunks: list[GlossaryChunk] = []
    for raw in raw_chunks:
        kw_tokens: set[str] = set()
        for kw in raw.get("keywords", []):
            kw_tokens.update(tokenize(kw))
        chunks.append(
            GlossaryChunk(
                id=raw["id"],
                title=raw["title"],
                content=raw["content"],
                intents=frozenset(raw.get("intents", [])),
                keyword_tokens=frozenset(kw_tokens),
                content_tokens=tokenize(raw.get("content", "")),
            )
        )
    return tuple(chunks)


def retrieve(query: str, intent: str, top_k: int = 2) -> list[GlossaryChunk]:
    query_tokens = tokenize(query)
    scored: list[tuple[float, int, GlossaryChunk]] = []

    for idx, chunk in enumerate(load_glossary()):
        score = 3.0 if intent in chunk.intents else 0.0
        if query_tokens:
            kw_hits = len(query_tokens & chunk.keyword_tokens)
            content_hits = len(query_tokens & chunk.content_tokens)
            score += kw_hits * 2.0 + content_hits * 0.5
        if score > 0:
            scored.append((score, -idx, chunk))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:top_k]]
