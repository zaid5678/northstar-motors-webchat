"""One customer turn. The LLM appears twice, and the turn still works if it never answers.

Lookups, buttons, forms, and confirmations do not depend on the model. If it is down, free text gets
an honest message and buttons (D-006), and anything already in progress carries on.
"""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Awaitable, Callable, Sequence
from contextvars import ContextVar
from datetime import datetime, timezone

from pydantic import BaseModel

from .. import ops
from ..dealership import outcomes as o
from ..dealership.client import DealershipClient
from ..dealership.models import (
    Dealership,
    Department,
    OpeningHours,
    Vehicle,
    VehicleSearch,
)
from ..llm.interpret import interpret
from ..llm.types import (
    MAX_SHOWN,
    WORKFLOW_INTENTS,
    Intent,
    Interpretation,
    InterpretationSource,
    LLMClient,
)
from ..persistence.upsell import UpsellTable
from ..upsell import replies as offers
from ..upsell.catalogue import Catalogue, default_catalogue
from ..upsell.engine import PHRASES, PlatformPrices, UpsellContext, price_breakdown, recommend, render_more
from ..upsell.signals import safety_concern
from ..upsell.state import UpsellState
from ..workflows.types import DEFINITIONS, EDITABLE_PHASES, Source, WorkflowKind
from ..writes.present import View
from ..writes.service import Proposal, WriteService
from .compose import Composed, TextSource, compose
from .grounding import Facts, facts_from, pounds
from .notices import NoticeBook, notices_for
from ..llm.rag_answer import find_faq_entry
from ..rag.store import FAQEntry, resembles_question

PLATFORM_DOWN = "We can't reach the dealership system right now. Please try again shortly."
FINANCE_WITHHELD = "We can't show finance offers right now. Please try again shortly."
DEGRADED = "I'm having trouble understanding messages right now. These options still work:"
NOT_UNDERSTOOD = "I didn't quite catch that. Here's what I can help with:"
GREETING = "I can help you find a car, book a test drive or service, or contact a dealership."
NO_CAR = (
    "I can check a specific car from its page on our website. Open the car you're interested in "
    "and ask me there, or browse our cars below."
)
NO_STOCK = "I couldn't find any cars matching that. Try changing what you're looking for."
NO_OFFERS = "There are no published offers for that right now."
BUSY = "I'm still working on your last message. Please wait a moment."
NO_COMPARE = (
    "I can compare cars I've already shown you. Search for some cars first, then ask me to "
    "compare them."
)
# Only a press of the button starts these (D-030). A misread "thanks" must never lead to a card that
# cancels or moves a real booking.
OFFERED = {
    WorkflowKind.WORKSHOP_CANCEL: "Do you want to cancel a workshop booking? Press the button to start.",
    WorkflowKind.WORKSHOP_AMEND: "Do you want to change a workshop booking? Press the button to start.",
}
MAX_LISTED = MAX_SHOWN
MAX_QUEUED_TURNS = 3
DEPARTMENTS: tuple[Department, ...] = ("sales", "service", "parts")


class Action(BaseModel):
    id: str
    label: str


class VehicleCard(BaseModel):
    id: str
    title: str
    price: str
    availability: str
    url: str
    image: str | None


class OfferCard(BaseModel):
    """An optional extra, chosen, priced, and worded by code (D-044)."""

    id: str
    name: str
    description: str
    price: str


class TurnReply(BaseModel):
    text: str
    source: TextSource
    notices: list[str] = []
    actions: list[Action] = []
    view: View | None = None
    degraded: bool = False
    vehicles: list[VehicleCard] = []
    offer: OfferCard | None = None


LOOKUPS = (
    Action(id="find_stock", label="Browse cars"),
    Action(id="opening_hours", label="Opening hours"),
    Action(id="new_car_offers", label="New car offers"),
)
WORKFLOW_BUTTONS = (
    Action(id=WorkflowKind.TEST_DRIVE.value, label="Book a test drive"),
    Action(id=WorkflowKind.WORKSHOP_CREATE.value, label="Book a service"),
    Action(id=WorkflowKind.WORKSHOP_AMEND.value, label="Change a booking"),
    Action(id=WorkflowKind.WORKSHOP_CANCEL.value, label="Cancel a booking"),
    Action(id=WorkflowKind.BOOKING_RETRIEVAL.value, label="Check my booking"),
    Action(id=WorkflowKind.PART_EXCHANGE.value, label="Part-exchange estimate"),
    Action(id=WorkflowKind.SALES_ENQUIRY.value, label="Make an enquiry"),
    Action(id=WorkflowKind.VEHICLE_INTEREST.value, label="Register interest"),
    Action(id=WorkflowKind.CALLBACK.value, label="Request a callback"),
    Action(id=WorkflowKind.MESSAGE.value, label="Leave a message"),
)
MENU = [*LOOKUPS, *WORKFLOW_BUTTONS]
BUTTON_WORKFLOWS = {action.id: WorkflowKind(action.id) for action in WORKFLOW_BUTTONS}
# D-046: the button that does what an answered information question was about.
RELATED: dict[Intent, tuple[str, ...]] = {
    Intent.VEHICLE_SEARCH: ("find_stock",),
    Intent.OPENING_HOURS: ("opening_hours",),
    Intent.NEW_CAR_OFFERS: ("new_car_offers",),
    **{Intent(kind.value): (kind.value,) for kind in WorkflowKind},
}
PRICE_WORDS = re.compile(r"\bhow much\b|\bpric|\bcost|\bquote|\bcharge|£", re.IGNORECASE)
SERVICE_WORDS = {
    "mot": r"\bmot\b",
    "interim-service": r"\binterim\b",
    "full-service": r"\bfull service\b",
    "service-and-mot": r"\bservice and (an )?mot\b",
    "diagnostic": r"\bdiagnos",
    "brake-inspection": r"\bbrake",
    "tyre-fitting": r"\btyre|\btire",
    "wheel-alignment": r"\balignment\b|\btracking\b",
    "brake-fluid-check": r"\bbrake fluid\b",
    "aircon-check": r"\bair ?con|\bair conditioning\b",
    "recall": r"\brecall\b",
}


