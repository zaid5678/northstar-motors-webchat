"""Upsell offers in real chat turns, against the real platform (D-044).

The model only reads the customer's words into fields. Code chooses the offer, writes every
sentence, prices it from the platform, and adds the note. Nothing is sent before the customer
confirms the booking.
"""

from __future__ import annotations

import json
from typing import Any

from northstar_webchat.dealership import DealershipClient
from northstar_webchat.llm.scripted import ScriptedLLM
from northstar_webchat.persistence.store import Store
from northstar_webchat.persistence.upsell import UpsellTable
from northstar_webchat.turns.compose import TextSource
from northstar_webchat.turns.engine import TurnEngine
from northstar_webchat.workflows.types import Provenance, WorkflowKind
from northstar_webchat.writes.service import WriteService

from ..writes.conftest import CONTACT, first_workshop_slot, token_of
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
FIRST = "Hi, I'd like to book an MOT for my Ford Focus."
OFFER_TEXT = (
    "Of course, I can book an MOT for your Ford Focus. While it's with us, we could also do an "
    "interim service (oil and filter change and general checks) in the same visit, so you'd only "
    "make one trip. It's optional. Interim service is from £189."
)
PRICE_TEXT = (
    "MOT from £54.99 plus interim service from £189 makes about £243.99 in total. These are "
    "starting prices; the service team confirms the final price for your car. There's no combined "
    "discount. Shall I add the interim service to your MOT booking request?"
)
ACCEPTED_TEXT = (
    "Done. I've noted that you'd like an interim service too. The service team will confirm it "
    "with you; it isn't booked until they do. Now, which site and time suits you for the MOT?"
)
DECLINED_TEXT = "No problem, just the MOT then. Now, which site and time suits you for the MOT?"
NOTE = (
    "Customer would also like: Interim service (from £189, indicative). "
    "To be confirmed by the service team."
)


def reading(**fields: Any) -> str:
    return json.dumps(fields)


BOOK_MOT = reading(
    intent="workshop_create",
    slots=[{"name": "service_type_id", "value": "mot"}],
    own_vehicle="Ford Focus",
)


def chat(script: list[str], client: DealershipClient, service: WriteService, store: Store) -> TurnEngine:  # noqa: F811
    return TurnEngine(
        ScriptedLLM(script), client, service, site_url=SITE, upsell=UpsellTable(store.engine)
    )


def notes(store: Store, session: str = "s1") -> Any:  # noqa: F811
    active = store.load(session).active
    assert active is not None
    return active.slots.get("notes")


