"""HTTP routes for the customer's click. The session comes only from the HTTP-only cookie."""

from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import base64
import binascii
import logging
import secrets
import traceback
from collections.abc import Awaitable, Callable

from fastapi import Cookie, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from .. import analytics, ops
from ..persistence.store import IN_FLIGHT
from ..turns.engine import MENU, TurnEngine, TurnReply
from ..workflows.types import ABANDONABLE_PHASES, TERMINAL_PHASES, SlotScalar
from .present import View
from .service import WriteService

COOKIE = "northstar_session"
THIRTY_DAYS = 60 * 60 * 24 * 30
HEARTBEAT_SECONDS = 15.0
RESUME_POLL_SECONDS = 0.1
RESUME_LIMIT_SECONDS = 60.0
# The reply reaches the transcript a moment before its stream event is stored, so a resume that
# finds the turn "finished" still waits this long for the event.
RESUME_GRACE_SECONDS = 1.5
TERMINAL_EVENTS = ("reply", "error")
TURN_FAILED = "Sorry, something went wrong with that message. Please try again."
FINAL_STATUSES = ("completed", "failed", "unknown", "two_bookings")
CANCELLED = "That's cancelled, and nothing was sent to the dealership. What else can I help with?"
# The website on any local or private address, so a phone on the same network works.
LOCAL_ORIGINS = (
    r"^https?://(localhost|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}"
    r"|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}):4173$"
)
WIDGET = Path(__file__).resolve().parent.parent / "static" / "widget.js"


class Click(BaseModel):
    token: str


class ChatMessage(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    page_vehicle: str | None = None


class Button(BaseModel):
    id: str


class SlotInput(BaseModel):
    name: str
    value: SlotScalar


class IdentityInput(BaseModel):
    reference: str
    last_name: str
    registration: str
    phone: str


def _session(value: str | None) -> str:
    if not value:
        raise HTTPException(status_code=401, detail="No session.")
    return value


def _frame(event_id: int, name: str, data: dict[str, Any]) -> str:
    return f"id: {event_id}\nevent: {name}\ndata: {json.dumps(data)}\n\n"


def _server_error(request: Request, error: Exception) -> None:
    """By type and place only. An exception message can quote what a customer typed."""
    frames = traceback.extract_tb(error.__traceback__)
    where = f"{Path(frames[-1].filename).name}:{frames[-1].lineno}" if frames else None
    ops.log(
        "server_error",
        level=logging.ERROR,
        method=request.method,
        path=request.url.path,
        error=type(error).__name__,
        where=where,
    )


def _report_allowed(authorization: str | None, key: str) -> bool:
    """HTTP Basic: any user name, the key as the password. Compared in constant time."""
    scheme, _, encoded = (authorization or "").partition(" ")
    if scheme.lower() != "basic":
        return False
    try:
        decoded = base64.b64decode(encoded, validate=True).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError):
        return False
    _, _, password = decoded.partition(":")
    return secrets.compare_digest(password.encode(), key.encode())