def _price(vehicle: Vehicle) -> str:
    return "Price on request" if vehicle.price_pence is None else pounds(vehicle.price_pence)


def _title(vehicle: Vehicle) -> str:
    return f"{vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant}"


def _stock(outcome: o.StockSearched) -> list[Vehicle]:
    return [*outcome.available, *outcome.reserved, *outcome.sold, *outcome.price_on_request]


def _list_lines(vehicles: Sequence[Vehicle]) -> str:
    return "\n".join(
        f"{_title(item)}: {_price(item)} ({item.availability})" for item in vehicles[:MAX_LISTED]
    )


def _department_week(hours: OpeningHours, department: Department) -> str:
    groups: list[tuple[str, str, str]] = []
    for row in sorted(
        (item for item in hours.weekly if item.department == department),
        key=lambda item: item.day_of_week,
    ):
        state = "closed" if row.closed else f"{row.opens_at} to {row.closes_at}"
        day = row.day[:3]
        if groups and groups[-1][2] == state:
            groups[-1] = (groups[-1][0], day, state)
        else:
            groups.append((day, day, state))
    parts = [
        f"{first} {state}" if first == last else f"{first} to {last} {state}"
        for first, last, state in groups
    ]
    return f"{department.title()}: {'; '.join(parts)}"


def _address(site: Dealership) -> str:
    return f"{site.name}, {site.address_line}, {site.town} {site.postcode}"


def _site_hours(site: Dealership, hours: OpeningHours) -> str:
    lines = [f"{_address(site)}. Phone {site.phone}, email {site.email}."]
    lines += [_department_week(hours, department) for department in DEPARTMENTS]
    for day in sorted({item.date for item in hours.holiday_exceptions}):
        rows = [item for item in hours.holiday_exceptions if item.date == day]
        changes = [
            f"{item.department} closed"
            if item.closed
            else f"{item.department} {item.opens_at} to {item.closes_at}"
            for item in rows
        ]
        listed = {item.department for item in rows}
        changes += [f"{name}: no change listed" for name in DEPARTMENTS if name not in listed]
        when = f"{day.strftime('%A')} {day.day} {day.strftime('%B %Y')}"
        lines.append(f"{rows[0].label} on {when}: {', '.join(changes)}.")
    return "\n".join(lines)


def _comparison(vehicle: Vehicle) -> str:
    return "\n".join(
        (
            _title(vehicle),
            f"Price: {_price(vehicle)}",
            f"Mileage: {vehicle.mileage:,} miles",
            f"Fuel: {vehicle.fuel_type}",
            f"Gearbox: {vehicle.transmission}",
            f"Body: {vehicle.body_style}",
            f"Colour: {vehicle.colour}",
            f"At: {vehicle.dealership_name}",
            f"Status: {vehicle.availability}",
        )
    )


def _summaries(vehicles: Sequence[Vehicle]) -> list[str]:
    """Short on purpose: a local model reads about 20 tokens a second, and cards show the rest."""
    return [f"{_title(item)}, {_price(item)}, {item.availability}" for item in vehicles]


Progress = Callable[[str], Awaitable[None]]
PROGRESS: ContextVar[Progress | None] = ContextVar("progress", default=None)
# What the model made of this turn, for its log line. Kinds and names only, never the text.
READING: ContextVar[dict[str, str] | None] = ContextVar("reading", default=None)
# Make and model of the cars a turn showed, from the platform's stock, for the sales report (D-042).
SHOWN_MODELS: ContextVar[list[str] | None] = ContextVar("shown_models", default=None)
# Button presses counted as the topic they ask about. Unknown IDs are not recorded.
ACTION_TOPICS = {
    "find_stock": "vehicle_search",
    "opening_hours": "opening_hours",
    "new_car_offers": "new_car_offers",
    **{kind.value: kind.value for kind in WorkflowKind},
}


async def _say(stage: str) -> None:
    report = PROGRESS.get()
    if report is not None:
        await report(stage)


class _Queue:
    """One lock per session. Locks wake waiters in arrival order, and nothing is kept once idle."""

    def __init__(self) -> None:
        self.lock = asyncio.Lock()
        self.count = 0


