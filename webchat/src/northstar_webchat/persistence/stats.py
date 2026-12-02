"""Storage for the sales report's anonymous counts (D-042). The counting lives in `analytics`."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import Engine, insert, select

from .tables import sales_stats


class StatsTable:
    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    def add(self, rows: Sequence[dict[str, Any]]) -> None:
        with self._engine.begin() as connection:
            connection.execute(insert(sales_stats), list(rows))

    def between(self, since: datetime, until: datetime) -> list[dict[str, Any]]:
        """Rows with `since <= at < until`, oldest first. Times are naive UTC, as stored."""
        with self._engine.begin() as connection:
            rows = connection.execute(
                select(sales_stats)
                .where(sales_stats.c.at >= since, sales_stats.c.at < until)
                .order_by(sales_stats.c.at, sales_stats.c.id)
            ).mappings()
            return [dict(row) for row in rows]