def create_app(
    service: WriteService,
    engine: TurnEngine | None = None,
    *,
    allowed_origin: str | None = None,
    inspector: bool = False,
    report_key: str | None = None,
) -> FastAPI:
    store = service.store

    def emit(session: str, name: str, data: dict[str, Any]) -> str:
        """Saved first, so a reconnecting browser can be given exactly what it missed."""
        event_id = store.add_stream_event(session, name, data, datetime.now(timezone.utc))
        return _frame(event_id, name, data)

    def pending(session: str) -> bool:
        messages = store.messages(session)
        return bool(messages) and messages[-1]["role"] == "user"

    def recorded(session: str, view: View) -> View:
        """A write's result joins the transcript, once, so a refresh still shows it."""
        if view.status in FINAL_STATUSES and view.message:
            messages = store.messages(session)
            if not messages or messages[-1].get("text") != view.message:
                store.add_message(
                    session,
                    "assistant",
                    {"text": view.message},
                    datetime.now(timezone.utc),
                )
        return view

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        await service.recover()  # Interrupted writes finish before any new traffic is served.
        yield

    app = FastAPI(title="Northstar Motors webchat", lifespan=lifespan)
    turns: set[asyncio.Task[None]] = set()

    @app.middleware("http")
    async def log_errors(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # Added before CORS, so CORS wraps it and an error response still carries its headers.
        try:
            return await call_next(request)
        except Exception as error:
            _server_error(request, error)
            return JSONResponse({"detail": "Something went wrong."}, status_code=500)

    if allowed_origin:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=[allowed_origin],
            allow_origin_regex=LOCAL_ORIGINS,
            allow_credentials=True,
            allow_methods=["GET", "POST"],
            allow_headers=["Content-Type", "Last-Event-ID"],
        )

    @app.get("/widget.js")
    async def widget() -> FileResponse:
        if not WIDGET.is_file():
            raise HTTPException(status_code=404, detail="The widget has not been built.")
        return FileResponse(WIDGET, media_type="text/javascript")

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    stats = service.stats
    if report_key and stats is not None:

        @app.get("/report", response_class=HTMLResponse)
        async def report(
            days: int = 7, authorization: str | None = Header(default=None)
        ) -> HTMLResponse:
            """The manager's sales report (D-042). Absent unless a key is set on the server."""
            if not _report_allowed(authorization, report_key):
                return HTMLResponse(
                    "The report needs the manager's key.",
                    status_code=401,
                    headers={
                        "WWW-Authenticate": 'Basic realm="Northstar sales report", charset="UTF-8"',
                        "Cache-Control": "no-store",
                    },
                )
            days = min(max(days, 1), 90)
            until = datetime.now(timezone.utc)
            body = analytics.render(
                stats.report(since=until - timedelta(days=days), until=until), days
            )
            return HTMLResponse(body, headers={"Cache-Control": "no-store"})

    @app.post("/api/session")
    async def new_session(
        response: Response, northstar_session: str | None = Cookie(default=None)
    ) -> dict[str, bool]:
        """Keeps an existing session, so a returning customer finds their conversation."""
        if not northstar_session:
            response.set_cookie(
                COOKIE, str(uuid.uuid4()), httponly=True, samesite="lax", max_age=THIRTY_DAYS
            )
        return {"ok": True}

    @app.post("/api/session/new")
    async def fresh_session(
        response: Response, northstar_session: str | None = Cookie(default=None)
    ) -> dict[str, bool]:
        """A new chat. The old one stays on the server, unseen (D-036). Refused while a write is
        being sent or its outcome is unknown, so its result and Check again are not lost."""
        if northstar_session:
            active = store.load(northstar_session).active
            if active is not None and active.phase in ABANDONABLE_PHASES:
                await service.abandon(northstar_session)
            elif active is not None and active.phase not in TERMINAL_PHASES:
                raise HTTPException(status_code=409, detail="A request is still being sent.")
        response.set_cookie(
            COOKIE, str(uuid.uuid4()), httponly=True, samesite="lax", max_age=THIRTY_DAYS
        )
        return {"ok": True}

    @app.post("/api/confirmations")
    async def confirm(click: Click, northstar_session: str | None = Cookie(default=None)) -> View:
        session = _session(northstar_session)
        return recorded(session, await service.confirm(session, click.token))

    @app.post("/api/confirmations/check-again")
    async def check_again(northstar_session: str | None = Cookie(default=None)) -> View:
        session = _session(northstar_session)
        return recorded(session, await service.check_again(session))

    @app.get("/api/conversation/state")
    async def state(northstar_session: str | None = Cookie(default=None)) -> View:
        return await service.view(_session(northstar_session))

    @app.post("/api/conversation/continue")
    async def continue_form(northstar_session: str | None = Cookie(default=None)) -> View:
        """Brings back a form that a later question put aside (D-034)."""
        return await service.show_form(_session(northstar_session))

    @app.post("/api/conversation/cancel")
    async def cancel_task(northstar_session: str | None = Cookie(default=None)) -> View:
        """Drops an unfinished task. The machine refuses once anything is being sent (D-035)."""
        session = _session(northstar_session)
        active = store.load(session).active
        if active is None or active.phase not in ABANDONABLE_PHASES:
            return await service.view(session)
        view = await service.abandon(session)
        if view.status == "abandoned":
            reply = {"text": CANCELLED, "actions": [item.model_dump() for item in MENU]}
            store.add_message(session, "assistant", reply, datetime.now(timezone.utc))
        return view

    if engine is not None:

        @app.post("/api/chat/message")
        async def message(
            body: ChatMessage, northstar_session: str | None = Cookie(default=None)
        ) -> TurnReply:
            session = _session(northstar_session)
            return await engine.message(session, body.text, page_vehicle=body.page_vehicle)

        @app.post("/api/chat/stream")
        async def stream(
            request: Request,
            body: ChatMessage,
            northstar_session: str | None = Cookie(default=None),
        ) -> StreamingResponse:
            """Progress, then the reply. The turn runs detached, so a refresh cannot lose it: the
            answer lands in the transcript whether or not this connection is still open."""
            session = _session(northstar_session)
            queue: asyncio.Queue[str | None] = asyncio.Queue()

            async def progress(stage: str) -> None:
                queue.put_nowait(emit(session, "progress", {"stage": stage}))

            async def run() -> None:
                try:
                    reply = await engine.message(
                        session, body.text, page_vehicle=body.page_vehicle, progress=progress
                    )
                    # No view here: it can hold a token, and this event is stored.
                    data = reply.model_dump(mode="json", exclude={"view"})
                    queue.put_nowait(emit(session, "reply", data))
                except Exception as error:
                    _server_error(request, error)
                    store.add_message(
                        session, "assistant", {"text": TURN_FAILED}, datetime.now(timezone.utc)
                    )
                    queue.put_nowait(emit(session, "error", {}))
                finally:
                    queue.put_nowait(None)

            task = asyncio.create_task(run())
            turns.add(task)
            task.add_done_callback(turns.discard)

            async def events() -> AsyncIterator[str]:
                while True:
                    try:
                        item = await asyncio.wait_for(queue.get(), HEARTBEAT_SECONDS)
                    except TimeoutError:
                        yield ": keep-alive\n\n"
                        continue
                    if item is None:
                        return
                    yield item

            return StreamingResponse(
                events(),
                media_type="text/event-stream",
                headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
            )

        @app.get("/api/chat/stream")
        async def resume(
            last_event_id: str | None = Header(default=None),
            northstar_session: str | None = Cookie(default=None),
        ) -> StreamingResponse:
            """Replays what a browser missed, then follows any turn still running."""
            session = _session(northstar_session)
            try:
                after = int(last_event_id or 0)
            except ValueError:
                raise HTTPException(status_code=400, detail="Bad event ID.") from None

            async def events() -> AsyncIterator[str]:
                cursor = after
                waited = 0.0
                grace = 0.0
                while True:
                    running = pending(session)
                    for row in store.stream_events(session, cursor):
                        cursor = row["id"]
                        yield _frame(row["id"], row["name"], row["data"])
                        if row["name"] in TERMINAL_EVENTS:
                            return
                    if running:
                        if waited >= RESUME_LIMIT_SECONDS:
                            yield emit(session, "error", {})
                            return
                    else:
                        grace += RESUME_POLL_SECONDS
                        if grace >= RESUME_GRACE_SECONDS:
                            return
                    await asyncio.sleep(RESUME_POLL_SECONDS)
                    waited += RESUME_POLL_SECONDS

            return StreamingResponse(
                events(),
                media_type="text/event-stream",
                headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
            )

        @app.get("/api/chat/transcript")
        async def transcript(
            northstar_session: str | None = Cookie(default=None),
        ) -> dict[str, Any]:
            session = _session(northstar_session)
            messages = store.messages(session)
            return {
                "messages": messages,
                "pending": pending(session),
                "last_event_id": store.last_stream_event_id(session),
                "actions": [] if messages else [item.model_dump() for item in MENU],
                "view": (await service.view(session)).model_dump(mode="json"),
            }

        @app.post("/api/chat/action")
        async def action(
            body: Button, northstar_session: str | None = Cookie(default=None)
        ) -> TurnReply:
            return await engine.action(_session(northstar_session), body.id)

        @app.post("/api/chat/slot")
        async def slot(
            body: SlotInput, northstar_session: str | None = Cookie(default=None)
        ) -> View:
            return await service.fill(_session(northstar_session), body.name, body.value)

        @app.post("/api/chat/identity")
        async def identity(
            body: IdentityInput, northstar_session: str | None = Cookie(default=None)
        ) -> View:
            session = _session(northstar_session)
            return recorded(session, await service.submit_identity(session, **body.model_dump()))

    if inspector:

        @app.get("/api/dev/inspect")
        async def inspect(northstar_session: str | None = Cookie(default=None)) -> dict[str, Any]:
            """Development only, and absent unless switched on. No tokens or customer details."""
            session = _session(northstar_session)
            state = store.load(session)
            active = state.active
            rows = store.dump(session)

            def recent(kind: str) -> list[dict[str, Any]]:
                return [row["payload"] for row in rows if row["kind"] == kind][-20:]

            return {
                "session": {
                    "workflow": active.kind.value if active else None,
                    "phase": active.phase.value if active else None,
                    "slots": {
                        name: slot.provenance.value for name, slot in active.slots.items()
                    }
                    if active
                    else {},
                    "verified": state.verification is not None,
                    "failed_attempts": state.failed_attempts,
                    "locked": state.locked_until is not None,
                },
                "pending": {
                    "confirmation": bool(active and active.pending),
                    "write_in_flight": bool(active and active.phase in IN_FLIGHT),
                    "step": active.step.value if active else None,
                    "writes": [item["kind"] for item in store.write_requests(session)],
                },
                "tool_calls": recent("tool_call"),
                "verdicts": recent("grounding"),
            }

    return app
