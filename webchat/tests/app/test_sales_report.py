"""The manager's sales report (D-042): anonymous counts only, behind a server-side key."""

from __future__ import annotations

import base64
import io
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from northstar_webchat import ops
from northstar_webchat.analytics import SalesStats
from northstar_webchat.dealership import DealershipClient
from northstar_webchat.llm.scripted import ScriptedLLM
from northstar_webchat.main import SettingsError, create_from_env
from northstar_webchat.persistence.stats import StatsTable
from northstar_webchat.persistence.store import Store
from northstar_webchat.persistence.tables import sales_stats
from northstar_webchat.turns.engine import TurnEngine
from northstar_webchat.workflows.types import WorkflowKind
from northstar_webchat.writes.api import COOKIE, create_app
from northstar_webchat.writes.service import WriteService

from ..writes.conftest import CONTACT, ready_callback, ready_test_drive, token_of
from ..writes.conftest import (  # noqa: F401  (fixtures)
    clean_platform,
    client,
    db_url,
    faults,
    platform,
    store,
)

UTC = timezone.utc
# Tuesday 2026-12-08, 10:00 in London (GMT in winter): inside usual sales hours.
OPEN = datetime(2026, 12, 8, 10, 0, tzinfo=UTC)
SINCE = datetime(2026, 12, 7, tzinfo=UTC)
UNTIL = datetime(2026, 12, 14, tzinfo=UTC)
KEY = "manager-report-key-0123456789"
ORIGIN = "http://localhost:4173"
SEARCH = json.dumps({"intent": "vehicle_search", "filters": {"fuel_type": "Hybrid"}})
OTHER = json.dumps({"intent": "other"})


@pytest.fixture
def stats(store: Store) -> SalesStats:  # noqa: F811
    return SalesStats(StatsTable(store.engine))


@pytest.fixture
def service(store: Store, client: DealershipClient, stats: SalesStats) -> WriteService:  # noqa: F811
    return WriteService(store, client, pepper=b"test-pepper", reconcile_delay=0.0, stats=stats)


def stored_text(store: Store) -> str:  # noqa: F811
    with store.engine.begin() as connection:
        rows = connection.execute(select(sales_stats)).mappings().all()
    return json.dumps([dict(row) for row in rows], default=str)


class TestCounting:
    def test_a_week_of_chats_becomes_a_sales_funnel(self, stats: SalesStats) -> None:
        stats.record_turn("browser", OPEN, topic="vehicle_search", faq=None, models=["BMW X3"])
        stats.record_turn("browser", OPEN, topic="vehicle_status", faq=None, models=["BMW X3"])
        stats.record_turn("hours", OPEN, topic="opening_hours", faq=None, models=[])
        stats.record_turn("buyer", OPEN, topic="test_drive", faq=None, models=[])
        stats.record_workflow("buyer", OPEN, kind=WorkflowKind.TEST_DRIVE, stage="started")
        stats.record_workflow("buyer", OPEN, kind=WorkflowKind.TEST_DRIVE, stage="sent")
        stats.record_turn("leaver", OPEN, topic="sales_enquiry", faq=None, models=["MINI Cooper"])
        stats.record_workflow("leaver", OPEN, kind=WorkflowKind.SALES_ENQUIRY, stage="started")
        stats.record_turn("caller", OPEN, topic="callback", faq=None, models=[])
        stats.record_workflow(
            "caller", OPEN, kind=WorkflowKind.CALLBACK, stage="started", department="sales"
        )
        stats.record_workflow(
            "caller", OPEN, kind=WorkflowKind.CALLBACK, stage="sent", department="sales"
        )

        report = stats.report(since=SINCE, until=UNTIL)

        assert report.chats == 5
        assert report.buying_chats == 3  # browser, buyer, leaver. Hours and a callback are not.
        assert report.leads == {"test_drive": 1, "callback:sales": 1}
        assert report.leads_total == 2
        assert report.unfinished == {"sales_enquiry": 1}
        assert report.top_models == [("BMW X3", 1), ("MINI Cooper", 1)]

    def test_a_model_counts_once_per_chat(self, stats: SalesStats) -> None:
        for _ in range(3):
            stats.record_turn("one", OPEN, topic="vehicle_search", faq=None, models=["BMW X3"])
        stats.record_turn("two", OPEN, topic="vehicle_search", faq=None, models=["BMW X3", "BMW X1"])

        assert stats.report(since=SINCE, until=UNTIL).top_models == [("BMW X3", 2), ("BMW X1", 1)]

    def test_workshop_bookings_are_kept_apart_from_sales_leads(self, stats: SalesStats) -> None:
        stats.record_workflow("svc", OPEN, kind=WorkflowKind.WORKSHOP_CREATE, stage="started")
        stats.record_workflow("svc", OPEN, kind=WorkflowKind.WORKSHOP_CREATE, stage="sent")

        report = stats.report(since=SINCE, until=UNTIL)

        assert report.leads == {}
        assert report.workshop == {"workshop_create": 1}

    def test_a_failed_send_is_not_a_lead(self, stats: SalesStats) -> None:
        stats.record_workflow("s", OPEN, kind=WorkflowKind.TEST_DRIVE, stage="started")
        stats.record_workflow("s", OPEN, kind=WorkflowKind.TEST_DRIVE, stage="failed")

        report = stats.report(since=SINCE, until=UNTIL)

        assert report.leads == {}
        assert report.failed_sends == 1
        assert report.unfinished == {"test_drive": 1}

    def test_only_the_chosen_window_is_counted(self, stats: SalesStats) -> None:
        stats.record_turn("old", SINCE - timedelta(seconds=1), topic="vehicle_search", faq=None, models=[])
        stats.record_turn("new", OPEN, topic="vehicle_search", faq=None, models=[])

        assert stats.report(since=SINCE, until=UNTIL).chats == 1

    def test_faq_answers_and_misses_are_counted(self, stats: SalesStats) -> None:
        stats.record_turn("a", OPEN, topic="other", faq="hit", models=[])
        stats.record_turn("b", OPEN, topic="other", faq="miss", models=[])
        stats.record_turn("b", OPEN, topic="other", faq="miss", models=[])

        report = stats.report(since=SINCE, until=UNTIL)

        assert (report.faq_answered, report.faq_unanswered) == (1, 2)

    @pytest.mark.parametrize(
        ("at", "outside"),
        [
            (datetime(2026, 12, 8, 8, 30, tzinfo=UTC), True),  # Tue 08:30 GMT, before 9.
            (datetime(2026, 12, 8, 17, 59, tzinfo=UTC), False),  # Tue 17:59 GMT.
            (datetime(2026, 12, 8, 18, 0, tzinfo=UTC), True),  # Tue 18:00 GMT, closed.
            (datetime(2026, 12, 12, 16, 30, tzinfo=UTC), False),  # Sat 16:30, open till 5.
            (datetime(2026, 12, 12, 17, 0, tzinfo=UTC), True),  # Sat 17:00, closed.
            (datetime(2026, 12, 13, 12, 0, tzinfo=UTC), True),  # Sunday.
            (datetime(2026, 7, 7, 8, 30, tzinfo=UTC), False),  # Tue 09:30 BST: summer time.
        ],
    )
    def test_out_of_hours_uses_uk_time(
        self, stats: SalesStats, at: datetime, outside: bool
    ) -> None:
        stats.record_turn("s", at, topic="vehicle_search", faq=None, models=[])

        report = stats.report(since=at - timedelta(days=1), until=at + timedelta(days=1))

        assert report.out_of_hours_chats == (1 if outside else 0)


