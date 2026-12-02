"""The manager's catalogue of optional extras (D-044).

Every word and price a customer sees in an offer comes from here or from the platform, never from
the model. Validation keeps the manager's wording honest: only known placeholders, and no pressure.
"""

from __future__ import annotations

import json
import re
import string
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, NonNegativeInt, field_validator, model_validator

DEFAULT_PATH = Path(__file__).resolve().parent.parent / "data" / "upsell_catalogue.json"
PLACEHOLDERS = frozenset({"offer", "description", "service"})
DEFAULT_WORDING = "While it's with us, we could also do {offer} ({description}) in the same visit, so you'd only make one trip."

# Phrases that turn an optional extra into pressure or a scare. Safety advice is code-written
# elsewhere (scenario G); an offer template is never the place for it.
PRESSURE = re.compile(
    r"\b(must|urgent(ly)?|necessary|essential|required|mandatory|hurry|limited[- ]time|"
    r"last chance|only today|act now|don'?t miss|dangerous|unsafe)\b",
    re.IGNORECASE,
)


class Trigger(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    service: str = Field(min_length=1, max_length=40)
    """A platform service type id, such as `mot`."""
    weight: float = Field(ge=0, le=1)
    """How relevant the offer is to that service: 1 is a natural pairing."""


class Offer(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")
    name: str = Field(min_length=1, max_length=60)
    phrase: str = Field(min_length=1, max_length=70)
    """The name as it reads mid-sentence, with its article: "an interim service"."""
    description: str = Field(min_length=1, max_length=120)
    more_info: str = Field(min_length=1, max_length=600)
    platform_service: str | None = None
    """Price this offer from the platform's live service type of this id."""
    price_pence: NonNegativeInt | None = None
    """An indicative price for extras the platform does not sell."""
    triggers: list[Trigger] = Field(min_length=1, max_length=10)
    priority: int = Field(ge=1, le=5)
    enabled: bool = True
    wording: str = Field(default=DEFAULT_WORDING, min_length=1, max_length=300)

    @field_validator("wording", "description", "more_info", "name", "phrase")
    @classmethod
    def _no_pressure(cls, value: str) -> str:
        found = PRESSURE.search(value)
        if found:
            raise ValueError(f'"{found.group(0)}" pressures the customer; offers must stay optional')
        return value

    @field_validator("wording")
    @classmethod
    def _known_placeholders(cls, value: str) -> str:
        try:
            fields = [name for _, name, _, _ in string.Formatter().parse(value) if name is not None]
        except ValueError as e:
            raise ValueError(f"wording has a broken placeholder: {e}") from None
        unknown = sorted(set(fields) - PLACEHOLDERS)
        if unknown:
            allowed = ", ".join("{" + p + "}" for p in sorted(PLACEHOLDERS))
            raise ValueError(f"unknown placeholder {{{unknown[0]}}}; use only {allowed}")
        return value

    @model_validator(mode="after")
    def _one_price_source(self) -> Offer:
        if (self.platform_service is None) == (self.price_pence is None):
            raise ValueError("give either a platform service or an indicative price, not both")
        return self

    def weight_for(self, service: str) -> float:
        return max((t.weight for t in self.triggers if t.service == service), default=0.0)


class Catalogue(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    offers: list[Offer] = Field(max_length=50)

    @field_validator("offers")
    @classmethod
    def _unique_ids(cls, offers: list[Offer]) -> list[Offer]:
        seen: set[str] = set()
        for offer in offers:
            if offer.id in seen:
                raise ValueError(f"offer id {offer.id!r} is used twice")
            seen.add(offer.id)
        return offers

    def get(self, offer_id: str) -> Offer | None:
        return next((o for o in self.offers if o.id == offer_id), None)


@lru_cache(maxsize=1)
def default_catalogue() -> Catalogue:
    return Catalogue.model_validate(json.loads(DEFAULT_PATH.read_text(encoding="utf-8")))
