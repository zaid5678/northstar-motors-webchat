"""The manager's sales report (D-042).

Only codes and stock names are recorded: a topic the code chose, an FAQ hit or miss, the make and
model of cars the platform returned, and workflow kinds and stages. Never message text, contact
details, registrations, or the session cookie, which is stored as `ops.session_tag`.
"""

from __future__ import annotations

import html
from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import datetime, time, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from . import ops
from .persistence.stats import StatsTable
from .workflows.types import DEPARTMENTS, WorkflowKind

UK = ZoneInfo("Europe/London")
# The platform's usual sales hours (Monday is 0). Bank holidays are not known here (LIMITATIONS).
SALES_HOURS: dict[int, tuple[time, time]] = {
    **{day: (time(9), time(18)) for day in range(5)},
    5: (time(9), time(17)),
}
BUYING_TOPICS = frozenset(
    {
        "vehicle_search",
        "vehicle_status",
        "compare_vehicles",
        "new_car_offers",
        "test_drive",
        "part_exchange",
        "sales_enquiry",
        "vehicle_interest",
    }
)
LEAD_KINDS = frozenset(
    {
        WorkflowKind.TEST_DRIVE,
        WorkflowKind.SALES_ENQUIRY,
        WorkflowKind.PART_EXCHANGE,
        WorkflowKind.VEHICLE_INTEREST,
        WorkflowKind.CALLBACK,
        WorkflowKind.MESSAGE,
    }
)
WORKSHOP_KINDS = frozenset(
    {WorkflowKind.WORKSHOP_CREATE, WorkflowKind.WORKSHOP_AMEND, WorkflowKind.WORKSHOP_CANCEL}
)
WITH_DEPARTMENT = frozenset({WorkflowKind.CALLBACK, WorkflowKind.MESSAGE})
KNOWN_DEPARTMENTS = DEPARTMENTS | {"general"}
TOP_MODELS = 10

Stage = Literal["started", "sent", "failed"]
Faq = Literal["hit", "miss"]


def _stored(at: datetime) -> datetime:
    return at.astimezone(timezone.utc).replace(tzinfo=None)


