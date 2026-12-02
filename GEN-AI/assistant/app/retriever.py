import json
import re
from functools import lru_cache
from pathlib import Path

_KNOWLEDGE_PATH = Path(__file__).resolve().parent.parent / "knowledge" / "glossary.json"

_STOPWORDS = {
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


def tokenize(text: str) -> set[str]:
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    return {t for t in tokens if len(t) > 1 and t not in _STOPWORDS}


@lru_cache(maxsize=1)
def load_glossary() -> list[dict]:
    with _KNOWLEDGE_PATH.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    return list(data)


def retrieve(query: str, intent: str, top_k: int = 2) -> list[dict]:
    query_tokens = tokenize(query)
    scored: list[tuple[float, int, dict]] = []

    for idx, chunk in enumerate(load_glossary()):
        score = 0.0
        if intent in chunk.get("intents", []):
            score += 3.0

        kw_tokens = set()
        for kw in chunk.get("keywords", []):
            kw_tokens.update(tokenize(kw))
        content_tokens = tokenize(chunk.get("content", ""))

        if query_tokens:
            kw_hits = len(query_tokens & kw_tokens)
            content_hits = len(query_tokens & content_tokens)
            score += kw_hits * 2.0 + content_hits * 0.5

        if score > 0:
            scored.append((score, -idx, chunk))

    scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [item[2] for item in scored[:top_k]]
