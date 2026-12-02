"""Code-written answers from retrieved FAQ entries."""

from __future__ import annotations

from ..rag.store import FAQEntry, retrieve_faq


def find_faq_entry(question: str) -> FAQEntry | None:
    """Return the best-matching FAQ entry, if any."""
    results = retrieve_faq(question, top_k=1)
    if not results:
        return None
    entry, _ = results[0]
    return entry