class TestTheTargetConversation:
    """The user's example, improved: real prices, an honest note, the car remembered."""

    async def test_offer_price_and_acceptance(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat(
            [BOOK_MOT, reading(intent="other", offer_reply="price"), reading(intent="other", offer_reply="accept")],
            client, service, store,
        )
        first = await engine.message("s1", FIRST)
        assert first.text == OFFER_TEXT
        assert first.source is TextSource.TEMPLATE
        assert first.offer is not None
        assert (first.offer.id, first.offer.name, first.offer.price) == (
            "interim-service", "Interim service", "from £189",
        )
        assert [(a.id, a.label) for a in first.actions] == [
            ("upsell:accept:interim-service", "Add to my booking"),
            ("upsell:more:interim-service", "Tell me more"),
            ("upsell:decline:interim-service", "No thanks"),
        ]
        assert first.view is not None and first.view.status == "collecting"

        price = await engine.message("s1", "How much would that cost?")
        assert price.text == PRICE_TEXT
        assert [a.id for a in price.actions][0] == "upsell:accept:interim-service"

        accepted = await engine.message("s1", "Yes please.")
        assert accepted.text == ACCEPTED_TEXT
        assert accepted.offer is None and accepted.actions == []
        assert notes(store).value == NOTE
        # Typed consent is the model's reading, so it comes back in the form for the customer to check.
        assert notes(store).provenance is Provenance.INFERRED
        assert store.write_requests("s1") == []

    async def test_the_note_reaches_the_booking_only_after_confirmation(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        await engine.action("s1", "upsell:accept:interim-service")
        assert notes(store).provenance is Provenance.USER
        slot = await first_workshop_slot(client)
        values = {
            "dealership_id": "northstar-manchester",
            "slot_id": slot.id,
            "registration": "AB12 CDE",
            "mileage": 1000,
            **CONTACT,
        }
        view = None
        for name, value in values.items():
            view = await service.fill("s1", name, value)
        assert view is not None and view.status == "confirming"
        assert view.block is not None
        assert ("Notes", NOTE) in [(row.label, row.value) for row in view.block.rows]
        assert store.write_requests("s1") == []
        done = await service.confirm("s1", token_of(view))
        assert done.status == "completed"
        [sent] = store.write_requests("s1")
        assert json.loads(store.write_request(sent["key"]))["notes"] == NOTE


class TestButtons:
    async def test_accept_by_button_adds_the_note_on_the_customer_channel(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        reply = await engine.action("s1", "upsell:accept:interim-service")
        assert reply.text == ACCEPTED_TEXT
        assert notes(store).value == NOTE
        assert notes(store).provenance is Provenance.USER

    async def test_accept_keeps_notes_the_customer_already_wrote(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        await service.fill("s1", "notes", "Please call before starting work.")
        await engine.action("s1", "upsell:accept:interim-service")
        assert notes(store).value == f"Please call before starting work.\n{NOTE}"

    async def test_tell_me_more_is_code_written_and_keeps_the_buttons(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        reply = await engine.action("s1", "upsell:more:interim-service")
        assert reply.text.startswith("An interim service is a lighter service")
        assert "£189" in reply.text
        assert [a.id for a in reply.actions] == [
            "upsell:accept:interim-service", "upsell:decline:interim-service",
        ]
        assert notes(store) is None

    async def test_decline_by_button_is_respected_and_never_repeated(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT, BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        reply = await engine.action("s1", "upsell:decline:interim-service")
        assert reply.text == DECLINED_TEXT
        assert notes(store) is None
        again = await engine.message("s1", "I'd like to book an MOT")
        assert again.offer is None
        assert not any(a.id.startswith("upsell:") for a in again.actions)

    async def test_a_second_press_after_deciding_does_nothing_more(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        await engine.action("s1", "upsell:decline:interim-service")
        reply = await engine.action("s1", "upsell:accept:interim-service")
        assert notes(store) is None
        assert reply.offer is None

    async def test_unknown_or_unoffered_ids_are_refused(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT], client, service, store)
        await engine.message("s1", FIRST)
        for bad in ("upsell:accept:wheel-alignment", "upsell:accept:nope", "upsell:steal:interim-service"):
            reply = await engine.action("s1", bad)
            assert notes(store) is None
            assert reply.offer is None


class TestScenarios:
    async def test_b_decline_by_text(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([BOOK_MOT, reading(intent="other", offer_reply="decline")], client, service, store)
        await engine.message("s1", FIRST)
        reply = await engine.message("s1", "No thanks, I only want the MOT.")
        assert reply.text == DECLINED_TEXT
        assert notes(store) is None

    async def test_c_recent_service_means_no_offer(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(
            intent="workshop_create",
            slots=[{"name": "service_type_id", "value": "mot"}],
            already_done=["full-service"],
        )
        reply = await chat([script], client, service, store).message(
            "s1", "I need an MOT. I had a full service last week."
        )
        assert reply.offer is None
        assert "interim" not in reply.text.lower()
        assert store.load("s1").active is not None

    async def test_d_tyres_get_the_alignment_check(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="workshop_create", slots=[{"name": "service_type_id", "value": "tyre-fitting"}])
        reply = await chat([script], client, service, store).message("s1", "I need two new tyres.")
        assert reply.offer is not None and reply.offer.id == "wheel-alignment"
        assert reply.offer.price == "from £35"

    async def test_e_unrelated_questions_never_upsell(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="opening_hours", dealership="bolton")
        reply = await chat([script], client, service, store).message("s1", "What time do you close?")
        assert reply.offer is None
        assert not any(a.id.startswith("upsell:") for a in reply.actions)

    async def test_f_price_question_without_an_offer(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="service_types", price_for=["mot", "interim-service"])
        reply = await chat([script], client, service, store).message(
            "s1", "How much is the MOT and interim service together?"
        )
        assert reply.text == (
            "MOT from £54.99 plus interim service from £189 makes about £243.99 in total. These are "
            "starting prices; the service team confirms the final price for your car. There's no "
            "combined discount."
        )
        assert reply.source is TextSource.TEMPLATE

    async def test_g_safety_comes_first_even_if_the_model_misses_it(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(
            intent="workshop_create", slots=[{"name": "service_type_id", "value": "brake-inspection"}]
        )
        reply = await chat([script], client, service, store).message(
            "s1", "My brakes are making a grinding noise."
        )
        assert reply.offer is None
        assert "avoid driving" in reply.text
        assert "brake inspection" in reply.text
        assert store.load("s1").active is not None

    async def test_g_the_models_safety_flag_is_honoured_too(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(intent="other", safety_concern=True)
        reply = await chat([script], client, service, store).message("s1", "the car feels really odd")
        assert "avoid driving" in reply.text
        assert [a.id for a in reply.actions] == [WorkflowKind.WORKSHOP_CREATE.value]

    async def test_g_after_a_safety_concern_no_offer_follows(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = chat([reading(intent="other", safety_concern=True), BOOK_MOT], client, service, store)
        await engine.message("s1", "the car feels really odd")
        reply = await engine.message("s1", FIRST)
        assert reply.offer is None


class TestTheModelCannotInvent:
    async def test_a_vehicle_the_customer_never_named_is_dropped(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        script = reading(
            intent="workshop_create",
            slots=[{"name": "service_type_id", "value": "mot"}],
            own_vehicle="Porsche 911",
        )
        reply = await chat([script], client, service, store).message("s1", "Book me an MOT please")
        assert reply.text.startswith("Of course, I can book an MOT for your car.")

    async def test_an_offer_reply_without_an_open_offer_does_nothing(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        reply = await chat([reading(intent="other", offer_reply="accept")], client, service, store).message(
            "s1", "yes please"
        )
        assert reply.offer is None
        assert store.load("s1").active is None

    async def test_without_upsell_configured_turns_are_unchanged(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        engine = TurnEngine(ScriptedLLM([BOOK_MOT]), client, service, site_url=SITE)
        reply = await engine.message("s1", FIRST)
        assert reply.offer is None
        assert "interim" not in reply.text.lower()

    async def test_the_open_offer_is_in_the_models_context(
        self, client: DealershipClient, service: WriteService, store: Store  # noqa: F811
    ) -> None:
        llm = ScriptedLLM([BOOK_MOT, reading(intent="other")])
        engine = TurnEngine(llm, client, service, site_url=SITE, upsell=UpsellTable(store.engine))
        await engine.message("s1", FIRST)
        await engine.message("s1", "hmm")
        prompt = llm.calls[1][-1].content
        assert '"open_offer"' in prompt and "Interim service" in prompt
