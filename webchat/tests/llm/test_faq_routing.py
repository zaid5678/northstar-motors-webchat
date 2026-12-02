"""Every reviewed FAQ answer is reachable, whatever task the model thinks the question is about (D-046).

Live testing showed 13 of the 19 FAQ questions opening a form or a lookup instead of their reviewed
answer, because the model read "How do I book a test drive?" as a request to book one. The model
now says whether a message asks for information; code then prefers the reviewed answer.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from northstar_webchat.dealership import DealershipClient
from northstar_webchat.llm.scripted import ScriptedLLM
from northstar_webchat.persistence.store import Store
from northstar_webchat.persistence.upsell import UpsellTable
from northstar_webchat.rag.store import FAQ_PATH, load_faq_from_jsonl
from northstar_webchat.turns.compose import TextSource
from northstar_webchat.turns.engine import TurnEngine
from northstar_webchat.writes.service import WriteService

from ..writes.conftest import (  # noqa: F401  (fixtures)
    clean_platform,
    client,
    db_url,
    faults,
    platform,
    service,
    store,
)

SITE = "http://localhost:4173"
ENTRIES = load_faq_from_jsonl(FAQ_PATH)
# What the real model read each FAQ question as, in the failing live run (2 Dec 2026).
MISREAD = {
    "How does the online reserve work?": "sales_enquiry",
    "Can I get a service price for my car?": "service_types",
    "How far in advance can I book an MOT?": "workshop_create",
    "Do you offer Motability schemes?": "sales_enquiry",
    "What are your opening hours?": "opening_hours",
    "How do I book a test drive?": "test_drive",
    "How do I book a service or MOT?": "workshop_create",
    "Can I change or cancel my workshop booking?": "workshop_amend",
    "What is part-exchange and how does it work?": "part_exchange",
    "How do I contact a dealership?": "opening_hours",
    "Are there any new car offers?": "new_car_offers",
    "What warranty comes with used cars?": "sales_enquiry",
    "Do you have electric or hybrid vehicles?": "vehicle_search",
    "Can I check if a specific car is still for sale?": "vehicle_status",
    "What finance options are available?": "sales_enquiry",
}


def reading(**fields: Any) -> str:
    return json.dumps(fields)


def engine(script: list[str], client: DealershipClient, service: WriteService, store: Store, *, upsell: bool) -> TurnEngine:  # noqa: F811
    return TurnEngine(
        ScriptedLLM(script),
        client,
        service,
        site_url=SITE,
        upsell=UpsellTable(store.engine) if upsell else None,
    )


def test_every_faq_question_is_covered_here() -> None:
    assert len(ENTRIES) == 19
    unmapped = {e.question for e in ENTRIES} - set(MISREAD)
    # The rest were already read as "other", which has always gone to the FAQ.
    assert unmapped == {
        "Can a car be delivered to another dealership?",
        "I had a recall letter but can't find it.",
        "You took my deposit and won't refund it.",
        "How do I make a complaint?",
    }


@pytest.mark.parametrize("upsell", [False, True], ids=["plain", "with-upsell"])
@pytest.mark.parametrize("entry", ENTRIES, ids=[e.question for e in ENTRIES])
async def test_every_faq_gets_its_reviewed_answer(
    entry: Any, upsell: bool, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
) -> None:
    intent = MISREAD.get(entry.question, "other")
    script = reading(intent=intent, asks_info=True)
    reply = await engine([script], client, service, store, upsell=upsell).message("s1", entry.question)
    assert reply.text == entry.answer
    assert reply.source is TextSource.TEMPLATE
    assert store.load("s1").active is None, "an information question must not open a form"
    assert reply.offer is None


@pytest.mark.parametrize(
    ("intent", "button"),
    [
        ("test_drive", "Book a test drive"),
        ("workshop_create", "Book a service"),
        ("part_exchange", "Part-exchange estimate"),
        ("opening_hours", "Opening hours"),
        ("new_car_offers", "New car offers"),
        ("vehicle_search", "Browse cars"),
        ("workshop_amend", "Change a booking"),
    ],
)
async def test_the_answer_offers_the_task_as_a_button(
    intent: str, button: str, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
) -> None:
    question = {
        "test_drive": "How do I book a test drive?",
        "workshop_create": "How do I book a service or MOT?",
        "part_exchange": "What is part-exchange and how does it work?",
        "opening_hours": "What are your opening hours?",
        "new_car_offers": "Are there any new car offers?",
        "vehicle_search": "Do you have electric or hybrid vehicles?",
        "workshop_amend": "Can I change or cancel my workshop booking?",
    }[intent]
    reply = await engine([reading(intent=intent, asks_info=True)], client, service, store, upsell=True).message(
        "s1", question
    )
    assert button in [a.label for a in reply.actions]


async def test_the_complaint_button_is_kept(
    client: DealershipClient, service: WriteService, store: Store  # noqa: F811
) -> None:
    reply = await engine([reading(intent="other")], client, service, store, upsell=True).message(
        "s1", "How do I make a complaint?"
    )
    assert [a.label for a in reply.actions] == ["Leave a message"]


class TestRequestsStillDoTheTask:
    async def test_book_a_test_drive_opens_the_form(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        await engine([reading(intent="test_drive")], client, service, store, upsell=True).message(
            "s1", "Book a test drive"
        )
        assert store.load("s1").active is not None

    async def test_a_booking_request_still_gets_its_offer(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="workshop_create", slots=[{"name": "service_type_id", "value": "mot"}])
        reply = await engine([script], client, service, store, upsell=True).message("s1", "Can I book an MOT?")
        assert reply.offer is not None

    async def test_an_information_question_with_no_faq_carries_on_as_before(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="opening_hours", dealership="bolton", asks_info=True)
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "When does Bolton shut on Sundays?"
        )
        assert "Bolton" in reply.text

    async def test_safety_comes_before_the_faq(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="workshop_create", asks_info=True)
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "How do I book a service? My brakes are grinding"
        )
        assert "avoid driving" in reply.text


class TestPriceQuestionsMustBeReal:
    """The model flagged price_for on "How far in advance can I book an MOT?" and the customer got
    a price instead of the answer. Code now checks the words are there."""

    async def test_no_price_words_means_no_price_reply(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="workshop_create", price_for=["mot"])
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "When should I get my MOT done?"
        )
        assert "£54.99" not in reply.text

    async def test_a_service_the_customer_never_named_is_not_priced(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="service_types", price_for=["mot", "interim-service"])
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "How much is an MOT?"
        )
        assert reply.text.startswith("MOT is from £54.99.")
        assert "interim" not in reply.text.lower()


# The real model did not set asks_info for these, so the reviewed answer must win without it.
GENERIC_LOOKUPS = {
    "Can I get a service price for my car?": reading(intent="service_types"),
    "What are your opening hours?": reading(intent="opening_hours"),
    "Can I change or cancel my workshop booking?": reading(intent="workshop_amend"),
    "Are there any new car offers?": reading(intent="new_car_offers"),
    "Can I check if a specific car is still for sale?": reading(intent="vehicle_status"),
    "How do I contact a dealership?": reading(intent="opening_hours"),
}


@pytest.mark.parametrize("question", list(GENERIC_LOOKUPS))
async def test_a_general_lookup_question_gets_the_reviewed_answer_without_the_flag(
    question: str, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
) -> None:
    entry = next(e for e in ENTRIES if e.question == question)
    reply = await engine([GENERIC_LOOKUPS[question]], client, service, store, upsell=True).message(
        "s1", question
    )
    assert reply.text == entry.answer
    assert store.load("s1").active is None


async def test_the_ev_question_gets_the_reviewed_answer_and_the_real_cars(
    client: DealershipClient, service: WriteService, store: Store  # noqa: F811
) -> None:
    question = "Do you have electric or hybrid vehicles?"
    entry = next(e for e in ENTRIES if e.question == question)
    script = reading(intent="vehicle_search", filters={"fuel_type": "Electric"})
    reply = await engine([script], client, service, store, upsell=True).message("s1", question)
    assert reply.text == entry.answer
    assert reply.vehicles, "the live cars are still shown"


class TestSpecificLookupsStayLive:
    async def test_hours_for_a_named_town(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="opening_hours", dealership="bolton")
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "What are your opening hours in Bolton?"
        )
        assert reply.text.startswith("Northstar Bolton")

    async def test_offers_for_a_named_make(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="new_car_offers", filters={"make": "Kia"})
        llm_reply = "Here are our Kia offers."
        reply = await engine([script, llm_reply], client, service, store, upsell=True).message(
            "s1", "Are there any new Kia offers?"
        )
        entry = next(e for e in ENTRIES if e.question == "Are there any new car offers?")
        assert reply.text != entry.answer


class TestSafetyAndTheFAQ:
    async def test_a_model_only_safety_flag_gives_way_to_a_matching_answer(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        question = "I had a recall letter but can't find it."
        entry = next(e for e in ENTRIES if e.question == question)
        script = reading(intent="other", safety_concern=True)
        chat = engine([script, BOOK_MOT], client, service, store, upsell=True)
        reply = await chat.message("s1", question)
        assert reply.text == entry.answer
        later = await chat.message("s1", "I'd like to book an MOT")
        assert later.offer is None, "the flag still stops any offer later"

    async def test_symptoms_the_code_sees_always_come_first(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="other", asks_info=True)
        reply = await engine([script], client, service, store, upsell=True).message(
            "s1", "There's smoke coming from the bonnet, how do I make a complaint?"
        )
        assert "avoid driving" in reply.text


BOOK_MOT = reading(intent="workshop_create", slots=[{"name": "service_type_id", "value": "mot"}])
