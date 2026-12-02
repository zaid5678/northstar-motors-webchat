from __future__ import annotations

import json
from pathlib import Path

import pytest

from northstar_webchat.rag import store
from northstar_webchat.rag.store import FAQEntry, FAQ_PATH, load_faq_from_jsonl, search_faq


@pytest.fixture(scope="module")
def corpus() -> list[FAQEntry]:
    return load_faq_from_jsonl(FAQ_PATH)


def test_keyword_search_requires_relevant_query_coverage() -> None:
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

    results = search_faq([finance, service], "do you do finance?")

    assert results and results[0][0] is finance
    assert search_faq([finance, service], "is the service free?") == []


@pytest.mark.parametrize(
    ("query", "expected_question"),
    [
        # Exact and near-exact questions.
        ("How do I make a complaint?", "How do I make a complaint?"),
        ("do you do finance?", "What finance options are available?"),
        ("do you take part exchange?", "What is part-exchange and how does it work?"),
        ("is there a guarantee on used cars?", "What warranty comes with used cars?"),
        ("do you deliver?", "Can a car be delivered to another dealership?"),
        # Paraphrases that keyword matching missed before D-041.
        ("I want to complain", "How do I make a complaint?"),
        ("I want to make a complaint", "How do I make a complaint?"),
        ("can I pay monthly?", "What finance options are available?"),
        ("can I trade in my car?", "What is part-exchange and how does it work?"),
        ("what warranty do I get?", "What warranty comes with used cars?"),
        ("do you sell electric cars?", "Do you have electric or hybrid vehicles?"),
        ("what time do you open?", "What are your opening hours?"),
    ],
)
def test_real_faq_corpus_matches_customer_phrasing(
    corpus: list[FAQEntry], query: str, expected_question: str
) -> None:
    results = search_faq(corpus, query, top_k=1)

    assert results, f"no FAQ match for {query!r}"
    assert results[0][0].question == expected_question


@pytest.mark.parametrize(
    "query",
    [
        "weather today?",
        "can I return the car?",
        "what documents do I need to bring?",
        "is the service free?",
        "I want a car",
        "hello",
        # Brand words must not match the "BMW Value Service" keyword phrase on their own.
        "tell me about the BMW X5",
        "do you sell BMWs?",
    ],
)
def test_real_faq_corpus_rejects_unrelated_questions(
    corpus: list[FAQEntry], query: str
) -> None:
    assert search_faq(corpus, query, top_k=1) == []


def test_retrieval_reads_the_reviewed_jsonl_source(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Editing faq.jsonl must change what customers get; no cache can shadow it."""
    source = tmp_path / "faq.jsonl"
    source.write_text(
        json.dumps(
            {
                "question": "Do you sell sailing boats?",
                "answer": "No, only cars.",
                "category": "general",
                "keywords": ["boat", "sailing"],
            }
        )
        + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(store, "FAQ_PATH", source)
    store.clear_faq_cache()
    try:
        results = store.retrieve_faq("sailing boats?", top_k=1)
    finally:
        store.clear_faq_cache()

    assert [entry.answer for entry, _ in results] == ["No, only cars."]


def test_no_vector_cache_ships_with_the_package() -> None:
    assert not (FAQ_PATH.parent / "faq_vectors.pkl").exists()
