"""What a conversation has said and been offered so far (D-044)."""

from __future__ import annotations

from pydantic import BaseModel


class UpsellState(BaseModel):
    vehicle: str | None = None
    """The make and model the customer named, checked against their own words."""
    offered: list[str] = []
    accepted: list[str] = []
    declined: list[str] = []
    already_done: list[str] = []
    open_offer: str | None = None
    open_base: str | None = None
    open_price: int | None = None
    safety: bool = False