class TurnEngine:
    def __init__(
        self,
        llm: LLMClient,
        client: DealershipClient,
        service: WriteService,
        *,
        site_url: str,
        asset_base: str = "",
        upsell: UpsellTable | None = None,
        catalogue: Callable[[], Catalogue] = default_catalogue,
    ) -> None:
        self.llm = llm
        self._client = client
        self._service = service
        self._site = site_url.rstrip("/")
        self._assets = asset_base.rstrip("/")
        self._notices = NoticeBook(client)
        self._queues: dict[str, _Queue] = {}
        self._upsell = upsell
        self._catalogue = catalogue

    @property
    def sessions_waiting(self) -> int:
        return len(self._queues)

    async def _in_order(
        self, session_id: str, run: Callable[[], Awaitable[TurnReply]]
    ) -> TurnReply:
        """Runs a session's turns one at a time (D-024). Single-process only. Confirmations do not
        come through here: they are already safe, and must not wait behind a slow model."""
        queue = self._queues.setdefault(session_id, _Queue())
        if queue.count > MAX_QUEUED_TURNS:
            self._service.store.note(
                session_id, "turn_busy", Source.SYSTEM, datetime.now(timezone.utc)
            )
            return await self._finish(session_id, BUSY, TextSource.TEMPLATE)
        queue.count += 1
        try:
            async with queue.lock:
                return await run()
        finally:
            queue.count -= 1
            if queue.count == 0:
                self._queues.pop(session_id, None)

    def _card(self, vehicle: Vehicle) -> VehicleCard:
        return VehicleCard(
            id=vehicle.id,
            title=_title(vehicle),
            price=_price(vehicle),
            availability=vehicle.availability,
            url=f"{self._site}/?vehicle={vehicle.id}",
            image=f"{self._assets}{vehicle.images[0]}" if vehicle.images else None,
        )

    def _remember(self, session_id: str, search: VehicleSearch, vehicles: Sequence[Vehicle]) -> None:
        """Stored in the order the cards are shown, so a position means the same car to both."""
        self._service.store.remember(
            session_id,
            {
                "search": search.model_dump(mode="json", exclude_none=True),
                "shown": [{"id": item.id, "title": _title(item)} for item in vehicles[:MAX_LISTED]],
            },
            datetime.now(timezone.utc),
        )

    def _shown(self, session_id: str) -> list[dict[str, str]]:
        memory = self._service.store.recall(session_id)
        return list(memory["shown"]) if memory else []

    async def _finish(
        self,
        session_id: str,
        text: str,
        source: TextSource,
        *,
        outcomes: Sequence[o.Outcome] = (),
        vehicles: Sequence[Vehicle] = (),
        actions: Sequence[Action] = (),
        degraded: bool = False,
    ) -> TurnReply:
        """The last step of every turn. Notices are added here, whatever the text came from."""
        if outcomes:
            self._service.store.note(
                session_id,
                "tool_call",
                Source.SYSTEM,
                datetime.now(timezone.utc),
                outcomes=[type(item).__name__ for item in outcomes],
            )
        view = await self._service.view(session_id)
        active = self._service.store.load(session_id).active
        notices = list(view.notices)
        for kind in notices_for(active, outcomes):
            notice = await self._notices.text(kind)
            if notice is not None:
                notices.append(notice)
        listed = SHOWN_MODELS.get()
        if listed is not None:
            listed.extend(f"{item.make} {item.model}" for item in vehicles[:MAX_LISTED])
        return TurnReply(
            text=text,
            source=source,
            notices=list(dict.fromkeys(notices)),
            actions=list(actions),
            view=view,
            degraded=degraded,
            vehicles=[self._card(item) for item in vehicles[:MAX_LISTED]],
        )

    async def _written(
        self,
        session_id: str,
        text: str,
        *,
        outcomes: Sequence[o.Outcome],
        data: dict[str, object],
        template: str,
        vehicles: Sequence[Vehicle] = (),
        facts: Facts | None = None,
    ) -> TurnReply:
        await _say("writing")
        composed: Composed = await compose(
            self.llm,
            facts=facts or facts_from(outcomes, site_url=self._site),
            data=data,
            template=template,
            customer_text=text,
        )
        self._service.store.note(
            session_id,
            "grounding",
            Source.SYSTEM,
            datetime.now(timezone.utc),
            result=composed.source.value,
            rejected=sorted({item.kind for item in composed.rejected}),
        )
        if composed.rejected:
            ops.warn(
                "grounding_rejected",
                session=ops.session_tag(session_id),
                kinds=sorted({item.kind for item in composed.rejected}),
                reply=composed.source.value,
            )
            self._service.store.note(
                session_id,
                "grounding_rejected",
                Source.SYSTEM,
                datetime.now(timezone.utc),
                kinds=sorted({item.kind for item in composed.rejected}),
            )
        return await self._finish(
            session_id, composed.text, composed.source, outcomes=outcomes, vehicles=vehicles
        )

    async def _menu(self, session_id: str, text: str, *, degraded: bool = False) -> TurnReply:
        return await self._finish(
            session_id, text, TextSource.TEMPLATE, actions=MENU, degraded=degraded
        )

    async def _in_workflow(self, session_id: str, view: View) -> TurnReply:
        text = view.message or "Let's get that sorted. Please fill in the details below."
        return await self._finish(session_id, text, TextSource.TEMPLATE)

    async def message(
        self,
        session_id: str,
        text: str,
        *,
        page_vehicle: str | None = None,
        progress: Progress | None = None,
    ) -> TurnReply:
        return await self._recorded(
            session_id,
            text,
            lambda: self._message(session_id, text, page_vehicle),
            progress,
            kind="message",
        )

    async def action(
        self, session_id: str, action_id: str, *, progress: Progress | None = None
    ) -> TurnReply:
        """A button press. No model is involved, so these all work in degraded mode."""
        label = next((item.label for item in MENU if item.id == action_id), None)
        if label is None:
            verb = action_id.split(":")[1] if action_id.startswith("upsell:") and action_id.count(":") == 2 else ""
            label = offers.LABELS.get(verb, action_id)
        return await self._recorded(
            session_id,
            label,
            lambda: self._action(session_id, action_id),
            progress,
            kind="action",
            action=action_id,
        )

    async def _recorded(
        self,
        session_id: str,
        text: str,
        run: Callable[[], Awaitable[TurnReply]],
        progress: Progress | None,
        *,
        kind: str,
        action: str | None = None,
    ) -> TurnReply:
        """Both sides of a turn are saved, so a refresh loses nothing. The reply is stored without
        its view, because a view can hold a confirmation token."""
        store = self._service.store
        store.add_message(session_id, "user", {"text": text}, datetime.now(timezone.utc))
        PROGRESS.set(progress)
        reading: dict[str, str] = {}
        READING.set(reading)
        models: list[str] = []
        SHOWN_MODELS.set(models)
        started = time.monotonic()

        async def hidden_first() -> TurnReply:
            # A new question puts any unfinished form aside. A turn about the task shows it again,
            # because every change to the task clears this (D-034).
            await self._service.hide_form(session_id)
            return await run()

        reply = await self._in_order(session_id, hidden_first)
        ops.log(
            "turn",
            session=ops.session_tag(session_id),
            kind=kind,
            action=action,
            intent=reading.get("intent"),
            interpretation=reading.get("interpretation"),
            reply=reply.source.value,
            degraded=reply.degraded,
            vehicles=len(reply.vehicles),
            workflow=reply.view.status if reply.view else None,
            ms=round((time.monotonic() - started) * 1000),
        )
        stats = self._service.stats
        if stats is not None:
            faq = reading.get("faq")
            stats.record_turn(
                session_id,
                datetime.now(timezone.utc),
                topic=reading.get("intent") or ACTION_TOPICS.get(action or ""),
                faq="hit" if faq == "hit" else "miss" if faq == "miss" else None,
                models=models,
            )
        store.add_message(
            session_id,
            "assistant",
            reply.model_dump(mode="json", exclude={"view"}),
            datetime.now(timezone.utc),
        )
        return reply

    async def _message(self, session_id: str, text: str, page_vehicle: str | None) -> TurnReply:
        await _say("understanding")
        handles = frozenset({"vehicle_1"}) if page_vehicle else frozenset()
        shown = self._shown(session_id)
        context = self._service.llm_context(session_id)
        if shown:
            # Positions and titles only. The model never sees an ID, so it cannot name another car.
            context["shown_cars"] = [f"{place}: {item['title']}" for place, item in enumerate(shown, 1)]
        state = self._upsell_state(session_id) if self._upsell is not None else None
        if state is not None and state.open_offer is not None:
            open_offer = self._catalogue().get(state.open_offer)
            if open_offer is not None:
                context["open_offer"] = {"name": open_offer.name, "with": state.open_base}
        result = await interpret(self.llm, text, context=context, handles=handles, shown=len(shown))
        noted = READING.get()
        if noted is not None:
            noted.update(
                intent=result.interpretation.intent.value, interpretation=result.source.value
            )
        if result.source is InterpretationSource.UNAVAILABLE:
            return await self._menu(session_id, DEGRADED, degraded=True)
        if result.source is InterpretationSource.FALLBACK:
            return await self._menu(session_id, NOT_UNDERSTOOD)
        if state is not None:
            return await self._advised(session_id, text, result.interpretation, page_vehicle, state)
        return await self._route(session_id, text, result.interpretation, page_vehicle)

    # Upselling (D-044). The model's reading is a signal; code decides, prices, and words.

    def _upsell_state(self, session_id: str) -> UpsellState:
        assert self._upsell is not None
        data = self._upsell.load(session_id)
        return UpsellState.model_validate(data) if data else UpsellState()

    def _save_upsell(self, session_id: str, state: UpsellState) -> None:
        assert self._upsell is not None
        self._upsell.save(session_id, state.model_dump(), datetime.now(timezone.utc))

    async def _prices(self) -> PlatformPrices | None:
        found = await self._client.list_service_types()
        if not isinstance(found, o.ServiceTypesListed):
            return None
        return {item.id: (item.name, item.price_from_pence) for item in found.service_types}

    async def _advised(
        self,
        session_id: str,
        text: str,
        reading: Interpretation,
        page_vehicle: str | None,
        state: UpsellState,
    ) -> TurnReply:
        known = set(PHRASES) | {item.id for item in self._catalogue().offers}
        if reading.own_vehicle and _named(reading.own_vehicle, text):
            state.vehicle = " ".join(reading.own_vehicle.split())
        state.already_done += [
            code for code in reading.already_done if code in known and code not in state.already_done
        ]
        seen = safety_concern(text)
        unsafe = reading.safety_concern or seen
        state.safety = state.safety or unsafe
        self._save_upsell(session_id, state)
        if state.open_offer is not None and reading.offer_reply is not None:
            return await self._offer_reply(session_id, reading.offer_reply, state, typed=text)
        if unsafe and not seen:
            # Only the model thought so. A matching reviewed answer, such as the recall one, fits
            # better; symptoms the code itself sees always get the safety advice (D-046).
            entry = find_faq_entry(text)
            if entry is not None:
                noted = READING.get()
                if noted is not None:
                    noted["faq"] = "hit"
                return await self._faq_answer(session_id, entry, reading.intent)
        if unsafe:
            advice = offers.SAFETY_BRAKES if "brake" in text.lower() else offers.SAFETY
            if reading.intent is Intent.WORKSHOP_CREATE:
                reply = await self._route(session_id, text, reading, page_vehicle)
                return reply.model_copy(update={"text": advice, "source": TextSource.TEMPLATE})
            button = next(item for item in WORKFLOW_BUTTONS if item.id == WorkflowKind.WORKSHOP_CREATE.value)
            return await self._finish(session_id, advice, TextSource.TEMPLATE, actions=[button])
        answered = await self._faq_first(session_id, text, reading, page_vehicle)
        if answered is not None:
            return answered
        if reading.price_for:
            priced = await self._price_list(session_id, text, reading.price_for)
            if priced is not None:
                return priced
        reply = await self._route(session_id, text, reading, page_vehicle)
        return await self._maybe_offer(session_id, reply, state)

    async def _maybe_offer(self, session_id: str, reply: TurnReply, state: UpsellState) -> TurnReply:
        active = self._service.store.load(session_id).active
        if active is None or active.kind is not WorkflowKind.WORKSHOP_CREATE:
            return reply
        if active.phase not in EDITABLE_PHASES or "service_type_id" not in active.slots:
            return reply
        prices = await self._prices()
        if prices is None:
            return reply
        context = UpsellContext(
            base=str(active.slots["service_type_id"].value),
            vehicle=state.vehicle,
            offered=frozenset(state.offered),
            accepted=frozenset(state.accepted),
            declined=frozenset(state.declined),
            already_done=frozenset(state.already_done),
            open_offer=state.open_offer,
            safety_concern=state.safety,
        )
        chosen = recommend(context, self._catalogue(), prices)
        if chosen is None:
            return reply
        state.offered.append(chosen.offer.id)
        state.open_offer = chosen.offer.id
        state.open_base = chosen.base
        state.open_price = chosen.price_pence
        self._save_upsell(session_id, state)
        return reply.model_copy(
            update={
                "text": chosen.text,
                "source": TextSource.TEMPLATE,
                "offer": self._offer_card(state),
                "actions": _offer_actions(chosen.offer.id),
            }
        )

    def _offer_card(self, state: UpsellState) -> OfferCard | None:
        offer = self._catalogue().get(state.open_offer or "")
        if offer is None:
            return None
        return OfferCard(
            id=offer.id,
            name=offer.name,
            description=offer.description,
            price=offers.price_label(state.open_price),
        )

    async def _offer_reply(
        self, session_id: str, verb: str, state: UpsellState, *, typed: str | None = None
    ) -> TurnReply:
        """`typed` is the customer's text when the model read their reply, None for a button."""
        offer = self._catalogue().get(state.open_offer or "")
        base = state.open_base
        if offer is None or base is None:
            state.open_offer = None
            self._save_upsell(session_id, state)
            return await self._finish(session_id, offers.GONE, TextSource.TEMPLATE)
        prices = await self._prices()
        if prices is None:
            return await self._menu(session_id, PLATFORM_DOWN)
        base_name, base_price = prices.get(base, (base, None))
        active = self._service.store.load(session_id).active
        open_booking = (
            active is not None
            and active.kind is WorkflowKind.WORKSHOP_CREATE
            and active.phase in EDITABLE_PHASES
        )
        if verb == "more":
            return await self._finish(
                session_id,
                render_more(offer, state.open_price),
                TextSource.TEMPLATE,
                actions=[a for a in _offer_actions(offer.id) if not a.id.startswith("upsell:more:")],
            )
        if verb == "price":
            text = offers.priced(offer, state.open_price, base_name, base_price)
            reply = await self._finish(
                session_id, text, TextSource.TEMPLATE, actions=_offer_actions(offer.id)
            )
            return reply.model_copy(update={"offer": self._offer_card(state)})
        state.open_offer = None
        if verb == "decline":
            state.declined.append(offer.id)
            self._save_upsell(session_id, state)
            has_time = active is not None and "slot_id" in active.slots
            return await self._finish(
                session_id, offers.declined(base_name, has_time), TextSource.TEMPLATE
            )
        if not open_booking:
            self._save_upsell(session_id, state)
            return await self._finish(session_id, offers.CLOSED, TextSource.TEMPLATE)
        assert active is not None
        current = active.slots.get("notes")
        value = offers.with_note(
            str(current.value) if current else None, offers.note_line(offer, state.open_price)
        )
        if typed is None:
            await self._service.fill(session_id, "notes", value)
        else:
            # Typed consent is the model's reading, so it goes through the model's channel and comes
            # back in the form for the customer to check before anything is sent.
            await self._service.propose(session_id, [Proposal(name="notes", value=value)], typed)
        state.accepted.append(offer.id)
        self._save_upsell(session_id, state)
        return await self._finish(
            session_id,
            offers.accepted(offer, base_name, "slot_id" in active.slots),
            TextSource.TEMPLATE,
        )

    async def _price_list(
        self, session_id: str, text: str, codes: Sequence[str]
    ) -> TurnReply | None:
        """Only for a real price question, and only for services the customer named (D-046)."""
        if not PRICE_WORDS.search(text):
            return None
        catalogue = self._catalogue()
        codes = [code for code in codes if _mentions(code, text, catalogue)]
        if not codes:
            return None
        prices = await self._prices()
        if prices is None:
            return None
        items: list[tuple[str, int | None]] = []
        for code in dict.fromkeys(codes):
            if code in prices:
                items.append(prices[code])
                continue
            extra = catalogue.get(code)
            if extra is None or not extra.enabled:
                continue
            if extra.platform_service is None:
                items.append((extra.name, extra.price_pence))
            elif extra.platform_service in prices:
                items.append((extra.name, prices[extra.platform_service][1]))
        if not items:
            return None
        return await self._finish(session_id, price_breakdown(items), TextSource.TEMPLATE)

    async def _route(
        self, session_id: str, text: str, reading: Interpretation, page_vehicle: str | None
    ) -> TurnReply:
        answered = await self._faq_first(session_id, text, reading, page_vehicle)
        if answered is not None:
            return answered
        intent = reading.intent
        if intent is not Intent.OTHER:
            await _say("checking")
        shown = self._shown(session_id)
        # interpret() has already refused a position past the cars shown.
        chosen = list(dict.fromkeys(shown[place - 1]["id"] for place in reading.vehicle_refs))
        if intent in WORKFLOW_INTENTS:
            return await self._start(session_id, text, reading, page_vehicle, chosen)
        if intent is Intent.VEHICLE_SEARCH:
            return await self._search(session_id, text, reading)
        if intent is Intent.COMPARE_VEHICLES:
            return await self._compare(session_id, chosen or [item["id"] for item in shown])
        if intent is Intent.VEHICLE_STATUS:
            vehicle = chosen[0] if chosen else page_vehicle
            if vehicle:
                return await self._status(session_id, text, vehicle)
            return await self._menu(session_id, NO_CAR)
        if intent is Intent.OPENING_HOURS:
            return await self._hours(session_id, reading.dealership)
        if intent is Intent.NEW_CAR_OFFERS:
            filters = reading.filters
            return await self._offers(session_id, text, filters.make if filters else None)
        if intent is Intent.SERVICE_TYPES:
            return await self._services(session_id, text)
        # Try RAG for general questions (OTHER intent)
        if intent is Intent.OTHER:
            return await self._answer_faq(session_id, text)
        # Deny by default (D-027): with no tool results there is nothing to check a reply against,
        # and a value check cannot catch a claim such as "no credit check". Code writes this one.
        return await self._menu(session_id, GREETING)

    async def _start(
        self,
        session_id: str,
        text: str,
        reading: Interpretation,
        page_vehicle: str | None,
        chosen: Sequence[str] = (),
    ) -> TurnReply:
        kind = WORKFLOW_INTENTS[reading.intent]
        store = self._service.store
        if kind in OFFERED:
            store.note(
                session_id, "workflow_offered", Source.LLM, datetime.now(timezone.utc),
                workflow=kind.value,
            )
            button = next(item for item in WORKFLOW_BUTTONS if item.id == kind.value)
            return await self._finish(
                session_id, OFFERED[kind], TextSource.TEMPLATE, actions=[button]
            )
        # The machine only accepts a start from the customer's channel. This note keeps the record
        # honest: the customer typed, and it was the model's reading of that text that chose this.
        store.note(
            session_id, "workflow_from_message", Source.LLM, datetime.now(timezone.utc),
            workflow=kind.value,
        )
        view = await self._service.start(session_id, kind)
        if page_vehicle:
            found = await self._client.get_vehicle(page_vehicle)
            if isinstance(found, o.VehicleFound):
                view = await self._service.page_value(session_id, "vehicle_id", page_vehicle)
        proposals = [Proposal(name=item.name, value=item.value) for item in reading.slots]
        if chosen and "vehicle_id" in DEFINITIONS[kind].slot_names:
            # A car from the list, through the model's channel, so the customer still confirms it.
            proposals.append(Proposal(name="vehicle_id", value=chosen[0]))
        if proposals:
            view = await self._service.propose(session_id, proposals, text)
        return await self._in_workflow(session_id, view)

    async def _search(self, session_id: str, text: str, reading: Interpretation) -> TurnReply:
        search = self._search_for(session_id, reading)
        budget = None if search.max_price_pence is None else search.max_price_pence // 100
        return await self._stock_reply(session_id, text, search, budget)

    def _search_for(self, session_id: str, reading: Interpretation) -> VehicleSearch:
        filters = reading.filters
        changes: dict[str, object] = {}
        if filters:
            changes = {
                name: value
                for name in ("q", "make", "fuel_type", "body_style", "transmission")
                if (value := getattr(filters, name)) is not None
            }
            if filters.max_price_pounds is not None:
                changes["max_price_pence"] = filters.max_price_pounds * 100
        if reading.dealership:
            changes["dealership_id"] = f"northstar-{reading.dealership}"
        memory = self._service.store.recall(session_id) if reading.refine else None
        base = VehicleSearch.model_validate(memory["search"]) if memory else VehicleSearch()
        # Validated again, so a stored search and the model's changes are both checked here.
        return VehicleSearch.model_validate({**base.model_dump(), **changes})

    async def _stock_reply(
        self, session_id: str, text: str, search: VehicleSearch, budget: int | None
    ) -> TurnReply:
        found = await self._client.search_stock(search)
        if not isinstance(found, o.StockSearched):
            return await self._menu(session_id, PLATFORM_DOWN)
        vehicles = _stock(found)
        self._remember(session_id, search, vehicles)
        facts = facts_from([found], site_url=self._site)
        if budget is not None:
            facts.prices.add(budget * 100)  # The filter holds it, so repeating it is safe.
        if not vehicles:
            # Nothing to describe, so the model would only be inventing.
            return await self._finish(session_id, NO_STOCK, TextSource.TEMPLATE, outcomes=[found])
        template = f"I found {len(vehicles)} matching cars:\n{_list_lines(vehicles)}"
        data: dict[str, object] = {
            "total_matches": len(vehicles),
            "shown_on_cards": _summaries(vehicles[:MAX_LISTED]),
        }
        return await self._written(
            session_id,
            text,
            outcomes=[found],
            data=data,
            template=template,
            vehicles=vehicles,
            facts=facts,
        )

    async def _status(self, session_id: str, text: str, vehicle_id: str) -> TurnReply:
        status = await self._client.get_vehicle_status(vehicle_id)
        found = await self._client.get_vehicle(vehicle_id)
        if not isinstance(status, o.VehicleStatus) or not isinstance(found, o.VehicleFound):
            return await self._menu(session_id, PLATFORM_DOWN)
        template = f"{_title(found.vehicle)} is currently {status.availability}."
        data: dict[str, object] = {
            "vehicle": _summaries([found.vehicle])[0],
            "can_book_test_drive": status.can_book_test_drive,
            "can_register_interest": status.can_register_interest,
        }
        return await self._written(
            session_id,
            text,
            outcomes=[status, found],
            data=data,
            template=template,
            vehicles=[found.vehicle],
        )

    async def _compare(self, session_id: str, vehicle_ids: Sequence[str]) -> TurnReply:
        """Written by code from a live read of each car. A comparison is all facts, so there is
        nothing for the model to add, and plenty for it to get wrong."""
        if len(vehicle_ids) < 2:
            return await self._finish(session_id, NO_COMPARE, TextSource.TEMPLATE)
        found = [await self._client.get_vehicle(item) for item in vehicle_ids]
        if not all(isinstance(item, o.VehicleFound) for item in found):
            return await self._menu(session_id, PLATFORM_DOWN)
        vehicles = [item.vehicle for item in found if isinstance(item, o.VehicleFound)]
        return await self._finish(
            session_id,
            "\n\n".join(_comparison(item) for item in vehicles),
            TextSource.TEMPLATE,
            outcomes=found,
            vehicles=vehicles,
        )

    async def _hours_lines(self, town: str | None) -> list[str] | None:
        """Hours are always written by code (CLAUDE.md). A real model mixed up departments."""
        sites = await self._client.list_dealerships()
        if not isinstance(sites, o.DealershipsListed):
            return None
        lines: list[str] = []
        for site in sites.dealerships:
            if town and site.town.casefold() != town:
                continue
            found = await self._client.get_opening_hours(site.id)
            if not isinstance(found, o.OpeningHoursFound):
                return None
            lines.append(_site_hours(site, found.hours))
        return lines

    async def _hours(self, session_id: str, town: str | None) -> TurnReply:
        lines = await self._hours_lines(town)
        if lines is None:
            return await self._menu(session_id, PLATFORM_DOWN)
        return await self._finish(session_id, "\n\n".join(lines), TextSource.TEMPLATE)

    async def _offers(self, session_id: str, text: str, make: str | None) -> TurnReply:
        found = await self._client.list_offers(make=make)
        if not isinstance(found, o.OffersListed):
            return await self._menu(session_id, PLATFORM_DOWN)
        # A finance figure must never appear without its notice.
        for kind in notices_for(None, [found]):
            if await self._notices.text(kind) is None:
                return await self._finish(session_id, FINANCE_WITHHELD, TextSource.TEMPLATE)
        lines = [
            f"{item.title}: {pounds(item.monthly_price_pence)} a month, "
            f"{pounds(item.upfront_payment_pence)} upfront, {item.term_months} months, "
            f"{item.product_type}."
            for item in found.offers
        ]
        if not lines:
            return await self._finish(session_id, NO_OFFERS, TextSource.TEMPLATE, outcomes=[found])
        template = "\n".join(lines)
        data: dict[str, object] = {"offers": lines}
        return await self._written(
            session_id, text, outcomes=[found], data=data, template=template
        )

    async def _services(self, session_id: str, text: str) -> TurnReply:
        found = await self._client.list_service_types()
        sites = await self._client.list_workshop_locations()
        if not isinstance(found, o.ServiceTypesListed) or not isinstance(
            sites, o.WorkshopLocationsListed
        ):
            return await self._menu(session_id, PLATFORM_DOWN)
        lines = [
            f"{item.name}: "
            + ("price on request" if item.price_from_pence is None else f"from {pounds(item.price_from_pence)}")
            for item in found.service_types
        ]
        # Addresses are written by code after the reply, like hours, so they cannot be garbled.
        workshops = "Our workshops:\n" + "\n".join(_address(site) for site in sites.locations)
        data: dict[str, object] = {"services": lines}
        reply = await self._written(
            session_id, text, outcomes=[found], data=data, template="\n".join(lines)
        )
        return reply.model_copy(update={"text": f"{reply.text}\n\n{workshops}"})

    async def _action(self, session_id: str, action_id: str) -> TurnReply:
        if action_id.startswith("upsell:"):
            return await self._offer_button(session_id, action_id)
        if action_id in BUTTON_WORKFLOWS:
            view = await self._service.start(session_id, BUTTON_WORKFLOWS[action_id])
            return await self._in_workflow(session_id, view)
        if action_id == "find_stock":
            search = VehicleSearch(sort="newest")
            found = await self._client.search_stock(search)
            if not isinstance(found, o.StockSearched):
                return await self._menu(session_id, PLATFORM_DOWN)
            vehicles = _stock(found)
            self._remember(session_id, search, vehicles)
            return await self._finish(
                session_id,
                f"Here are some of our {len(vehicles)} cars:\n{_list_lines(vehicles)}",
                TextSource.TEMPLATE,
                outcomes=[found],
                vehicles=vehicles,
            )
        if action_id == "opening_hours":
            return await self._hours(session_id, None)
        if action_id == "new_car_offers":
            return await self._finance_button(session_id)
        return await self._menu(session_id, GREETING)

    async def _offer_button(self, session_id: str, action_id: str) -> TurnReply:
        """Checked against this conversation's open offer, so a stale or forged id does nothing."""
        parts = action_id.split(":")
        if self._upsell is None or len(parts) != 3 or parts[1] not in offers.LABELS:
            return await self._finish(session_id, offers.GONE, TextSource.TEMPLATE)
        state = self._upsell_state(session_id)
        if state.open_offer is None or state.open_offer != parts[2]:
            return await self._finish(session_id, offers.GONE, TextSource.TEMPLATE)
        return await self._offer_reply(session_id, parts[1], state)

    async def _finance_button(self, session_id: str) -> TurnReply:
        found = await self._client.list_offers()
        if not isinstance(found, o.OffersListed):
            return await self._menu(session_id, PLATFORM_DOWN)
        for kind in notices_for(None, [found]):
            if await self._notices.text(kind) is None:
                return await self._finish(session_id, FINANCE_WITHHELD, TextSource.TEMPLATE)
        lines = [
            f"{item.title}: {pounds(item.monthly_price_pence)} a month."
            for item in found.offers
        ]
        return await self._finish(
            session_id, "\n".join(lines), TextSource.TEMPLATE, outcomes=[found]
        )

    async def _answer_faq(self, session_id: str, text: str) -> TurnReply:
        """Return a reviewed FAQ answer verbatim, without model-written factual claims."""
        entry = find_faq_entry(text)
        noted = READING.get()
        if noted is not None:
            noted["faq"] = "hit" if entry else "miss"
        if entry:
            return await self._faq_answer(session_id, entry, Intent.OTHER)
        return await self._menu(session_id, GREETING)

    async def _faq_first(
        self, session_id: str, text: str, reading: Interpretation, page_vehicle: str | None
    ) -> TurnReply | None:
        """A reviewed answer wins for an information question, or a general one about a lookup, even
        when the model also names a task. "How do I book a test drive?" is answered, with a button
        to start one. A specific lookup, such as Bolton's hours, stays live (D-046)."""
        intent = reading.intent
        if intent is Intent.OTHER:
            return None
        general = _general_lookup(reading, page_vehicle)
        if not (reading.asks_info or general):
            return None
        if _named_price_question(text):
            return None  # "How much is an MOT?" wants the live price, not the MOT timing answer.
        entry = find_faq_entry(text)
        if entry is None:
            return None
        if not reading.asks_info and not resembles_question(text, entry):
            return None
        noted = READING.get()
        if noted is not None:
            noted["faq"] = "hit"
        if intent is Intent.VEHICLE_SEARCH:
            # The reviewed answer, with the real cars it talks about underneath.
            found = await self._client.search_stock(self._search_for(session_id, reading))
            if isinstance(found, o.StockSearched) and _stock(found):
                vehicles = _stock(found)
                self._remember(session_id, self._search_for(session_id, reading), vehicles)
                reply = await self._finish(
                    session_id, entry.answer, TextSource.TEMPLATE, outcomes=[found], vehicles=vehicles
                )
                return reply.model_copy(update={"actions": _related(entry, intent)})
        return await self._faq_answer(session_id, entry, intent)

    async def _faq_answer(self, session_id: str, entry: FAQEntry, intent: Intent) -> TurnReply:
        return await self._finish(
            session_id, entry.answer, TextSource.TEMPLATE, actions=_related(entry, intent)
        )



