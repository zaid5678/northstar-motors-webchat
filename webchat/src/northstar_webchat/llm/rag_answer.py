"""Code-written answers from retrieved FAQ entries."""

from __future__ import annotations

from ..rag.store import retrieve_faq


def answer_from_faq(question: str) -> str | None:
    """Return the exact answer from the best-matching FAQ entry, if any."""
    results = retrieve_faq(question, top_k=1)
    if not results:
        return None
    entry, _ = results[0]
    return entry.answer