def test_a_counting_failure_never_breaks_the_chat(tmp_path: Path) -> None:
    unmigrated = Store(f"sqlite:///{tmp_path}/empty.sqlite3")  # No sales_stats table.
    broken = SalesStats(StatsTable(unmigrated.engine))
    stream = io.StringIO()
    ops.configure(stream=stream, level="INFO")
    try:
        broken.record_turn("s1", OPEN, topic="vehicle_search", faq=None, models=["BMW X3"])
        broken.record_workflow("s1", OPEN, kind=WorkflowKind.TEST_DRIVE, stage="sent")
    finally:
        ops.LOGGER.handlers.clear()

    rows = [json.loads(line) for line in stream.getvalue().splitlines()]
    assert [row["event"] for row in rows] == ["stats_failed", "stats_failed"]
    assert all(set(row) == {"at", "level", "event", "error"} for row in rows)


class TestRecordingFromRealTurns:
    async def test_a_sent_test_drive_is_a_lead_and_no_customer_detail_is_stored(
        self, service: WriteService, client: DealershipClient, store: Store, stats: SalesStats  # noqa: F811
    ) -> None:
        view = await ready_test_drive(service, client)
        await service.confirm("s1", token_of(view))

        report = stats.report(
            since=datetime.now(UTC) - timedelta(hours=1), until=datetime.now(UTC) + timedelta(hours=1)
        )
        assert report.leads == {"test_drive": 1}
        assert report.unfinished == {}
        text = stored_text(store).lower()
        for value in CONTACT.values():
            assert value.lower() not in text
        assert "s1" not in text  # The session cookie is stored only as its hash.

    async def test_a_callback_lead_carries_its_department(
        self, service: WriteService, stats: SalesStats
    ) -> None:
        view = await ready_callback(service)
        await service.confirm("s1", token_of(view))

        report = stats.report(
            since=datetime.now(UTC) - timedelta(hours=1), until=datetime.now(UTC) + timedelta(hours=1)
        )
        assert report.leads == {"callback:sales": 1}

    async def test_a_search_turn_records_its_intent_and_the_models_shown(
        self, service: WriteService, client: DealershipClient, stats: SalesStats  # noqa: F811
    ) -> None:
        turn = TurnEngine(ScriptedLLM([SEARCH, "Here are the hybrids."]), client, service, site_url=ORIGIN)

        reply = await turn.message("s1", "any hybrids?")

        report = stats.report(
            since=datetime.now(UTC) - timedelta(hours=1), until=datetime.now(UTC) + timedelta(hours=1)
        )
        assert reply.vehicles
        assert report.buying_chats == 1
        assert report.top_models  # Make and model come from the platform's stock, not the customer.

    @pytest.mark.parametrize(
        ("text", "answered"), [("I want to complain", True), ("what's the weather like?", False)]
    )
    async def test_faq_turns_record_whether_an_answer_was_found(
        self,
        service: WriteService,
        client: DealershipClient,  # noqa: F811
        stats: SalesStats,
        text: str,
        answered: bool,
    ) -> None:
        turn = TurnEngine(ScriptedLLM([OTHER]), client, service, site_url=ORIGIN)

        await turn.message("s1", text)

        report = stats.report(
            since=datetime.now(UTC) - timedelta(hours=1), until=datetime.now(UTC) + timedelta(hours=1)
        )
        assert (report.faq_answered, report.faq_unanswered) == ((1, 0) if answered else (0, 1))

    async def test_a_button_press_counts_as_its_topic(
        self, service: WriteService, client: DealershipClient, stats: SalesStats  # noqa: F811
    ) -> None:
        turn = TurnEngine(ScriptedLLM([]), client, service, site_url=ORIGIN)

        await turn.action("s1", "find_stock")

        report = stats.report(
            since=datetime.now(UTC) - timedelta(hours=1), until=datetime.now(UTC) + timedelta(hours=1)
        )
        assert report.buying_chats == 1


