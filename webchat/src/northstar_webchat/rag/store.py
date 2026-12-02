"""Keyword retrieval over the reviewed FAQ entries (D-039, D-041).

Retrieval only chooses which reviewed entry to show; the answer text is returned verbatim
(D-037). `faq.jsonl` is the single source: there is no embedding model or derived cache.
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from .. import ops


FAQ_PATH = Path(__file__).resolve().parent.parent / "data" / "faq.jsonl"
TOP_K = 3
KEYWORD_MATCH_THRESHOLD = 0.6
QUERY_STOP_WORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could", "do",
        "does", "for", "from", "has", "have", "how", "i", "in", "is", "it", "many", "me",
        "much", "my", "of", "on", "or", "our", "please", "the", "there", "they", "this",
        "to", "us", "was", "we", "what", "when", "where", "which", "who", "why", "will",
        "with", "would", "you", "your",
        # Filler that carries no topic: "I want to complain" is about complaints.
        "about", "any", "did", "done", "down", "get", "got", "just", "know", "like", "need",
        "put", "some", "tell", "want",
        # Every question here is about buying or owning a car, so these never pick an entry.
        "buy", "car", "cars", "sell", "vehicle", "vehicles",
    }
)


class FAQEntry:
    """One reviewed FAQ entry."""

    def __init__(
        self,
        question: str,
        answer: str,
        category: str = "general",
        keywords: list[str] | None = None,
        actions: list[str] | None = None,
    ) -> None:
        self.question = question
        self.answer = answer
        self.category = category
        self.keywords = keywords or []
        self.actions = actions or []
        """Buttons shown with the answer, so every button it mentions is there (D-047)."""


def _content_tokens(text: str) -> set[str]:
    """Lower-cased words of 3+ letters, minus stop words, with simple plurals merged."""
    words = re.findall(r"\b\w{3,}\b", text.lower())
    return {_singular(word) for word in words if word not in QUERY_STOP_WORDS}


def _singular(word: str) -> str:
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def _keyword_similarity(query: str, entry: FAQEntry) -> float:
    """Prefer FAQ questions, while allowing exact keyword matches to guide retrieval."""
    query_tokens = _content_tokens(query)
    if not query_tokens:
        return 0.0

    def coverage(text: str) -> float:
        tokens = _content_tokens(text)
        if not tokens:
            return 0.0
        return len(query_tokens & tokens) / len(query_tokens)

    # A keyword phrase counts only when all of its words appear, so "service appointment"
    # does not make "service" on its own a booking-change keyword.
    keyword_hits: set[str] = set()
    for keyword in entry.keywords:
        words = _content_tokens(keyword)
        if words and words <= query_tokens:
            keyword_hits |= words

    question_score = coverage(entry.question)
    keyword_score = len(keyword_hits) / len(query_tokens)
    answer_score = coverage(entry.answer)
    return max(question_score, keyword_score * 0.7 + answer_score * 0.1)


def resembles_question(query: str, entry: FAQEntry) -> bool:
    """The query is essentially the FAQ's own question: most words match both ways. Stricter
    than retrieval, for messages the model read as a lookup ("what are your opening hours?"),
    so that a short search such as "hybrids" still gets live results (D-046)."""
    asked = _content_tokens(query)
    question = _content_tokens(entry.question)
    if not asked or not question:
        return False
    shared = len(asked & question)
    return shared / len(asked) >= KEYWORD_MATCH_THRESHOLD and shared / len(question) >= KEYWORD_MATCH_THRESHOLD


def search_faq(
    entries: list[FAQEntry], query: str, top_k: int = TOP_K
) -> list[tuple[FAQEntry, float]]:
    """Return up to `top_k` entries scoring at or above the match threshold, best first."""
    scored = [(entry, _keyword_similarity(query, entry)) for entry in entries]
    matches = [pair for pair in scored if pair[1] >= KEYWORD_MATCH_THRESHOLD]
    matches.sort(key=lambda pair: pair[1], reverse=True)
    return matches[:top_k]


def load_faq_from_jsonl(path: Path) -> list[FAQEntry]:
    """Load FAQ entries from a JSONL file."""
    entries: list[FAQEntry] = []
    if not path.exists():
        return entries
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                data = json.loads(line)
                entries.append(
                    FAQEntry(
                        question=data["question"],
                        answer=data["answer"],
                        category=data.get("category", "general"),
                        keywords=data.get("keywords"),
                        actions=data.get("actions"),
                    )
                )
            except Exception as e:
                ops.warn("rag_faq_parse_failed", error=str(e), line=line[:100])
    return entries


@lru_cache(maxsize=1)
def _faq_entries() -> tuple[FAQEntry, ...]:
    entries = load_faq_from_jsonl(FAQ_PATH)
    ops.log("rag_loaded", entries=len(entries), retrieval="keyword")
    return tuple(entries)


def clear_faq_cache() -> None:
    """Forget loaded entries so the next lookup re-reads `FAQ_PATH`."""
    _faq_entries.cache_clear()


def retrieve_faq(query: str, top_k: int = TOP_K) -> list[tuple[FAQEntry, float]]:
    """Retrieve relevant FAQ entries for a query."""
    return search_faq(list(_faq_entries()), query, top_k)
