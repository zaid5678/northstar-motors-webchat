"""Choose, price and word at most one optional extra for a workshop booking (D-044).

Pure functions over the conversation's upsell state, the manager's catalogue and the platform's
live prices. The model supplies none of it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from .catalogue import Catalogue, Offer

PlatformPrices = Mapping[str, tuple[str, int | None]]
"""Platform service type id -> (name, price from, in pence; None when priced on request)."""

THRESHOLD = 1.5
"""Minimum relevance weight x priority. A natural pairing (weight 1) at priority 2 qualifies."""
MAX_OFFERS_PER_CONVERSATION = 1
"""A service advisor suggests one thing, once. A second offer starts to feel like selling."""

SERVICING = frozenset({"interim-service", "full-service", "service-and-mot"})
COVERS: Mapping[str, frozenset[str]] = {
    "service-and-mot": frozenset({"mot", "full-service", "interim-service"}),
    "full-service": frozenset({"interim-service"}),
}
PHRASES: Mapping[str, str] = {
    "mot": "an MOT",
    "interim-service": "an interim service",
    "full-service": "a full service",
    "service-and-mot": "a service and MOT",
    "diagnostic": "a diagnostic inspection",
    "brake-inspection": "a brake inspection",
    "tyre-fitting": "tyre fitting",
    "recall": "the recall work",
}


@dataclass(frozen=True)
class UpsellContext:
    base: str | None
    """The platform service type the customer is booking, once known."""
    vehicle: str | None = None
    offered: frozenset[str] = field(default_factory=frozenset)
    accepted: frozenset[str] = field(default_factory=frozenset)
    declined: frozenset[str] = field(default_factory=frozenset)
    already_done: frozenset[str] = field(default_factory=frozenset)
    """Services the customer says were done recently."""
    requested: frozenset[str] = field(default_factory=frozenset)
    """Services the customer has already asked for."""
    open_offer: str | None = None
    safety_concern: bool = False


@dataclass(frozen=True)
class Recommendation:
    offer: Offer
    base: str
    price_pence: int | None
    score: float
    text: str


def recommend(ctx: UpsellContext, catalogue: Catalogue, prices: PlatformPrices) -> Recommendation | None:
    if ctx.base is None or ctx.base not in prices or ctx.safety_concern:
        return None
    if ctx.declined or ctx.open_offer is not None:
        return None
    if len(ctx.offered | ctx.accepted) >= MAX_OFFERS_PER_CONVERSATION:
        return None
    blocked = _expand({ctx.base} | ctx.requested | ctx.already_done)
    serviced = bool(blocked & SERVICING)
    best: tuple[float, Offer, int | None] | None = None
    for offer in catalogue.offers:
        if not offer.enabled or offer.id in blocked:
            continue
        if offer.platform_service is not None:
            if offer.platform_service not in prices or offer.platform_service in blocked:
                continue
            if serviced and offer.platform_service in SERVICING:
                continue
            price = prices[offer.platform_service][1]
        else:
            price = offer.price_pence
        score = offer.weight_for(ctx.base) * offer.priority
        if score >= THRESHOLD and (best is None or score > best[0]):
            best = (score, offer, price)
    if best is None:
        return None
    score, offer, price = best
    return Recommendation(offer, ctx.base, price, score, _render(offer, ctx, prices, price))


def render_more(offer: Offer, price_pence: int | None) -> str:
    return (
        f"{offer.more_info} {_price_sentence(offer.name, price_pence)} It's entirely optional. "
        "Would you like me to add it to your booking request?"
    )


def price_breakdown(items: Iterable[tuple[str, int | None]]) -> str:
    """Itemised starting prices and a total. Never a discount the dealership hasn't published."""
    rows = list(items)
    if not rows:
        return ""
    if len(rows) == 1:
        name, pence = rows[0]
        if pence is None:
            return f"{_cap(name)} is priced on request; the service team will quote it for your car."
        return (
            f"{_cap(name)} is from {money(pence)}. This is a starting price; the service team confirms "
            "the final price for your car."
        )
    no_discount = "There's no combined discount."
    if any(p is None for _, p in rows):
        clauses = [
            f"{_mid(n)} is priced on request" if p is None else f"{_mid(n)} is from {money(p)}" for n, p in rows
        ]
        return (
            f"{_cap(_join(clauses, ' and '))}. The service team will quote the final price for your car. "
            f"{no_discount}"
        )
    parts = [f"{_mid(n)} from {money(p or 0)}" for n, p in rows]
    total = sum(p or 0 for _, p in rows)
    return (
        f"{_cap(_join(parts, ' plus '))} makes about {money(total)} in total. These are starting prices; "
        f"the service team confirms the final price for your car. {no_discount}"
    )


def money(pence: int) -> str:
    pounds, rest = divmod(pence, 100)
    return f"£{pounds:,}" if rest == 0 else f"£{pounds:,}.{rest:02d}"


def base_phrase(service: str, prices: PlatformPrices) -> str:
    if service in PHRASES:
        return PHRASES[service]
    name = _mid(prices[service][0]) if service in prices else "the work"
    return f"an {name}" if name[:1] in "aeiou" else f"a {name}"


def _render(offer: Offer, ctx: UpsellContext, prices: PlatformPrices, price: int | None) -> str:
    assert ctx.base is not None
    service = base_phrase(ctx.base, prices)
    vehicle = ctx.vehicle or "car"
    wording = offer.wording.format(offer=offer.phrase, description=offer.description, service=service)
    return (
        f"Of course, I can book {service} for your {vehicle}. {wording} It's optional. "
        f"{_price_sentence(offer.name, price)}"
    )


def _price_sentence(name: str, pence: int | None) -> str:
    if pence is None:
        return f"{_cap(name)} is priced on request; the service team will quote it."
    return f"{_cap(name)} is from {money(pence)}."


def _expand(services: set[str] | frozenset[str]) -> frozenset[str]:
    out = set(services)
    for s in services:
        out |= COVERS.get(s, frozenset())
    return frozenset(out)


def _mid(name: str) -> str:
    """A name as it reads mid-sentence: "Interim service" -> "interim service", "MOT" stays."""
    first = name.split(" ", 1)[0]
    return name if first.isupper() and len(first) > 1 else name[:1].lower() + name[1:]


def _cap(text: str) -> str:
    return text[:1].upper() + text[1:]


def _join(parts: list[str], last: str) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + last + parts[-1]