def basic(password: str) -> dict[str, str]:
    token = base64.b64encode(f"manager:{password}".encode()).decode()
    return {"Authorization": f"Basic {token}"}


class TestReportPage:
    def app(self, service: WriteService, client: DealershipClient, key: str | None) -> Any:  # noqa: F811
        turn = TurnEngine(ScriptedLLM([]), client, service, site_url=ORIGIN)
        return create_app(service, turn, allowed_origin=ORIGIN, report_key=key)

    async def get(self, app: Any, headers: dict[str, str] | None = None) -> httpx.Response:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://chat.test") as browser:
            browser.cookies.set(COOKIE, "web")
            return await browser.get("/report", headers=headers or {})

    async def test_there_is_no_page_without_a_key(
        self, service: WriteService, client: DealershipClient  # noqa: F811
    ) -> None:
        response = await self.get(self.app(service, client, None), basic(KEY))
        assert response.status_code == 404

    @pytest.mark.parametrize("headers", [None, basic("wrong-key"), {"Authorization": "Bearer x"}])
    async def test_the_page_asks_for_the_key(
        self,
        service: WriteService,
        client: DealershipClient,  # noqa: F811
        headers: dict[str, str] | None,
    ) -> None:
        response = await self.get(self.app(service, client, KEY), headers)
        assert response.status_code == 401
        assert response.headers["www-authenticate"].startswith("Basic")
        assert "Leads sent" not in response.text

    async def test_the_manager_sees_the_funnel(
        self, service: WriteService, client: DealershipClient, stats: SalesStats  # noqa: F811
    ) -> None:
        now = datetime.now(UTC)
        stats.record_turn("buyer", now, topic="test_drive", faq=None, models=["<b>BMW</b> X3"])
        stats.record_workflow("buyer", now, kind=WorkflowKind.TEST_DRIVE, stage="started")
        stats.record_workflow("buyer", now, kind=WorkflowKind.TEST_DRIVE, stage="sent")

        response = await self.get(self.app(service, client, KEY), basic(KEY))

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/html")
        assert response.headers["cache-control"] == "no-store"
        assert "Leads sent" in response.text
        assert "Test drive requests" in response.text
        assert "&lt;b&gt;BMW&lt;/b&gt; X3" in response.text  # Escaped, never markup.


class TestSettings:
    def env(self, tmp_path: Path, **overrides: str) -> dict[str, str]:
        return {
            "NORTHSTAR_API_KEY": "key",
            "WEBCHAT_PEPPER": "pepper",
            "WEBCHAT_DATABASE_URL": f"sqlite:///{tmp_path}/chat.sqlite3",
            **overrides,
        }

    def test_a_short_report_key_is_refused(self, tmp_path: Path) -> None:
        with pytest.raises(SettingsError) as caught:
            create_from_env(self.env(tmp_path, WEBCHAT_REPORT_KEY="short"))
        assert "WEBCHAT_REPORT_KEY" in str(caught.value)

    async def test_the_report_key_from_the_environment_opens_the_page(self, tmp_path: Path) -> None:
        app = create_from_env(self.env(tmp_path, WEBCHAT_REPORT_KEY=KEY))
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://chat.test") as browser:
            assert (await browser.get("/report")).status_code == 401
            assert (await browser.get("/report", headers=basic(KEY))).status_code == 200
