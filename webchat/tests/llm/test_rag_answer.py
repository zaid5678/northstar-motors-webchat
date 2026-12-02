from __future__ import annotations

import json
import re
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
        # Paraphrases from the live test sheet that missed before D-046.
        ("Can I put a deposit down online to hold a car?", "How does the online reserve work?"),
        ("How early can I get my MOT done?", "How far in advance can I book an MOT?"),
        ("Can you move a car to my nearest branch?", "Can a car be delivered to another dealership?"),
        ("How do I get hold of someone?", "How do I contact a dealership?"),
        ("Can I speak to a person?", "How do I contact a dealership?"),
        ("Do you sell EVs?", "Do you have electric or hybrid vehicles?"),
        ("Is this car still available?", "Can I check if a specific car is still for sale?"),
        ("Can I move my service appointment?", "Can I change or cancel my workshop booking?"),
        ("Can I reschedule my MOT?", "Can I change or cancel my workshop booking?"),
        ("When are you open?", "What are your opening hours?"),
        ("Do you have any deals on new cars?", "Are there any new car offers?"),
        ("How much will my service cost?", "Can I get a service price for my car?"),
        ("How do I test drive a car?", "How do I book a test drive?"),
        ("I've lost my recall letter", "I had a recall letter but can't find it."),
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
        # Brand words on their own must not match any entry.
        "tell me about the BMW X5",
        "do you sell BMWs?",
        # Requests and questions about a named car belong to live lookups, not the FAQ.
        "Is the BMW X5 still available?",
        "hold on a second",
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


# D-047: the reviewed answers were copied from another dealer's transcripts and carried its names,
# phone numbers, prices, and procedures. Northstar's answers must only state what Northstar does.
FOREIGN = re.compile(
    r"Larkfield|Thistlewick|Hazelbrook|Pebblecombe|Brindlecote|Quillhollow|Value Service|Geely|"
    r"£99|Ombudsman|72 hours|\b0\d{9,10}\b",
    re.IGNORECASE,
)


@pytest.mark.parametrize("entry", load_faq_from_jsonl(FAQ_PATH), ids=lambda e: e.question)
def test_answers_only_describe_northstar(entry: FAQEntry) -> None:
    assert not FOREIGN.search(entry.answer), FOREIGN.search(entry.answer)


@pytest.mark.parametrize("entry", load_faq_from_jsonl(FAQ_PATH), ids=lambda e: e.question)
def test_every_button_an_answer_mentions_comes_with_it(entry: FAQEntry) -> None:
    from northstar_webchat.turns.engine import MENU

    labels = {action.id: action.label for action in MENU}
    assert all(name in labels for name in entry.actions), entry.actions
    offered = {labels[name] for name in entry.actions}
    mentioned = {label for label in labels.values() if label in entry.answer}
    assert mentioned <= offered, f"mentions {mentioned - offered} without the button"


def test_the_status_answer_does_not_promise_a_registration_lookup() -> None:
    entry = next(e for e in load_faq_from_jsonl(FAQ_PATH) if "still for sale" in e.question)
    assert "registration" not in entry.answer.lower()
