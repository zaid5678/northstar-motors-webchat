"""Every sentence the chat says about an offer, written by code (D-044)."""

from __future__ import annotations

from .catalogue import Offer
from .engine import _mid, money, price_breakdown

LABELS = {"accept": "Add to my booking", "more": "Tell me more", "decline": "No thanks"}
SAFETY = (
    "I'm sorry to hear that. It could be a safety issue, so please avoid driving the car if you "
    "can until it's been checked. I can book an inspection for you. If you're unsure whether it's "
    "safe to drive, call the service team at your nearest site."
)
SAFETY_BRAKES = (
    "I'm sorry to hear that. A problem with the brakes can be a safety issue, so please avoid "
    "driving the car if you can until it's been checked. I can book a brake inspection for you. If "
    "you're unsure whether it's safe to drive, call the service team at your nearest site."
)
CLOSED = (
    "That booking request has already been sent or closed, so I can't add to it now. You can "
    "mention it to the service team when they confirm your booking."
)
GONE = "That choice is no longer available."


def price_label(pence: int | None) -> str:
    return "Price on request" if pence is None else f"from {money(pence)}"


def note_line(offer: Offer, pence: int | None) -> str:
    price = "price on request" if pence is None else f"from {money(pence)}, indicative"
    return f"Customer would also like: {offer.name} ({price}). To be confirmed by the service team."


def with_note(existing: str | None, line: str) -> str:
    if not existing:
        return line
    return existing if line in existing else f"{existing}\n{line}"


def next_step(base_name: str, has_time: bool) -> str:
    if has_time:
        return "Please check the details below."
    return f"Now, which site and time suits you for the {_mid(base_name)}?"


def accepted(offer: Offer, base_name: str, has_time: bool) -> str:
    return (
        f"Done. I've noted that you'd like {offer.phrase} too. The service team will confirm it with "
        f"you; it isn't booked until they do. {next_step(base_name, has_time)}"
    )


def declined(base_name: str, has_time: bool) -> str:
    return f"No problem, just the {_mid(base_name)} then. {next_step(base_name, has_time)}"


def priced(offer: Offer, offer_pence: int | None, base_name: str, base_pence: int | None) -> str:
    breakdown = price_breakdown([(base_name, base_pence), (offer.name, offer_pence)])
    return f"{breakdown} Shall I add the {_mid(offer.name)} to your {_mid(base_name)} booking request?"
