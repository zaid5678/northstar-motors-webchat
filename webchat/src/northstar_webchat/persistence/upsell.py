"""Storage for each conversation's upsell state (D-044). The rules live in `upsell`."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import Engine, insert, select

from .tables import upsell_state


class UpsellTable:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def load(self, session_id: str) -> dict[str, Any] | None:
        with self._engine.begin() as connection:
            data = connection.scalar(
                select(upsell_state.c.data).where(upsell_state.c.session_id == session_id)
            )
        return None if data is None else dict(json.loads(data))

    def save(self, session_id: str, data: dict[str, Any], at: datetime) -> None:
        with self._engine.begin() as connection:
            connection.execute(upsell_state.delete().where(upsell_state.c.session_id == session_id))
            connection.execute(
                insert(upsell_state).values(session_id=session_id, data=json.dumps(data), at=at)
            )
