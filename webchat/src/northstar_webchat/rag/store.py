"""RAG: vector storage and retrieval for FAQ documents."""

from __future__ import annotations

import json
import os
import pickle
import re
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

from .. import ops


FAQ_PATH = Path(__file__).resolve().parent.parent / "data" / "faq.jsonl"
VECTOR_PATH = Path(__file__).resolve().parent.parent / "data" / "faq_vectors.pkl"
EMBED_MODEL = os.getenv("RAG_EMBED_MODEL", "sentence-transformers/all-MiniLM-L6-v2")
TOP_K = 3
SIMILARITY_THRESHOLD = 0.35
KEYWORD_MATCH_THRESHOLD = 0.6
QUERY_STOP_WORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could", "do",
        "does", "for", "from", "has", "have", "how", "i", "in", "is", "it", "many", "me",
        "much", "my", "of", "on", "or", "our", "please", "the", "there", "they", "this",
        "to", "us", "was", "we", "what", "when", "where", "which", "who", "why", "will",
        "with", "would", "you", "your",
    }
)


def _simple_tokenize(text: str) -> set[str]:
    """Simple tokenization for keyword-based fallback."""
    return set(re.findall(r"\b\w{3,}\b", text.lower()))


def _keyword_similarity(query: str, entry: "FAQEntry") -> float:
    """Prefer FAQ questions, while allowing exact keyword matches to guide retrieval."""
    query_tokens = _simple_tokenize(query) - QUERY_STOP_WORDS
    if not query_tokens:
        return 0.0

    def coverage(text: str) -> float:
        tokens = _simple_tokenize(text) - QUERY_STOP_WORDS
        if not tokens:
            return 0.0
        return len(query_tokens & tokens) / len(query_tokens)

    question_score = coverage(entry.question)
    keyword_score = coverage(" ".join(entry.keywords))
    answer_score = coverage(entry.answer)
    return max(question_score, keyword_score * 0.7 + answer_score * 0.1)


class FAQEntry:
    """One FAQ document with its embedding."""

    def __init__(
        self,
        question: str,
        answer: str,
        category: str = "general",
        keywords: list[str] | None = None,
    ) -> None:
        self.question = question
        self.answer = answer
        self.category = category
        self.keywords = keywords or []
        self.embedding: NDArray[np.float32] | None = None

    def text_for_embedding(self) -> str:
        parts = [self.question, self.answer]
        if self.keywords:
            parts.append(" ".join(self.keywords))
        return " ".join(parts)

    def to_dict(self) -> dict[str, Any]:
        return {
            "question": self.question,
            "answer": self.answer,
            "category": self.category,
            "keywords": self.keywords,
            "embedding": self.embedding.tolist() if self.embedding is not None else None,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "FAQEntry":
        entry = cls(data["question"], data["answer"], data.get("category", "general"), data.get("keywords"))
        if data.get("embedding"):
            entry.embedding = np.array(data["embedding"], dtype=np.float32)
        return entry


class VectorStore:
    """Simple in-memory vector store with cosine similarity search.
    
    Falls back to keyword-based similarity if ML dependencies are unavailable.
    """

    def __init__(self) -> None:
        self.entries: list[FAQEntry] = []
        self._matrix: NDArray[np.float32] | None = None
        self._model: Any = None
        self._use_fallback = False

    def _load_model(self) -> None:
        if self._model is None and not self._use_fallback:
            try:
                from sentence_transformers import SentenceTransformer  # type: ignore[import-not-found]

                self._model = SentenceTransformer(EMBED_MODEL)
            except Exception as e:
                ops.warn("rag_model_load_failed", error=str(e))
                self._use_fallback = True

    def add(self, entry: FAQEntry) -> None:
        self.entries.append(entry)
        self._matrix = None

    def build_index(self) -> None:
        if not self.entries:
            return
        if not self._use_fallback:
            self._load_model()
            if self._use_fallback:
                return
            texts = [e.text_for_embedding() for e in self.entries]
            embeddings = self._model.encode(texts, normalize_embeddings=True)
            for entry, emb in zip(self.entries, embeddings):
                entry.embedding = emb
            self._matrix = np.stack([e.embedding for e in self.entries if e.embedding is not None])

    def search(self, query: str, top_k: int = TOP_K) -> list[tuple[FAQEntry, float]]:
        if not self.entries:
            return []

        if self._use_fallback or self._matrix is None:
            # Keyword-based fallback
            scored = []
            for entry in self.entries:
                score = _keyword_similarity(query, entry)
                if score >= KEYWORD_MATCH_THRESHOLD:
                    scored.append((entry, score))
            scored.sort(key=lambda x: x[1], reverse=True)
            return scored[:top_k]

        self._load_model()
        if self._use_fallback:
            return self.search(query, top_k)  # Retry with fallback

        query_emb = self._model.encode([query], normalize_embeddings=True)[0]
        scores = self._matrix @ query_emb
        top_indices = np.argsort(scores)[::-1][:top_k]
        results = []
        for idx in top_indices:
            score = float(scores[idx])
            if score >= SIMILARITY_THRESHOLD:
                results.append((self.entries[idx], score))
        return results

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as f:
            pickle.dump([e.to_dict() for e in self.entries], f)

    def load(self, path: Path) -> bool:
        if not path.exists():
            return False
        try:
            with open(path, "rb") as f:
                data = pickle.load(f)
            self.entries = [FAQEntry.from_dict(d) for d in data]
            if self.entries and self.entries[0].embedding is not None:
                self._matrix = np.stack([e.embedding for e in self.entries if e.embedding is not None])
            return True
        except Exception as e:
            ops.warn("rag_load_failed", error=str(e))
            return False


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
                    )
                )
            except Exception as e:
                ops.warn("rag_faq_parse_failed", error=str(e), line=line[:100])
    return entries


def initialize_rag() -> VectorStore:
    """Initialize RAG: load vectors or rebuild from FAQ source."""
    store = VectorStore()
    if store.load(VECTOR_PATH):
        ops.log("rag_loaded", entries=len(store.entries), fallback=store._use_fallback)
        return store

    ops.log("rag_building_index")
    entries = load_faq_from_jsonl(FAQ_PATH)
    for entry in entries:
        store.add(entry)
    store.build_index()
    store.save(VECTOR_PATH)
    ops.log("rag_built", entries=len(store.entries), fallback=store._use_fallback)
    return store


_global_store: VectorStore | None = None


def get_store() -> VectorStore:
    global _global_store
    if _global_store is None:
        _global_store = initialize_rag()
    return _global_store


def retrieve_faq(query: str, top_k: int = TOP_K) -> list[tuple[FAQEntry, float]]:
    """Retrieve relevant FAQ entries for a query."""
    return get_store().search(query, top_k)


def format_faq_context(results: list[tuple[FAQEntry, float]]) -> str:
    """Format retrieved FAQ entries as context for the LLM."""
    if not results:
        return ""
    lines = ["Relevant FAQ entries:"]
    for entry, score in results:
        lines.append(f"Q: {entry.question}")
        lines.append(f"A: {entry.answer}")
        lines.append(f"(category: {entry.category}, similarity: {score:.2f})")
        lines.append("---")
    return "\n".join(lines)