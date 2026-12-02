from __future__ import annotations

from northstar_webchat.rag.store import FAQEntry, VectorStore


def test_keyword_fallback_requires_relevant_query_coverage() -> None:
    store = VectorStore()
    store._use_fallback = True
    finance = FAQEntry(
        question="What finance options are available?",
        answer="Ask the sales team about finance options.",
        keywords=["finance", "PCP", "PCH", "HP"],
    )
    service = FAQEntry(
        question="Can I get a service price for my car?",
        answer="The service team can give a price for your car.",
        keywords=["service", "price", "cost", "quote"],
    )
    store.add(finance)
    store.add(service)

    results = store.search("do you do finance?")

    assert results and results[0][0] is finance
    assert store.search("is the service free?") == []
