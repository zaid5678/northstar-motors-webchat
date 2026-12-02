from __future__ import annotations

import pytest

from northstar_webchat.rag.store import FAQEntry, FAQ_PATH, VectorStore, load_faq_from_jsonl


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


@pytest.mark.parametrize(
    ("query", "expected_question"),
    [
        ("How do I make a complaint?", "How do I make a complaint?"),
        ("do you do finance?", "What finance options are available?"),
    ],
)
def test_keyword_fallback_prefers_relevant_faq_questions(
    query: str, expected_question: str
) -> None:
    store = VectorStore()
    store._use_fallback = True
    for entry in load_faq_from_jsonl(FAQ_PATH):
        store.add(entry)

    results = store.search(query, top_k=1)

    assert results
    assert results[0][0].question == expected_question