def outside_sales_hours(at: datetime) -> bool:
    local = (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone(UK)
    hours = SALES_HOURS.get(local.weekday())
    return hours is None or not hours[0] <= local.time() < hours[1]


class SalesReport(BaseModel):
    since: datetime
    until: datetime
    chats: int
    buying_chats: int
    out_of_hours_chats: int
    leads: dict[str, int]
    workshop: dict[str, int]
    unfinished: dict[str, int]
    failed_sends: int
    top_models: list[tuple[str, int]]
    faq_answered: int
    faq_unanswered: int

    @property
    def leads_total(self) -> int:
        return sum(self.leads.values())


class SalesStats:
    def __init__(self, table: StatsTable) -> None:
        self._table = table

    def record_turn(
        self,
        session_id: str,
        at: datetime,
        *,
        topic: str | None,
        faq: Faq | None,
        models: Sequence[str],
    ) -> None:
        tag = ops.session_tag(session_id)
        rows = [
            {"at": _stored(at), "session": tag, "event": "turn", "name": topic, "detail": faq}
        ]
        rows += [
            {"at": _stored(at), "session": tag, "event": "shown", "name": model[:80], "detail": None}
            for model in dict.fromkeys(models)
        ]
        self._write(rows)

    def record_workflow(
        self,
        session_id: str,
        at: datetime,
        *,
        kind: WorkflowKind,
        stage: Stage,
        department: str | None = None,
    ) -> None:
        keep = department if kind in WITH_DEPARTMENT and department in KNOWN_DEPARTMENTS else None
        self._write(
            [
                {
                    "at": _stored(at),
                    "session": ops.session_tag(session_id),
                    "event": stage,
                    "name": kind.value,
                    "detail": keep,
                }
            ]
        )

    def _write(self, rows: list[dict[str, object]]) -> None:
        """Counting must never break a customer's chat, so a failure is logged and dropped."""
        try:
            self._table.add(rows)
        except Exception as error:
            ops.warn("stats_failed", error=type(error).__name__)

    def report(self, *, since: datetime, until: datetime) -> SalesReport:
        rows = self._table.between(_stored(since), _stored(until))

        first_turn: dict[str, datetime] = {}
        buying: set[str] = set()
        shown: set[tuple[str, str]] = set()
        started: dict[str, set[str]] = defaultdict(set)
        sent: dict[str, set[str]] = defaultdict(set)
        leads: Counter[str] = Counter()
        workshop: Counter[str] = Counter()
        faq: Counter[str] = Counter()
        failed = 0
        for row in rows:
            if row["event"] == "turn":
                first_turn.setdefault(row["session"], row["at"])
                if row["name"] in BUYING_TOPICS:
                    buying.add(row["session"])
                if row["detail"]:
                    faq[row["detail"]] += 1
            elif row["event"] == "shown" and row["name"]:
                shown.add((row["session"], row["name"]))
            elif row["event"] == "started" and row["name"]:
                started[row["name"]].add(row["session"])
            elif row["event"] == "sent" and row["name"]:
                sent[row["name"]].add(row["session"])
                kind = WorkflowKind(row["name"])
                if kind in LEAD_KINDS:
                    leads[f"{row['name']}:{row['detail']}" if row["detail"] else row["name"]] += 1
                elif kind in WORKSHOP_KINDS:
                    workshop[row["name"]] += 1
            elif row["event"] == "failed":
                failed += 1

        unfinished = {
            kind: len(sessions - sent[kind])
            for kind, sessions in started.items()
            if WorkflowKind(kind) in LEAD_KINDS | WORKSHOP_KINDS and sessions - sent[kind]
        }
        models = Counter(model for _, model in shown)
        return SalesReport(
            since=since,
            until=until,
            chats=len(first_turn),
            buying_chats=len(buying),
            out_of_hours_chats=sum(outside_sales_hours(at) for at in first_turn.values()),
            leads=dict(leads),
            workshop=dict(workshop),
            unfinished=unfinished,
            failed_sends=failed,
            top_models=sorted(models.items(), key=lambda item: (-item[1], item[0]))[:TOP_MODELS],
            faq_answered=faq["hit"],
            faq_unanswered=faq["miss"],
        )


LABELS = {
    "test_drive": "Test drive requests",
    "sales_enquiry": "Sales enquiries",
    "part_exchange": "Part-exchange estimates",
    "vehicle_interest": "Interest in reserved cars",
    "callback": "Callback requests",
    "message": "Messages left",
    "workshop_create": "Service bookings",
    "workshop_amend": "Booking changes",
    "workshop_cancel": "Booking cancellations",
}


def _label(key: str) -> str:
    kind, _, department = key.partition(":")
    label = LABELS.get(kind, kind)
    return f"{label} ({department})" if department else label


def _percent(part: int, whole: int) -> str:
    return f"{round(100 * part / whole)}%" if whole else "–"


def render(report: SalesReport, days: int) -> str:
    """Plain server-rendered HTML. Every value is escaped, including stock names."""

    def rows(items: Sequence[tuple[str, int | str]]) -> str:
        if not items:
            return '<tr><td colspan="2" class="none">None</td></tr>'
        return "".join(
            f"<tr><td>{html.escape(name)}</td><td>{html.escape(str(value))}</td></tr>"
            for name, value in items
        )

    def labelled(counts: dict[str, int]) -> list[tuple[str, int | str]]:
        return [(_label(key), value) for key, value in sorted(counts.items(), key=lambda i: -i[1])]

    asked = report.faq_answered + report.faq_unanswered
    funnel: list[tuple[str, int | str]] = [
        ("Chats", report.chats),
        ("Buying conversations", f"{report.buying_chats} ({_percent(report.buying_chats, report.chats)})"),
        ("Leads sent", f"{report.leads_total} ({_percent(report.leads_total, report.chats)} of chats)"),
        ("Started a form but didn't send", sum(report.unfinished.values())),
        ("Sends that failed", report.failed_sends),
        (
            "Chats outside sales hours",
            f"{report.out_of_hours_chats} ({_percent(report.out_of_hours_chats, report.chats)})",
        ),
        ("General questions answered from FAQ", f"{report.faq_answered} of {asked}"),
    ]
    choices = " · ".join(
        f'<a href="?days={n}"{" aria-current=page" if n == days else ""}>{n} days</a>'
        for n in (7, 30, 90)
    )
    period = f"{report.since:%d %b %Y} – {report.until:%d %b %Y}"
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Northstar chat – sales report</title>
<style>
body{{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}}
h1{{font-size:1.5rem;margin-bottom:.25rem}} h2{{font-size:1.1rem;margin-top:2rem}}
table{{border-collapse:collapse;width:100%}} td{{padding:.4rem .5rem;border-bottom:1px solid #ddd}}
td:last-child{{text-align:right;font-variant-numeric:tabular-nums}} .none{{color:#666}}
nav a{{margin-right:.25rem}} [aria-current]{{font-weight:600}} .note{{color:#555;font-size:.9rem}}
</style></head><body>
<h1>Northstar chat – sales report</h1>
<p>{html.escape(period)} (UTC) · {choices}</p>
<h2>Funnel</h2><table>{rows(funnel)}</table>
<h2>Leads sent</h2><table>{rows(labelled(report.leads))}</table>
<h2>Forms started but not sent</h2><table>{rows(labelled(report.unfinished))}</table>
<h2>Most shown cars (chats)</h2><table>{rows(list(report.top_models))}</table>
<h2>Workshop</h2><table>{rows(labelled(report.workshop))}</table>
<p class="note">Anonymous counts only: no names, contact details or messages are recorded.
Sales hours are Mon–Fri 9–6 and Sat 9–5, UK time, ignoring bank holidays.
Counts start from when this report was installed.</p>
</body></html>"""