def _offer_actions(offer_id: str) -> list[Action]:
    return [Action(id=f"upsell:{verb}:{offer_id}", label=label) for verb, label in offers.LABELS.items()]


def _named(vehicle: str, text: str) -> bool:
    """The customer's own car is repeated only if they wrote it, so the model cannot invent one."""
    words = " ".join(vehicle.casefold().split())
    return bool(words) and words in " ".join(text.casefold().split())


def _mentions(code: str, text: str, catalogue: Catalogue) -> bool:
    """A price is given only for a service the customer named, so the model cannot add one."""
    pattern = SERVICE_WORDS.get(code)
    if pattern is not None:
        return re.search(pattern, text, re.IGNORECASE) is not None
    extra = catalogue.get(code)
    return extra is not None and extra.name.casefold() in text.casefold()


def _general_lookup(reading: Interpretation, page_vehicle: str | None) -> bool:
    """A lookup or offered task with nothing specific in it, which a reviewed answer covers."""
    intent = reading.intent
    filters = reading.filters
    if intent in (Intent.SERVICE_TYPES, Intent.WORKSHOP_AMEND, Intent.WORKSHOP_CANCEL, Intent.VEHICLE_SEARCH):
        return True
    if intent is Intent.OPENING_HOURS:
        return reading.dealership is None
    if intent is Intent.NEW_CAR_OFFERS:
        return not (filters and filters.make)
    if intent is Intent.VEHICLE_STATUS:
        return not reading.vehicle_refs and page_vehicle is None
    return False


def _related(entry: FAQEntry, intent: Intent) -> list[Action]:
    wanted = [*entry.actions, *RELATED.get(intent, ())]
    return [action for name in dict.fromkeys(wanted) for action in MENU if action.id == name]


def _named_price_question(text: str) -> bool:
    return PRICE_WORDS.search(text) is not None and any(
        re.search(pattern, text, re.IGNORECASE) for pattern in SERVICE_WORDS.values()
    )
