# Decisions

The record of design decisions for the Northstar Motors webchat. Each entry gives the context, the
options, the choice, why, the consequences, and what would make us revisit it.

D-007 to D-018 answer questions Q1 to Q12 in `docs/PLATFORM-NOTES.md` section 5. The user delegated
them on 2026-11-01 ("choose whichever you think is best to increase complexity"), then added
"make sure the option is better in the customer sense". Customer benefit is therefore the deciding
test: the fuller option was taken only where it is better for customers. D-012 does not take the
more complex option, and it says why.

Four facts could not be delegated. The user answered them on 2026-11-01:

- Docker: install it if that is the best option (D-018).
- Paid LLM key: none, so use a free option (D-019, replacing D-016).
- Approved privacy text: none exists (D-011).
- Platform bug report: goes to the user (D-007).

---

## D-001: Turn pipeline

**Date:** 2026-11-01. **Status:** accepted.

**Context:** the LLM must never execute writes, supply prices, availability, or hours, or decide
what is allowed (`CLAUDE.md`). The platform will not protect us either: it has no identity check
on amend or cancel, and it returns misleading successes (`PLATFORM-NOTES.md` sections 2 and 3).

**Options:** this pipeline was proposed as a single design, with the choices below inside it. No
alternative pipeline was compared.

**Choice:** every turn runs through eight stages.

| Stage | Responsibility | LLM? |
| ----- | -------------- | ---- |
| 1. Ingest | Authenticate the session, drop repeat submissions, lock the session, record the message. Treat page context as untrusted | No |
| 2. Pre-router | Handle confirm and cancel clicks, verification forms, workflow form steps, and lockouts | No |
| 3. LLM interpretation | Return a schema-checked intent, entities, and proposed action, referring to items only by handles we issued | Yes |
| 4. Policy engine | Pure function of state, proposal, and facts: allow, clarify, verify, confirm, or deny | No |
| 5. Execute | Run reads; for writes, recheck live state, record the intent, send, record the outcome | No |
| 6. Compose | Code builds cards, confirmations, and notices; the LLM writes the conversation around them | Yes |
| 7. Ground | Check the text against this turn's facts; regenerate once, then use a template | No |
| 8. Persist/stream | Save first, then send over SSE with event IDs | No |

**Why:** the LLM appears only in stages 3 and 6, and both outputs are checked by code before they
have any effect. Authority sits in stages 2, 4, and 5, which can be tested without a model.

**Consequences:**

- Progress events stream during the turn, but reply text is held until it passes grounding, so
  replies do not stream word by word.
- The LLM is called up to twice per turn, plus any regeneration, which adds latency and cost.

**Revisit if:** the held-back reply feels too slow in use. Sentence-by-sentence release after
grounding is the next step.

---

## D-002: Workflow state

**Date:** 2026-11-01. **Status:** accepted.

**Context:** the workflows are short and mostly linear: gather details, verify, confirm, execute.
State must be restored on every request and survive a page refresh.

**Options:**

- **A. Hand-rolled transition tables.** No dependency, easy to store and test exhaustively, but we
  own the guards and diagrams, and nesting is awkward.
- **B. `transitions` library.** Mature, with guards, hierarchy, and diagrams, but it attaches
  generated methods to models, weakens typing, invites side effects in callbacks, and must be
  rebuilt per request.
- **C. XState-style statecharts.** Strongest for nested and parallel states, but XState is
  JavaScript, so this means a Node sidecar outside the stack or writing our own interpreter.

**Choice:** A.

**Why:** a pure `(state, event) → (state, effects)` function fits the problem and keeps side
effects out of transitions, so the policy engine and Execute stay separate. B and C solve
complexity these workflows do not have.

**Consequences:**

- Tests can loop over every state and event pair.
- We write our own guards and any diagrams.
- Side questions in the middle of a workflow must be handled explicitly.

**Revisit if:** workflows start to nest, such as pausing a booking for a side question and
resuming across several levels of state.

---

## D-003: Session storage

**Date:** 2026-11-01. **Status:** accepted.

**Context:** a connection failure on a write leaves its outcome unknown, so the attempt must be on
record before it is sent. Conversations must survive a refresh, and SSE must be able to resume.

**Options:**

- **A. Event log only.** Full audit and replay, but every read needs a projection, old event
  formats must keep working, and it is the most code.
- **B. Mutable row.** Simplest, but has no history, and a crash between a platform call and the
  save loses what happened.
- **C. Hybrid.** An append-only event table plus a session row holding current state.

**Choice:** C.

**Why:** the event table gives a durable record of write attempts and outcomes, and supports SSE
resume. The row keeps reads simple without a projection layer.

**Consequences:**

- Event and row updates must share one SQLite transaction, or the two can drift.
- Events hold personal data, so they fall under the retention rule (`PLATFORM-NOTES.md` Q11).
- Deleting a session means deleting its events and row together.

**Revisit if:** the row becomes hard to rebuild from events, or cross-session analytics are needed.

---

## D-004: Write safety

**Date:** 2026-11-01. **Status:** accepted.

**Context:** `PATCH` and `DELETE` accept no idempotency key. The platform's idempotency hash uses
the raw body, so a reformatted retry gets `IDEMPOTENCY_CONFLICT`. The LLM must not decide when a
write happens.

**Options:**

- **A. Confirmation tokens plus idempotency keys.** Single-use, expiring, and tied to the session
  and exact action, at the cost of more state and expired-card handling.
- **B. One pending action plus idempotency keys.** Less to build, but a stale card or second tab
  can approve the wrong action unless an action ID is added.
- **C. Idempotency keys only.** Least code, but nothing proves the customer agreed, which breaks
  the `CLAUDE.md` rule.

**Choice:** A, with the token implemented as a random ID for a server-side pending-action row, not
a signed token.

**Why:** B needs an action ID to be safe, which makes it A. Tokens are also the only protection
against repeats on `PATCH` and `DELETE`.

**Consequences:**

- The pending-action row stores the exact request body and idempotency key, and retries reuse both.
- Every create sends a key, including the writes where the platform only recommends one.
- Tokens are consumed atomically before the request is sent, and are never shown to the LLM.
- If an amend or cancel has an unknown outcome, we re-read the booking rather than resend.
- A typed "yes" is accepted only when exactly one action is pending.
- Expired or superseded cards need a clear customer-facing state.

**Revisit if:** expiry causes real friction for customers.

---

## D-005: Grounding

**Date:** 2026-11-01. **Status:** accepted.

**Context:** the LLM must not supply prices, availability, or hours, and the brief asks for a
natural conversation. Several traps are claims rather than figures, such as describing a sold car
as available or a `WAIT-…` reference as a queue place.

**Options:**

- **A. Post-generation validator only.** Natural prose, but claims are hard to extract reliably,
  and rejections add delay.
- **B. Structured output only.** Figures cannot be invented, but replies can feel stiff, and any
  free-text field stays unchecked.
- **C. Both.** Prose with fact placeholders, then a validator over the result, at the highest build
  cost and with tuning needed for false rejections.

**Choice:** C.

**Why:** placeholders stop invented figures, and the validator catches what they cannot: bare
values and unsupported claims.

**Consequences:**

- The LLM writes placeholders such as `{price:vehicle_2}`, and code fills them in.
- The validator rejects any bare price, date, time, phone number, reference, or APR, plus
  unsupported availability or promise wording.
- A failure regenerates once, then falls back to a template.
- Rejections and fallbacks are logged, because a high rate means the prompts or rules need work.

**Revisit if:** false rejections push too many replies onto templates.

---

## D-006: LLM failure mode

**Date:** 2026-11-01. **Status:** accepted.

**Context:** the brief requires clear unavailable and error states, and recovery from failed or
interrupted requests. Stages 1, 2, 4, 5, and 7 of the pipeline do not depend on the LLM.

**Options:**

- **A. Deterministic fallback.** Customers can do most things, but it means building and
  maintaining a second, weaker interpreter.
- **B. "Service unavailable" message.** Simple and honest, but blocks simple tasks and can strand
  a customer in the middle of a booking.
- **C. Degraded mode.** Work that needs no interpretation continues, and free text gets an honest
  message plus buttons.

**Choice:** C.

**Why:** most of the pipeline still works without the LLM, so stopping everything would throw that
away, and a rule-based interpreter would cost more than an outage justifies.

**Consequences:**

- Confirm clicks, form steps, and template replies keep working, so a confirmed booking still
  completes during an outage.
- Free text gets "I'm having trouble understanding", plus buttons for hours, contact details, and
  a callback.
- Timeouts and malformed output count as failures, with one retry.
- A platform outage is separate and shows the unavailable state.
- There are two chat experiences to design and test.

**Revisit if:** outages are common enough that free-text search needs a fallback.

---

## D-007: Slots that cannot be rebooked (Q1)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** a slot released by cancellation is listed as available, but booking it always returns
500 with `retryable: true` (`PLATFORM-NOTES.md` 3.7). The platform cannot be changed.

**Options:**

- **A.** Treat a 500 on a booking write as "that slot can't be booked" and offer others.
- **B.** Also hide slots cancelled through chat.
- **C.** Also warn the customer before cancelling.

**Choice:** all three, backed by a shared table of unbookable slots.

**Why:** the fault belongs to the slot, so it affects every customer, not one session. A shared
table protects the next customer as well.

**Consequences:**

- Slots cancelled through chat are hidden until their date passes.
- A slot that returns 500 is hidden for one hour, because the 500 might be a passing fault.
- A booking 500 is never retried, whatever `retryable` says.
- The cancel confirmation warns that the time may not be available again.
- A platform reset leaves stale entries that hide good slots (`LIMITATIONS.md`).
- The bug was reported to the user on 2026-11-01, and the workaround stands until the platform
  changes. It reproduced on the real `python:3.12-alpine` image.

**Revisit if:** the platform is fixed, or a way to detect resets appears.

---

## D-008: Verification policy (Q2)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** the platform checks identity only on lookup, has no attempt limit, and will amend or
cancel any booking given its ID.

**Options:**

- **A.** Four-factor lookup with session-only limits.
- **B.** A, plus a limit per booking reference across all sessions.
- **C.** Verify once per conversation, for any booking.

**Choice:** B.

**Why:** an attacker can start a new session to reset a session-only limit, so the limit must also
follow the reference.

**Consequences:**

- Retrieve, amend, and cancel all need the four-factor lookup.
- The verified booking ID stays server-side, tied to one session and one booking.
- Verification ends after 15 minutes without activity, so a customer who is mid-task is not asked
  to verify again. It survives a page refresh inside that window.
- A new booking needs a new check.
- 5 failures lock the session or the reference for 15 minutes.
- A reference lock could briefly block the real customer, who is pointed to dealership contact
  details instead.

**Revisit if:** genuine customers hit lockouts in testing.

---

## D-009: Amendment limits (Q3)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** `PATCH` to a slot elsewhere silently changes the dealership and service.

**Options:**

- **A.** Same service and site only.
- **B.** Same service, any site, with explicit confirmation of the change.
- **C.** Anything the platform allows.
- **D.** B, plus a guided change of service as a two-step replacement.

**Choice:** D.

**Why:** customers do change their minds about a service, and this keeps every change visible. The
new booking is made first, so a failure never leaves them with no appointment.

**Consequences:**

- A changed site or service appears on the confirmation card as old and new values.
- A service change uses one confirmation for two writes: book the new slot, then cancel the old.
- If the cancel fails, the customer has two bookings. Chat must say so plainly and retry by
  re-reading the booking, as in D-004.
- Each step is recorded as its own event. The old slot joins the D-007 table.

**Revisit if:** the two-booking failure proves confusing, in which case service changes become a
manual cancel and rebook.

---

## D-010: Slot times (Q4)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** docs say timestamps are UTC, and no document states a dealership timezone. 22 of 44
Saturday workshop slots start after service closes.

**Options:**

- **A.** Show slots as stored.
- **B.** Convert to Europe/London and show all.
- **C.** Convert, and hide slots starting outside the department's hours for that date.

**Choice:** C, using the same date-aware hours logic for workshop and test-drive slots.

**Why:** the docs are the only stated source for UTC, and sending a customer to a closed department
is worse than offering fewer slots. Holiday exceptions already require date-aware hours.

**Consequences:**

- Chat shows fewer slots than the platform and the Systems Console, and each hidden slot is logged.
- Slots that overrun closing stay visible. Chat states the start time and duration, and promises no
  finish time.
- Tests must pin a summer date, because the UK stays on GMT until late March 2027.

**Revisit if:** slots turn out to be UK wall-clock times stored with a `Z`.

---

## D-011: Part-exchange contact details and privacy (Q5)

**Date:** 2026-11-01. **Status:** accepted (delegated). No approved text exists, so the factual
statement ships.

**Context:** the platform needs name, email, and phone before it gives an estimate. It supplies a
privacy contact address but no privacy notice.

**Options:**

- **A.** Collect contact details without comment.
- **B.** Explain why, show the privacy contact, and confirm first, using a factual statement.
- **C.** B, with notice text held as replaceable configuration.

**Choice:** C.

**Why:** the customer should know before their details are stored, and approved text can replace
ours with no code change.

**Consequences:**

- The statement covers what chat collects and the contact address, and makes no legal claims.
- The estimate notice is always attached by code from `/api/business-information` (`PLATFORM-NOTES.md`
  3.9).
- The statement has not been legally reviewed (`LIMITATIONS.md`).

**Revisit if:** approved privacy text arrives.

---

## D-012: Used-car monthly prices (Q6)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** `monthlyPricePence` has no term, APR, or deposit. The website still shows "From £X per
month".

**Options:**

- **A.** Show the figure.
- **B.** Show it with the finance notice.
- **C.** Do not show it; quote the cash price and offer a finance enquiry.

**Choice:** C, even though B is the more complex option.

**Why:** more complexity would not help here. A monthly figure without its terms could mislead,
and a notice does not supply the missing terms.

**Consequences:**

- The field never reaches the LLM, and the grounding validator rejects any monthly figure for used
  stock.
- Chat will differ from the website on this. If a customer asks about a monthly figure, chat
  explains that it can't confirm the terms behind it and offers a finance enquiry for a real quote,
  rather than simply declining.
- Published offers are unaffected, because they carry their own terms.

**Revisit if:** the platform supplies full finance terms for used stock.

---

## D-013: Search defaults (Q7)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** search includes sold cars by default, drops price-on-request cars from budget searches,
and misses plain phrases such as "hybrid SUV" through `q`.

**Options:**

- **A.** Pass searches straight through.
- **B.** Exclude sold, label reserved, and list price-on-request cars separately.
- **C.** B, plus synonym mapping and stepwise relaxation when nothing matches.

**Choice:** C.

**Why:** an empty result is often a vocabulary miss, not missing stock, so stopping there would
fail the brief's natural-language search.

**Consequences:**

- Sold cars appear only when asked for or named directly.
- `availability` takes one value, so one customer search can need several platform queries merged
  in code.
- Relaxation drops one constraint at a time, and chat states which one changed.
- Relaxing is a suggestion, never a silent change to what the customer asked for.

**Revisit if:** query volume or relaxation order produces poor results.

---

## D-014: Test-drive changes (Q8)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** no API exists to find, amend, or cancel a test drive.

**Options:**

- **A.** Say chat can't help.
- **B.** Offer a message to sales with the reference.
- **C.** B, pre-filled, plus showing test drives booked in this session.

**Choice:** C.

**Why:** the customer gets a real next step, and the session already holds the booking ID needed
to read it back.

**Consequences:**

- A request is a `received` message, not a change, so chat says the dealership must confirm. It
  also gives the dealership's phone number, in case the test drive is soon.
- The original booking stays `confirmed` on the platform, and its slot stays taken.
- Bookings from other sessions cannot be found (`LIMITATIONS.md`).

**Revisit if:** the platform adds test-drive endpoints.

---

## D-015: Website changes (Q9)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** the vehicle dialog uses `showModal()`, which should make a widget outside it unusable.
This has not been browser-tested.

**Options:**

- **A.** One script tag and no other change.
- **B.** Change the dialog so it no longer opens modally.
- **C.** Leave the dialog alone and move the widget's host element into it while it is open.

**Choice:** C.

**Why:** the website's behaviour stays as it is, and chat works on the page with the most context.

**Consequences:**

- The widget watches the dialog and moves in and out without losing its state.
- Page context is `?vehicle=` plus the current section, and the server treats it as untrusted.
- The move must be proven in a real browser with keyboard and screen-reader checks before it is
  relied on. If it fails, B is the fallback.

**Revisit if:** browser testing shows focus or state problems.

---

## D-016: LLM provider and model (Q10)

**Date:** 2026-11-01. **Status:** superseded by D-019, because no paid key is available.

**Context:** the brief allows an LLM provider, and `CLAUDE.md` names none. Each turn makes up to two
calls, plus regeneration.

**Options:**

- **A.** Claude API with one model.
- **B.** Claude API with a cheaper model for interpretation.
- **C.** A provider-neutral layer over several providers.

**Choice:** A, using `claude-opus-5-5`, behind our own interface, with a scripted fake for
automated checks.

**Why:** B and C are more complex but buy nothing yet. Tiering should follow measurement, and a
second provider adds surface with no customer benefit.

**Consequences:**

- The model is set by environment variable. The key name is `ANTHROPIC_API_KEY`.
- Effort is set explicitly, starting at `low` for both calls, and tuned by measurement.
- Interpretation uses structured outputs through `output_config.format`.
- The server-side refusal fallback is enabled. A remaining refusal counts as an LLM failure (D-006).
- Customer messages reach Anthropic. Verified booking details are withheld.
- Automated checks need no key or network, and without a key the app runs in degraded mode.
- Two calls per turn on Opus may feel slow; this has not been measured.

**Revisit if:** measured latency or cost is too high, in which case test tiering against evals.

---

## D-017: Retention and sessions (Q11)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** stored chats contain personal data, and the platform's own logs do not redact free
text.

**Options:**

- **A.** Keep chats indefinitely.
- **B.** Anonymous session cookie, 30-day deletion, and logs without message text or contact details.
- **C.** B, plus a customer control that deletes the conversation at once.

**Choice:** C.

**Why:** customers get direct control over their data, and the deletion path already exists for
D-003.

**Consequences:**

- The cookie is HTTP-only and carries no identity.
- Chats are deleted 30 days after last use, at startup and on a periodic job inside the app.
- Operational logs carry IDs and outcomes only.
- Deleting a chat does not delete platform records, and chat says so.
- Text sent to the platform still reaches its request log (`LIMITATIONS.md`).

**Revisit if:** a legal review sets a different retention period.

---

## D-018: Running the product (Q12)

**Date:** 2026-11-01. **Status:** accepted (delegated). Docker is now installed through Colima.

**Context:** the brief requires `docker compose up`, gives the webchat no port, and Docker is not
installed on this machine.

**Options:**

- **A.** Run the webchat separately from `compose.yaml`.
- **B.** Add it to `compose.yaml`, with migrations on start.
- **C.** B, plus a documented source-run path for development.

**Choice:** C, on port 4020.

**Why:** a clean checkout then runs with the brief's one command, and work can continue here before
Docker is installed.

**Consequences:**

- The two existing services stay unchanged in `compose.yaml`.
- Alembic migrations run on start, and SQLite sits on a named volume.
- Docker Desktop was not used. Homebrew has no packages for macOS 27, so Colima, Lima, the Docker
  CLI, Compose, and Buildx came from official releases and sit under the user's home folder, with
  no admin rights needed.
- `docker compose up --build -d` runs all three services. A real chat turn was checked from the
  container through the local model to the platform, on 2026-11-01.
- Colima must be running first: `colima start` after each reboot.

**Revisit if:** port 4020 conflicts, or Colima proves unreliable on this macOS version.

---

## D-019: Free LLM (replaces D-016)

**Date:** 2026-11-01. **Status:** accepted (delegated).

**Context:** no paid key is available. The brief forbids requiring any hosted service other than an
LLM provider. This Mac is an M1 Pro with 16 GB of RAM and already has Ollama. `CLAUDE.md` already
keeps prices, availability, hours, and permissions away from the LLM.

**Options:**

- **A. `qwen3.5:9b` on local Ollama.** Free, no key, and customer messages stay on the machine, but
  it is slower and needs about 5.4 GB of memory.
- **B. `qwen2.5:3b` on local Ollama.** Fast, but less accurate on the same test.
- **C. Gemini free tier.** Good quality and no local hardware, but Google's pricing page says
  free-tier content is used to improve its products, which is wrong for customer messages. It also
  needs a key and has changeable limits.
- **D. Groq free tier.** Fast, but it needs a key, has low limits, and sources conflict on data
  retention.

**Measured on this Mac** (15 interpretation and 4 composition cases, a small sample):

| Model | Interpretation | Time per call | Composition | Time per call |
| ----- | -------------- | ------------- | ----------- | ------------- |
| `qwen3.5:9b` | 15/15 | About 5 s | 2/4 | About 2 s |
| `qwen2.5:3b` | 13/15 | About 1 s | 2/4 after a leaked handle is counted as a fail | About 1 s |

**Choice:** A, through Ollama's native API, behind our own interface. C and D were not measured,
because they need a key.

**Why:** customer messages stay private and no account is needed. A wrong interpretation starts the
wrong flow, so accuracy matters more to a customer than 4 extra seconds. The pipeline already makes
a weaker model safe, because code decides, executes, and checks.

**Consequences:**

- Calls use `think: false` and a bounded context. With thinking on, the first call timed out after
  180 seconds.
- Prompts need intent definitions and examples. Without them, both models scored about 3 or 4/15.
- Model name and base URL are environment variables, and no secret is required.
- Composition sometimes drops placeholders, so code-built cards carry the facts and grounding (D-005)
  must catch gaps. Template fallback will be used more than it would with a stronger model.
- A typical turn takes about 7 seconds, plus any regeneration, so progress states matter.
- Ollama runs on the Mac, not in a container, to use the GPU. Containers reach it through
  `host.docker.internal`, which is tested and working with Colima.
- Without Ollama or the model, the app runs in degraded mode (D-006).
- Customers share one local model, so simultaneous chats will queue (`LIMITATIONS.md`).
- A hosted provider would need a new adapter in the interface.

**Revisit if:** a larger evaluation shows poor accuracy, turns feel too slow, or production needs
more customers than one local model can serve.

---

## D-020: Dealership client retry policy

**Date:** 2026-11-01. **Status:** accepted. The user set the design (typed client, domain outcomes,
tests first) and asked for the retry reasoning. The policy itself was chosen while building.

**Context:** a retry is only safe if the platform guarantees what a repeat does, and that differs by
call. The platform's `retryable` flag is wrong for the released-slot 500 (`PLATFORM-NOTES.md` 3.7).
`PATCH` and `DELETE` accept no idempotency key.

**Options:**

- **A. Trust `retryable`.** Simple, but it retries a failure that can never succeed.
- **B. Never retry writes.** Safe, but any brief network fault makes a customer's booking unknown.
- **C. A retry rule per kind of call, based on what the platform guarantees.**

**Choice:** C.

| Kind of call | Retried on | Never retried on |
| ------------ | ---------- | ---------------- |
| Reads and lookup | Connection failure, lost response, 429, 500, 502, 503, 504 | 4xx, malformed 2xx |
| Keyed creates | The same, with the same key and body | 4xx, malformed 2xx |
| Bookings | The same, except 500 | 500, 4xx, malformed 2xx |
| `PATCH`, `DELETE` | Failed connection only | Anything that may have arrived; re-read instead |

Three attempts, starting at 0.2 seconds, doubling to a 1 second cap, with up to 25% jitter, and a
12 second limit across one call's retries. `Retry-After` is honoured up to that cap.

**Why:** each rule follows a platform guarantee. A key makes a repeat harmless. Without one, only
proof that the request never arrived makes a repeat safe. A 4xx will not change on a repeat, and a
malformed 2xx means the platform did answer, so resending adds risk and no information.

**Consequences:**

- A booking 500 becomes `SlotUnbookable` after one attempt. The platform rolls back on that error
  in its source, but one 500 alone cannot prove nothing was saved (`LIMITATIONS.md`).
- A write ends as `WriteOutcomeUnknown` if retries run out or the answer is unreadable, and chat
  must claim neither success nor failure. A create can be resubmitted later with the same request.
- `WriteNotSent` is used only when every attempt failed to connect.
- Cancel reads the booking first, because a repeat `DELETE` looks like a first one.
- Past slots, and slots for another car, are refused before any request is sent.
- The API key is sent only on calls that need it.
- Personal details and `monthlyPricePence` are not modelled, so they cannot reach the LLM (D-012).

**Revisit if:** the platform fixes the released-slot bug, adds keys to `PATCH` and `DELETE`, or
retries prove too slow for a chat turn.

---

## D-021: Workflow invariants

**Date:** 2026-11-01. **Status:** accepted. The user reviewed these invariants before any code was
written.

**Context:** workflows carry customer data into platform writes, and booking retrieval must be
unreachable without verification. D-002 chose hand-rolled tables, and these are the rules those
tables must obey.

**Options raised in review:**

- Inferred values blocked for writes only, or for every platform call.
- Page context confirmed separately, or validated and shown on the final card.
- Format errors counted as failed attempts, or not.
- Second task mid-workflow: stack workflows, replace silently, or ask first.
- Sales enquiry and vehicle interest left out, or added.

**Choice:** block inferred values for every call; validate page context with no separate
confirmation; do not count format errors or outages; allow one active workflow, asking before
abandoning it; add both workflows. Ten workflows now exist.

**Invariants:**

Transitions:

- **T1.** Transitions are a pure function of session and event, with no I/O.
- **T2.** An event with no entry is rejected and the session stays exactly as it was.
- **T3.** Terminal states are final. A new request starts a new workflow.
- **T4.** Only code creates events. The LLM can only propose slot values.
- **T5.** Every client outcome maps to one event, or is declared read-only. A test enforces this.
- **T6.** Every non-terminal state can reach a terminal state.

Slots:

- **S1.** A slot stores its value, provenance, and time set. Provenance is `user`, `page_context`,
  or `inferred`.
- **S2.** Code assigns provenance. An LLM value counts as `user` only if the customer's own message
  contains it.
- **S3.** `inferred` values cannot be used in any platform call until confirmed.
- **S4.** `page_context` values must be validated against the platform before use.
- **S5.** A value reused from an earlier workflow starts as `inferred`.
- **S6.** No write starts with a required slot missing or unconfirmed.

Corrections:

- **C1.** A customer correction replaces value and provenance outright.
- **C2.** A correction clears the slots that depended on the old value.
- **C3.** A correction voids any pending confirmation and returns to `collecting`.
- **C4.** `inferred` or `page_context` cannot overwrite `user`. It is offered for confirmation.
- **C5.** Corrections are refused once the customer has confirmed.

Writes:

- **W1.** A write comes only from `executing`, reached only by a confirm with a valid token.
- **W2.** Tokens are single-use, and tied to the session and exact action. They exist only while
  awaiting confirmation. One confirmation gives one write, except the two-step service change.
- **W3.** Preconditions are rechecked live before the write. On failure, nothing is sent.
- **W4.** `SlotTaken` and `SlotUnbookable` clear the slot and return to `collecting`.
- **W5.** From `outcome_unknown`, a keyed write can only resend the stored request, and an unkeyed
  write can only be read back. It never becomes `completed` without a platform result.
- **W6.** `completed` requires a success outcome from the platform.
- **W7.** A service change books the new slot first, under one confirmation. A failed cancel ends
  in a dedicated two-bookings state.

Verification:

- **V1.** Verified state is reachable only through a real `WorkshopBookingFound`.
- **V2.** Amend and cancel need verification for that exact booking.
- **V3.** The four identity values are entered for this attempt, never pass through the LLM, and
  are not stored.
- **V4.** The booking ID stays server-side and is never shown to the LLM.
- **V5.** Five failures lock the session or reference for 15 minutes. The reference limit spans
  sessions and stores only a keyed hash.
- **V6.** While locked, no lookup is sent, even with correct details.
- **V7.** Verification ends after 15 minutes without activity. It survives a refresh within that
  window, and does not interrupt a write in progress.
- **V8.** Verification covers one booking. A different reference needs a new check.
- **V9.** A cancelled booking can be viewed, but not amended or cancelled again.
- **V10.** A failed match says nothing about which detail was wrong.

**Why:** these rules make the unsafe states unreachable by construction, rather than relying on the
LLM or the pipeline to behave.

**Consequences:**

- An inferred site cannot even be used to look up slots, which adds a confirmation step.
- `usable_values` is the only way the pipeline may read slots for a platform call.
- A workflow in `outcome_unknown` is parked on `unresolved` if the customer moves on, so a write
  that may have happened is not lost.
- Hypothesis is a development dependency.

**Revisit if:** the extra confirmation step feels too heavy in real conversations, or workflows
start to need nesting (D-002).

---

## D-022: Confirmation-gated writes and recovery

**Date:** 2026-11-01. **Status:** accepted. The design follows D-003 and D-004, and the user set
the requirements. Choices below were made while building.

**Context:** a write can be interrupted at any point, and the customer must never be told something
untrue or be charged twice for one click.

**Options for surviving a crash:**

- **A. Record the outcome after the write.** Simple, but a crash mid-write leaves no trace of it.
- **B. Commit the exact request before it leaves the process, then settle it afterwards.**
- **C. A separate background worker owning all writes.** Strongest, but a new moving part.

**Choice:** B, with the write run as a detached task, so a closed tab cannot cancel it.

**Why:** the request is on disk before it can reach the platform, so recovery always knows what was
attempted. A keyed create can be resent safely, and amend or cancel can be read back. C is not
justified for a single-process app.

**Rules:**

- The state change, events, and stored request commit in one transaction under `BEGIN IMMEDIATE`,
  so exactly one click claims a token.
- Writes are checked twice against live data: to render the block, and just before sending.
- Once a write's outcome is unknown, a failed resend proves nothing, so it stays unknown. It can
  only settle on an answer from the platform.
- After an unknown result, the server tries twice more, then asks the customer to check again.
- Recovery runs once at start-up, before traffic. It does not resend keyed writes last touched over
  15 minutes ago, because the customer may have moved on.
- Identity lookups interrupted by a crash return to verification, because the values are not stored.
- Tokens are never logged, and the model never sees a token or booking ID.

**Consequences:**

- **Departure from D-009:** a change of service in an amendment is refused for now. The replacement
  booking needs the customer's contact details, which the client deliberately does not expose. The
  machine supports it (W7), but it is not connected.
- Three gaps remain (`LIMITATIONS.md`), each pinned by a strict expected-failure test.
- Only one server process may run: recovery assumes nothing else is in flight.

**Revisit if:** the app runs more than one process, or the platform gains a way to look up a request
by its idempotency key, which would close most of the remaining gaps.

---

## D-023: LLM layer, grounding, and degraded mode

**Date:** 2026-11-01. **Status:** accepted. The user set the design. Changes to earlier decisions and
choices made while building are recorded here.

**Context:** the model is local, slow, and sometimes wrong in ways no value check can see. A real
30-turn run found invented dates, false claims with no numbers, and turns of up to 248 seconds.

**Options for the fallback after a failed repair:**

- **A. A keyword interpreter.** D-006 already rejected this.
- **B. No interpretation: a safe result plus buttons.**

**Options for hours and empty results:**

- **A. Let the model write them, and validate.** More natural, but the validator cannot see which
  department a real time belongs to.
- **B. Code writes them, and the model is not called.**

**Choice:** B in both cases, with an OpenAI-compatible adapter set by `LLM_BASE_URL`, `LLM_API_KEY`,
and `LLM_MODEL`.

**Why:** a real run told a customer that a closed service department would open on a bank holiday,
using genuine times from the sales row. `CLAUDE.md` says the model never supplies hours, so the fix
was to stop asking it. Skipping the model also cut these turns to about 3 seconds.

**Changes to earlier decisions:**

- **D-019:** the adapter now uses the OpenAI-compatible API, not Ollama's native API. Local Ollama
  stays the default endpoint, and needs `LLM_REASONING_EFFORT=none`, or replies come back empty.
- **D-005:** a correct value passes however it is written. Rejecting bare values would mostly punish
  a model that drops placeholders. Unknown placeholders are still rejected.
- **D-019's 7-second estimate:** now measured at a median of 6.8 seconds per model turn.

**Consequences:**

- The model never receives vehicle descriptions, customer contact details, tokens, or booking IDs.
- Prompts are kept short because this Mac reads about 20 tokens a second uncached.
- Each model call has a hard 20-second limit, then the turn uses its template.
- A circuit breaker sends later turns straight to buttons during an outage or rate limit.
- Notices are added by code after the text, and offer figures are withheld if no notice is available.

**Revisit if:** a larger evaluation shows the validator rejecting more than 10% of good replies, or
a stronger hosted model makes richer composition worthwhile.

---

## D-024: First two scaling fixes

**Date:** 2026-11-01. **Status:** accepted. The user chose "whichever is free of cost".

**Context:** `docs/SCALING.md` lists fixes for five bottlenecks, to build only two.

**Options:**

- **A. Platform gate and read cache.** Free. Stops real failures at 10x.
- **B. Per-session ordering.** Free. Delivers a behaviour D-001 promised.
- **C. A paid LLM provider.** Biggest bottleneck, but costs money and sends messages off the machine.
- **D. Postgres.** Free software, but adds a service to run, with no need at this load.
- **E. SSE limits.** Nothing to fix until SSE exists.

**Choice:** A and B.

**Why:** both cost only code, and they were already the recommendation. C fails the user's condition.

**Consequences:**

- A burst of 200 reads failed 26 times without the gate and never with it, on the real platform.
- Vehicle cards can be up to 30 seconds stale, and writes still recheck live data.
- Pre-write hours checks skip the cache, so a cached copy can never decide a write.
- A customer sending more than 3 waiting turns gets an honest "still working" reply.
- Both fixes work within one process, which matches D-022's single-process rule.

**Revisit if:** the app runs more than one process, or cached listings confuse customers.

---

## D-025: Widget build order and streaming

**Date:** 2026-11-01. **Status:** accepted. The user chose the thin slice, then set the widget's
specification.

**Context:** the widget, SSE, and saved transcripts were all missing, and the riskiest assumption
(chat inside the vehicle dialog) could only be tested in a real browser.

**Options:**

- **A. Server first.** Build transcripts and SSE, then the widget. No rework, but problems appear late.
- **B. Widget first.** Quick to see, but message handling is reworked for streaming.
- **C. A thin slice through all three, then widen it.**

**Choice:** C, using Vite library mode, React in Shadow DOM, and one script tag. The widget moves
itself into an open dialog (D-015), which real-browser tests confirm works.

**Why:** the unknowns were in how the pieces fit together, so the path had to work end to end first.

**Consequences:**

- Stream events are stored with rising IDs, so `GET /api/chat/stream` with `Last-Event-ID` replays
  what was missed, then follows a running turn.
- Turns run detached, so a refresh cannot lose a reply.
- Stored replies and events exclude the view, because a view can hold a confirmation token. The
  widget reads the current view separately.
- `View` now lists the fields it needs, with choices from live data, so forms are server-driven.
- The inspector is off unless `WEBCHAT_DEV_INSPECTOR=1` on the server and `?inspector=1` in the URL.
  With the server flag off, its route does not exist. It shows provenance, not slot values.
- The widget needs a build step. `widget.js` is generated, not committed.

**Revisit if:** dialog handling breaks on another browser, or the website gains more modal layers.

---

## D-026: Customer messages stay local, and booking 500s are never resent

**Date:** 2026-11-01. **Status:** accepted. Both were the user's decisions.

**Context:** two questions were left open by D-019, D-020, and `docs/SCALING.md`.

**Options:**

- **Messages:** keep them on this machine, or allow a paid hosted model.
- **Booking 500:** never resend it, or resend once with the same key.

**Choice:** messages stay on the machine, and a booking 500 is not resent.

**Why:** these were the user's calls. Keeping messages local protects customers, and D-019 chose
that for the same reason. Not resending keeps D-020's rule simple.

**Consequences:**

- LLM capacity stays limited to what local hardware can do, so `docs/SCALING.md` section 1 stands.
- The gap where a 500 follows a saved booking stays open, so the strict test for it stays.

**Revisit if:** volume outgrows local hardware, or a saved booking is ever reported as taken.

---

## D-027: Deny by default for replies with no facts

**Date:** 2026-11-01. **Status:** accepted. The review found it, and the user approved the fix.

**Context:** the validator checks values against tool results. With no tool results, such as a
greeting or a question about finance, nothing was checked. An audit with a scripted model passed
7 of 7 invented claims, including "no credit check", "open on Sunday", and "available right now".

**Options:**

- **A. Deny by default.** A turn with no tool results gets code-written wording, and the model is
  not asked to write it.
- **B. Check claims by topic.** Keep model text, and reject unsupported claims about finance, hours,
  warranty, and similar. Leaky, because there are endless claims.
- **C. Both.**

**Choice:** C, with A as the main protection and a small topic check as a second layer.

**Why:** B alone can only block topics we thought of. A removes the risk where there is nothing to
check against, and B still covers the model wandering off-topic when it does have results.

**Consequences:**

- Greetings, thanks, and small talk now get the same fixed sentence, which is less natural. A
  question about a car with no car in hand gets a fixed explanation to open its page.
- These turns make one model call, not two, and take about 3 seconds instead of about 6.
- The model may not mention warranty, finance, credit, loans, delivery, insurance, discounts,
  deposits, interest rates, or "free" outside a question or a refusal. "Finance" is allowed when
  published offers are listed. Anything else falls back to the template.
- Real run, 30 turns: 0 replies wrongly rejected, and 5 greeting-type turns now use fixed text.

**Revisit if:** customers find the fixed wording off-putting. A safer way to add variety is a
small set of reviewed phrasings chosen by code, not model text.

---

## D-028: Confirmation cards show everything that will be saved

**Date:** 2026-11-01. **Status:** accepted. The review found it, and the user approved the fix.

**Context:** a click on Confirm only proves a click happened. Eight of nine write cards left out
something that would be saved: the message body, the department, the dealership, the car, the
callback time, mileage, condition, or notes. The vehicle-interest card did not name the car.

**Options:**

- **A. Show every saved field, with names in place of internal IDs.** More rows on the card.
- **B. Show a summary and a "details" link.** Shorter, but a customer can confirm without opening it.

**Choice:** A, enforced by tests. One test fills every slot of every write with a value that cannot
be mistaken for anything else, and fails if any is missing from the card. Another fails if a workflow
gains a slot the test does not cover, and another fails if an internal ID appears.

**Why:** the customer should be agreeing to exactly what will be sent.

**Consequences:**

- The same change made the forms ask for optional fields, such as a callback time, and mark them not
  required. A booking amendment needs only one of its three fields, where before the form demanded all.
- A verified booking is now shown in the chat. Before, the customer verified and saw nothing.
- Every workflow now has a button, so all ten work with no model, and each is proven in a real
  browser.
- A cancel card shows the reference, service, and place. It cannot show the appointment time,
  because the platform returns that only on a verified lookup.

**Revisit if:** cards get too long on phones, or the platform returns appointment times on a plain
read.

---

## D-029: The server remembers the last search and the cars it showed

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** each turn was read alone, so "make that diesel", "the second one", and "compare them" did
not work unless the customer was on a car's page.

**Options:**

- **A. The server remembers.** The server stores the last search and the cars shown. The model names
  only a change or a position, and code applies it.
- **B. Send the history to the model.** The last few messages go to the model each turn. This
  handles odder wording, but prompts get longer on a model that reads about 20 tokens a second. The
  model could also pick a car it was never shown.
- **C. Both.** The most capable option, but also the slowest and the most work.

**Choice:** A.

**How it works:**

- A `search_memory` row holds the last search and the IDs and titles of the cars shown, in card
  order. The browse button saves one too.
- The model sees the shown cars only as positions and titles, never IDs. It returns `refine` and
  `vehicle_refs`.
- A position past the number of cars shown is refused, so the model gets one repair and then
  falls back.
- `refine` merges the change onto the stored search, and the merged search is validated again.
- A car picked for a workflow goes in through the model's channel, so it still needs confirming.
- Comparisons are written by code from a fresh read of each car, because a comparison is all facts.

**Evidence:**

- 23 tests run against the real platform, and 20 of 20 deliberate breaks were caught.
- On the local model, 8 of 8 messages were read correctly. That is a small check.

**Consequences:**

- One small database write per search, and five short lines added to the prompt.
- Only the last list is remembered.
- Phrases such as "a cheaper one", "lower mileage", or "cheapest first" are not supported.

**Revisit if:** customers often refer back past the last list, or use relative wording.

---

## D-030: The model can only offer to cancel or change a booking

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** the audit found a verified customer typing "thanks, that's all". The model read it as
a cancel, and the customer was shown a cancel card for their real booking.

The machine accepts a workflow start only from the customer's channel. The engine started workflows
on the model's reading, so the event log recorded the model's choice as the customer's.

**Options:**

- **A. A button for cancel and change only.**
- **B. A button for every workflow.** One extra click on every request.
- **C. Keep as is.** Only correct the log.

**Choice:** A. When the model reads a cancel or change, the reply is code-written text and one
button, and nothing starts. Other workflows still start at once. Every start from a message now
logs a `workflow_from_message` note with source `llm`, and every offer logs `workflow_offered`.

**Why:** cancel and change act on a booking that already exists, so a misreading costs the most
there. A wrongly started test drive costs the customer one form they can ignore.

**Revisit if:** a misread start of another workflow causes real harm, or customers find the extra
click annoying.

---

## D-031: Operational logs are JSON lines on stderr, with no customer data

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** the brief asks for operational logging. There was only the per-session event table
and uvicorn's access log. Nothing recorded AI outages, dealership-system failures, write outcomes,
turn times, or server errors.

**Options:**

- **A. JSON lines on stderr.** Uses Python's standard logging, so Docker and terminals keep them.
- **B. A log table and inspector page.** Easy to browse, but it grows the database, and nothing
  outside the app can read it.
- **C. OpenTelemetry.** The most capable, but it needs a collector to be useful, and the brief
  allows no hosted service except an LLM.

**Choice:** A.

**Events:**

- `turn`: intent, how it was read, where the reply came from, degraded, car count, workflow
  status, and milliseconds.
- `llm_failure`: the failure kind, and whether the circuit breaker opened.
- `platform_failure`: method, path with IDs removed, attempts, and time, after retries.
- `write` and `write_interrupted`: the workflow and the outcome type.
- `grounding_rejected`: the kinds of claim that were rejected.
- `server_error`: path, exception type, and file and line.
- `startup`.

**Privacy rules, enforced by tests:**

- Each event has a list of allowed fields, and a test fails on any other field.
- No customer text, names, contact details, registrations, or references.
- A session appears only as a 12-character hash, because the session ID is a cookie.
- Exception messages are never logged, because they can quote input.
- The start-up line holds no keys and no database path.

**Evidence:** 17 of 17 deliberate breaks were caught, including adding customer text to a turn
line.

**Revisit if:** the service runs as several processes, or needs metrics and alerts. The metric
names in `docs/SCALING.md` would then be added.

---

## D-032: Docker makes its own pepper instead of using a committed one

**Date:** 2026-11-02. **Status:** accepted. The user allowed the change if the benefit was
substantial.

**Context:** the pepper keys the hash of booking references, which drives the lockout after
repeated failed identity checks. `compose.yaml` fell back to a committed value,
`local-development-only`. The brief says secret values must not be committed, and references are
short, so anyone who knows the pepper can reverse every stored hash. `run.py` already made a random
one.

**Options:**

- **A. Keep the committed fallback.** Nothing changes, but every Docker install shares a public
  pepper.
- **B. Require the person running it to set `WEBCHAT_PEPPER`.** Safe, but `docker compose up` would
  no longer work from a clean checkout.
- **C. Make one on first start.** `WEBCHAT_PEPPER_FILE` names a file, and the server creates a random
  pepper there once, readable only by its owner.

**Choice:** C. Each install has its own secret, nothing is committed, and the start command is
unchanged. A set `WEBCHAT_PEPPER` still wins.

**Consequences:**

- Docker keeps the pepper in its own volume, `northstar-webchat-secrets`, apart from the database,
  so a copy of the database alone does not reveal it.
- Anyone with access to the whole machine can still read both.
- Deleting that volume resets lockouts, and interrupts any cancel or change in progress.

**Evidence:** 5 of 5 deliberate breaks were caught: overwriting on restart, loose file permissions, a
fixed value, accepting an empty file, and not using the saved value.

**Revisit if:** the service is deployed where a secrets manager exists. It should supply
`WEBCHAT_PEPPER` directly.

---

## D-033: Ollama on the computer when it has the model, otherwise a model bundled in Docker

**Date:** 2026-11-02. **Status:** accepted. The user chose this option, after a first choice was
measured and failed.

**Context:** the user asked that a reviewer need not install anything. The AI needed Ollama on the
computer, and without it the chat ran in degraded mode. D-026 keeps customer messages on the
machine, so a hosted model was ruled out.

**First choice, measured and dropped:** `qwen2.5:3b` in Docker as the only model. It fits Docker's
default memory, but Docker cannot use a Mac's graphics chip. In the real chat, on 2 cores, about
half of the messages missed the 20-second limit. On 6 cores, replies took 16 to 28 seconds, and 3 of
8 still timed out. Writing replies was the slow part. Understanding a message took 2 to 6 seconds.

**Options, second round:**

- **A. Ollama on the computer if it has the model, otherwise the bundled model with 60 seconds.**
- **B. The bundled model for everyone, with 60 seconds.** Simple, but slow even for people with
  Ollama.
- **C. Back to Ollama on the computer only.** Fast, but no AI without an install.

**Choice:** A.

**How it works:**

- `LLM_FALLBACK_BASE_URL` and `LLM_FALLBACK_MODEL` name a second model.
- At start, the chat asks the first choice for its model list, waiting at most 2 seconds. If the
  model is not listed, or anything fails, it uses the fallback.
- The fallback is never sent `LLM_API_KEY`, so a hosted model's key cannot leak to it.
- Each has its own limit: `LLM_TIMEOUT_SECONDS`, 20 by default, and `LLM_FALLBACK_TIMEOUT_SECONDS`,
  90 by default (raised from 60 by D-045).
- Compose runs Ollama in a container, with no port opened on the computer, and a one-off service
  downloads the model. If the download fails, the chat still starts.
- The startup log line records `llm_choice`.

**Consequences:**

- Every first start downloads 4 to 5 GB, and uses about 10 GB of disk, for the model and its server.
  That happens even when the computer's Ollama is used.
- With the bundled model, a reply can take a minute or more, because one message can make up to four
  model calls.

**Evidence:** the same 8 messages through the real chat, on Docker's default 2 cores. Bundled: all 8
understood, none fell back, AI replies in 24 to 79 seconds. Ollama on the computer: all 8
understood, AI replies in 6 to 15 seconds. Replies written by code took 3 to 4 seconds with Ollama
on the computer, and 3 to 59 seconds with the bundled model.
- The choice is made once. Starting Ollama later needs `docker compose restart webchat`.
- The bundled model understands less. In the 15-message check from D-023 it scored 13 of 15,
  against 15 of 15 for `qwen3.5:9b`. Code still checks everything it says.

**Revisit if:** customer messages may leave the machine, so a hosted model could be the fallback, or
Docker gains graphics-chip access on Macs.

---

## D-034: A new question puts an unfinished form aside, behind a Continue button

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** an unfinished form or confirmation card stayed pinned under every later reply. The user
asked for it to go when a new question is asked, as in a real customer chat. They also asked to drop
the registration from the booking check. The platform requires the reference, surname,
registration, and phone, and rejects a lookup missing any one, so that part was not changed.

**Options:**

- **A. Hide it, and offer Continue.** The task is kept, and a button brings the form back.
- **B. Cancel the task.** Simplest, but a customer who asks a quick question loses what they entered.

**Choice:** A.

**How it works:**

- Every typed message or button press hides the form first. A `hidden_forms` row records it, so it
  stays hidden after a refresh.
- Every event applied to the task, accepted or refused, deletes that row in the same transaction.
  So a turn about the task, or an answer from a second tab, shows the form again.
- Only a form or a confirmation card can be hidden. Anything being sent, or of unknown outcome, is
  always shown.
- `View` gains `hidden` and `resume`, a label such as "Continue checking your booking".
  `POST /api/conversation/continue` shows the form again, without adding a turn or touching the
  task.

**Consequences:**

- Nothing about the task changes when it is hidden, so the machine's rules and expiry still apply.
- A message that answers the form, such as a typed registration, is treated as a new question.

**Evidence:** 15 server tests, 2 API tests, 5 widget tests, and 2 browser tests. 5 of 6 deliberate
breaks on the server and 4 of 4 in the widget were caught. The sixth showed a redundant check, which
was removed.

**Revisit if:** customers often type their details instead of using the form.


---

## D-035: A customer can cancel an unfinished task

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** found while building D-034. Starting a second task replied "Finish or cancel what
you're doing first.", but nothing in the chat could cancel. A customer had to finish the task or
wait for it to expire. The machine could already abandon a task safely, but only a test used it.

**Options:**

- **A. A Cancel button beside each form, card, locked message, and Continue button.**
- **B. Leave it as a known gap.**

**Choice:** A.

**How it works:**

- `POST /api/conversation/cancel` abandons the task only in the phases the machine allows:
  collecting, verifying, locked, and awaiting confirmation. In any other phase, including while a
  booking is being sent, it changes nothing and returns the current view.
- A cancel adds "That's cancelled, and nothing was sent to the dealership.", with the main menu, to
  the transcript once, even if Cancel is pressed twice.
- A cancelled card's token no longer confirms, and no write request is made.

**Evidence:** 7 API tests, 9 widget tests, and 2 browser tests. The machine tests already showed that
a confirmed write cannot be abandoned, and that the model cannot abandon anything. 4 of 4 deliberate
breaks in the widget were caught.

**Revisit if:** customers need to stop a write after confirming it.

---

## D-036: A New chat button starts a fresh session, and keeps the old one on the server

**Date:** 2026-11-02. **Status:** accepted. The user chose this option.

**Context:** the user asked that customers can start a new chat. The session cookie is HTTP-only, so
only the server can replace it.

**Options:**

- **A. A new session, with the old conversation kept on the server, unseen.**
- **B. The same, but the old messages and saved search are deleted.** More private, but support loses
  the transcript, and write records must be kept anyway.

**Choice:** A.

**How it works:**

- `POST /api/session/new` sets a new cookie, with the same `HttpOnly`, `SameSite=Lax`, and 30-day
  settings as the first.
- An unfinished form or card in the old session is abandoned first, so it does not linger.
- It is refused with 409 while a write is being sent or its outcome is unknown. Otherwise the
  customer would lose its result, or the Check again button for a booking that may exist.
- The widget's header has a New chat button, disabled at those times. It asks "Start a new chat?"
  before clearing anything, so a mis-tap loses nothing.

**Consequences:**

- Old conversations stay in the database until it is cleared. There is no retention limit yet.
- The customer cannot get the old chat back.

**Evidence:** 6 API tests, 6 widget tests, and 2 browser tests. 3 of 3 deliberate breaks on the server
and 4 of 4 in the widget were caught.

**Revisit if:** a retention policy is set, or customers ask to see past chats.

---

## D-037: FAQ replies use reviewed text, not model generation

**Date:** 2026-12-02. **Status:** accepted. The user chose option B.

**Context:** RAG sent general questions to the model with retrieved FAQ context. A CI regression
showed that the model could still return unsupported claims, contrary to D-027's deny-by-default
protection.

**Options:**

- **A. Restore D-027 strictly.** Use the code-written fallback for every no-tool turn, which is
  safest but leaves the FAQ data unused for customer answers.
- **B. Return an exact curated FAQ answer.** Use retrieval to select a reviewed entry, and have code
  return its stored answer without asking the model to write or paraphrase it.
- **C. Keep generative RAG.** Let the model answer from FAQ context and add grounding checks, which
  preserves flexible wording but cannot reliably establish that every claim is supported.

**Choice:** B.

**Why:** FAQ entries can provide reviewed source text, while the model must not author factual
claims without dealership tool results. Returning the selected entry verbatim preserves useful
FAQ answers without restoring the failure mode.

**Consequences:**

- A matched FAQ answer is returned exactly as stored and is marked as a template reply.
- Keyword fallback requires at least 60% of the query's meaningful words to match; unmatched
  queries keep D-027's code-written fallback and actions.
- Replies cannot adapt or paraphrase FAQ content. The curated entries do not replace live lookups
  for dealership-specific hours, availability, or other changing facts.

**Revisit if:** FAQ answers need personalization or broader phrasing support; any alternative must
keep factual claims authored by reviewed data or verified dealership results, not by the model.

---

## D-038: Bundle FAQ data in the Python distribution

**Date:** 2026-12-02. **Status:** accepted. The user chose option A.

**Context:** the Docker image installs a wheel, but a diagnostic wheel omitted both FAQ data files.
The loader then had no entries to retrieve and the chat returned its greeting fallback.

**Options:**

- **A. Declare FAQ JSONL and vector files as package data.** Small change that fixes wheels and
  Docker images while retaining the current file-based loader.
- **B. Refactor to `importlib.resources`.** More portable for resource-based loading, but broader;
  the vector cache would also need a writable location.
- **C. Copy the files separately in the Dockerfile.** A narrow container fix, but other installed
  wheels would remain incomplete.

**Choice:** A.

**Why:** the source files already live inside the package, and setuptools can include them directly.
This keeps the loader and container setup simple while fixing all wheel installs.

**Consequences:**

- Wheels include `data/*.jsonl` and `data/*.pkl`; a packaging test checks both assets.
- Rebuild the Docker image to pick up the corrected package contents.

**Revisit if:** FAQ storage moves outside the Python package or must be loaded from a non-filesystem
resource.

---

## D-039: Rank keyword matches by FAQ question and keywords

**Date:** 2026-12-02. **Status:** accepted. The user chose option A.

**Context:** after D-038 restored FAQ data in the Docker image, real-corpus tests showed that
incidental words in an answer could outrank the FAQ question that actually matched the customer.

**Options:**

- **A. Prioritize question and keyword matches.** Keep keyword fallback, weighting FAQ questions
  above keywords and answer text; add real-corpus regression cases.
- **B. Require semantic embeddings.** Improve paraphrase handling, but install a larger optional
  dependency and download its model in deployment.
- **C. Require near-exact questions.** Avoid broad matches, but send more customer questions to the
  generic fallback.

**Choice:** A.

**Why:** it fixes the observed ranking errors without a new runtime dependency or larger image,
while retaining keyword-only operation.

**Consequences:**

- Query coverage in an FAQ question ranks highest. Keywords can support a match; incidental
  overlap in answer text has little weight.
- Paraphrases and questions not covered by the curated data can still miss or retrieve an
  imperfect match.

**Revisit if:** real customer queries show that keyword ranking cannot meet relevance needs; any
embedding-based option must still work safely when its model is unavailable.

---

## D-040: Complaint FAQs offer a leave-a-message action

**Date:** 2026-12-02. **Status:** accepted.

**Context:** a customer who finds a complaint FAQ answer needs an obvious next step. The reviewed
answer points to leaving a message, and the existing workflow must remain explicitly customer
initiated.

**Options:**

- **A. Show only "Leave a message."** Matches the FAQ's stated next step and adds one clear action.
- **B. Also show "Request a callback."** Offers another contact route, but adds a choice the FAQ
  does not mention.
- **C. Show no contextual action.** Keeps the reply unchanged, but makes the stated next step less
  discoverable.

**Choice:** A.

**Why:** it makes the route already described by the reviewed answer available immediately, without
adding an unrelated choice or automatically opening a form.

**Consequences:**

- Complaint-category FAQ replies include the existing "Leave a message" action.
- Other FAQ categories remain unchanged. The message workflow starts only when the customer
  selects the action and continues through its existing safeguards.
- The suggestion depends on FAQ retrieval correctly identifying a complaint entry.

**Revisit if:** customer feedback shows that callback is a useful alternative or the complaint
  contact guidance changes.

---

## D-041: FAQ retrieval is keyword-only, read from `faq.jsonl`

**Date:** 2026-12-02. **Status:** accepted. The user chose option B.

**Context:** a check of "does the RAG model work" found the embedding path never ran. The shipped
`faq_vectors.pkl` held every entry with `embedding: None`, so the store loaded it, had no vector
matrix, and always used keyword matching without loading a model. `sentence-transformers` was only
an optional extra that neither Docker nor CI installed, and the startup log reported
`fallback=False`. The `.pkl` was also preferred over `faq.jsonl`, so edits to the reviewed FAQ would
not reach customers. Keyword matching missed common phrasing such as "I want to complain", "can I
pay monthly?" and "can I trade in my car?".

**Options:**

- **A. Make semantic search run.** Install `sentence-transformers` in the image, build real
  embeddings, and tune the similarity threshold. Best paraphrase handling, but adds roughly 1-2 GB,
  a model download, slower start-up, and a score threshold deciding which reviewed answer is shown.
- **B. Keyword-only, done properly.** Remove the embedding code and `.pkl`, read `faq.jsonl`
  directly, and fix paraphrase misses with tested matching rules and reviewed keywords.
- **C. Minimal honesty fix.** Keep behaviour, correct the log, test that `.pkl` matches `.jsonl`,
  and document the gaps.

**Choice:** B.

**Why:** with 19 reviewed entries returned verbatim (D-037), retrieval should be predictable and
testable. An ML stack would add weight and nondeterminism to a selection step that keyword rules and
a regression set cover.

**Consequences:**

- `faq.jsonl` is the only FAQ source; `faq_vectors.pkl`, `numpy` and the `rag` extra are gone. This
  supersedes the `.pkl` part of D-038.
- Matching ignores filler words ("want", "get", "tell", ...) and words that never pick a topic here
  ("car", "vehicle", "buy", "sell"), and merges simple plurals.
- A multi-word keyword counts only when all its words are in the message, so "BMW Value Service"
  no longer makes "BMW" alone a service-price match.
- Keywords "pay" (finance) and "guarantee" (used-car warranty) were added; answer text is unchanged.
- `tests/llm/test_rag_answer.py` holds real-corpus paraphrase and must-not-match cases. New
  phrasings are fixed by adding a failing case first.

**Revisit if:** real transcripts show misses that keyword rules and reviewed keywords cannot fix
without false matches, or the FAQ grows well beyond a few dozen entries. A semantic option must
still select a reviewed entry verbatim and fail safe when its model is unavailable.

---

## D-042: Manager's sales report from anonymous counts

**Date:** 2026-12-02. **Status:** accepted. The user chose options A and A (below).

**Context:** from a dealership manager's view, the webchat should drive car sales, but nothing
measured whether it did. Only three operational log events were written to stderr, and nothing kept
or counted them. Transcripts from the dealership's previous bot showed large leaks: 77
lead-capture attempts but only 28 enquiries sent, and 31% of chats outside opening hours. Measuring
comes before fixing.

**Options (approach):**

- **A. Report page and a stats table.** Code records anonymous counts in its own table, and a
  protected page shows the funnel. Always available to the manager, and history builds from launch.
  Needs a migration, a new page, and more code.
- **B. Report script over the logs.** Fastest, and the runtime barely changes, but someone must
  run it, it only sees logs Docker kept, and there is no page.
- **C. Report from existing tables.** History back to launch, but those tables hold customer data,
  and intent for non-booking chats is not stored.

**Options (access):** **A.** a key from an environment variable, entered as an HTTP Basic password;
**B.** local network only.

**Choice:** A (page and table), with access A (key).

**Why:** the manager needs a page they can open, and a separate table with a fixed list of
columns keeps customer data out by design rather than by careful querying.

**Consequences:**

- New `sales_stats` table (migration 0006): time, session hash, event, a code or stock name, and a
  short detail. Never message text, contact details, registrations, or the cookie.
- Recorded at the end of each turn (topic, FAQ hit or miss, make and model of cars shown), when a
  workflow starts, and when a write settles. Unknown write outcomes are not counted until settled.
- Button presses count as the topic they ask for. Unknown button IDs record no topic.
- Counting failures are logged as `stats_failed` and never break a chat.
- `GET /report` exists only when `WEBCHAT_REPORT_KEY` is set. A key shorter than 16 characters
  stops start-up. Responses are `no-store`, and every value is HTML-escaped.
- Leads are sent test drives, sales enquiries, part-exchange estimates, interest registrations,
  callbacks, and messages (callbacks and messages by department). Workshop bookings are separate.
- Only `persistence` touches the database; the counting lives in `analytics.py`.

**Revisit if:** the manager needs per-site figures, trends over time, or alerts; real traffic makes
the table large enough to need a retention job; or the report must be reachable without HTTPS.

## D-043: Sales dashboard prototype as a standalone demo app

**Context:** the manager asked for a polished sales analytics dashboard to show what the chat could
report. The real report (D-042) has only just started counting, so there is no history to show.

**Options (business shown):** **A.** Northstar car sales and workshop together; **B.** workshop only;
**C.** a generic garage.

**Options (location):** **A.** a standalone `dashboard/` app; **B.** pages inside the webchat server.

**Options (charts):** **A.** Recharts; **B.** hand-written SVG; **C.** a heavier library (ECharts).

**Options (car sales money):** **A.** pipeline value, the advertised price of cars in leads;
**B.** no money for car sales; **C.** estimated sales revenue.

**Choice:** A in each case: Northstar sales and workshop, a standalone app, Recharts, and pipeline
value labelled as not revenue.

**Why:** a standalone app can't affect the chat or the platform, and fictional data can be shaped to
show every state. Recharts is well known and accessible enough with table twins. Pipeline value is a
figure the chat actually influences; claiming sales revenue would overstate it.

**Consequences:**

- `dashboard/` is a React 19, Vite and TypeScript app on port 4030, with Vitest, Testing Library and
  jest-axe tests (data consistency, interaction, and an axe check per page).
- All figures come from one seeded list of conversations, so every page agrees. The last 30 days
  match the brief's numbers exactly.
- Every chart has a table view, status colours carry an icon and a label, and a banner says the data
  is fictional.
- No customer data: names are made up, emails use `example.com`, and phones use the 07700 900xxx
  drama range.

**Revisit if:** the real report has enough history to drive a dashboard, at which point the demo data
should be replaced by an API over `sales_stats`; or the manager needs it inside the webchat server.

## D-044: Service-advisor upselling, chosen and worded by code

**Context:** the manager wants the chat to act like a service advisor: when a customer books
workshop work, suggest one relevant, optional extra (MOT → interim service, tyres → wheel
alignment). It must respect a "no", work done recently, and safety concerns, and must not breach
the rule that the model never supplies prices or decides anything. The user's example exchange was
the quality baseline. Ours uses the platform's real prices (MOT from £54.99, interim from £189),
gives an itemised total with no invented discount, and is honest that the extra is a note, not a
second booking.

**Options and choices (each decided by the user):**

- **"Add to my booking":** **A. a code-written line in the booking's `notes`** (chosen); B. a
  second booking; C. a separate message to the service team. A platform booking holds one service
  type, and `notes` is its only free text, so A works without touching the platform. It is
  interest for the workshop to confirm, never a sale.
- **Prices:** **A. platform first, then the manager's indicative price** (chosen); B. manager's
  prices only. Live prices can't drift from the platform.
- **Manager settings:** **A. real, in the webchat behind the report key** (chosen, phase 4); B. a
  file edited by a developer.
- **Analytics:** both a demo section in the dashboard and real counts on `/report` (phase 5).

**How it works:**

- The model only reads signals in its existing call: `offer_reply`, `already_done`, `price_for`,
  `safety_concern`, and `own_vehicle`. There are no extra model calls.
- `upsell/engine.py` picks at most one offer per conversation, scoring relevance × priority, with a
  minimum threshold. It never offers after a decline, for work already requested, covered or
  recently done, or after a safety concern. Faults, recalls, and non-workshop questions get nothing.
- Every sentence is code-written. The manager's wording template may use only `{offer}`,
  `{description}`, and `{service}`, and is rejected if it contains pressure words ("must",
  "urgent", "don't miss"...). Code always adds "It's optional." and the price.
- A code safety screen (grinding, warning light, smoke...) backs up the model's flag. A safety
  concern gets code-written advice to avoid driving and an offer to book an inspection, never a
  sale.
- `own_vehicle` is repeated only if those words appear in the customer's message.
- A button press adds the note on the customer's channel. A typed "yes please" is the model's
  reading, so the note goes through the model's channel and comes back in the form for the
  customer to check. Either way, nothing reaches the platform until the customer confirms the
  booking card, which shows the note.
- Button ids `upsell:accept|more|decline:<offer>` are checked against the conversation's open
  offer, so a stale or forged id does nothing.
- State per conversation lives in `upsell_state` (migration 0007): codes only, plus the make and
  model the customer typed.

**Revisit if:** the platform gains multi-service bookings, at which point an accepted extra should
become part of the booking itself; or real counts show offers being declined most of the time.

## D-045: Bundled model limit raised to 90 seconds; offer rules sent only with an open offer

**Context:** after D-044, CI's Docker check failed. With no Ollama installed, the chat uses the
bundled `qwen2.5:3b` on 2 cores, with a 60-second limit. That check's turn took 44.8 seconds before
D-044. The upsell instructions and the five new interpretation fields made each turn about 20%
slower, so it ran out of time. Timed cold on the same model: old prompt 52s, trimmed prompt 62s,
leanest prompt 58s. The new fields themselves cost time, so trimming text alone cannot restore the
old margin.

**Options:**

- **A. Trim the prompt and raise the limit to 90 seconds.** Keeps the model's upsell readings, and
  restores a safe margin. A stalled turn on the bundled model takes up to 90 seconds to give up.
- **B. Trim harder and keep 60 seconds.** Passes with little margin, and the small model reads
  "already done", price questions, and the customer's car less reliably.
- **C. Keep the full prompt and raise the limit.** Best readings, slowest turns.

**Choice:** A, chosen by the user.

**Consequences:**

- `LLM_FALLBACK_TIMEOUT_SECONDS` defaults to 90 in the adapter, `compose.yaml`, and
  `.env.example`. The first choice model's 20-second limit is unchanged.
- The always-sent workshop section is two lines. The open-offer rules and their examples are added
  only when the context has an open offer.

**Revisit if:** the bundled model changes, CI runners get more cores, or customers on the bundled
model report waiting too long.

## D-046: Reviewed FAQ answers win for information questions

**Context:** live testing showed 13 of the 19 FAQ questions never reaching their reviewed answer.
The FAQ was only consulted when the model read a message as `other`. "How do I book a test drive?"
was read as a request and opened the form, and "What warranty comes with used cars?" opened a
sales enquiry. Upselling's price check also answered "How far in advance can I book an MOT?" with a
price. Retrieval itself was right for all 19.

**Options considered:**

- **A. Code only:** answer from the FAQ whenever it matches. Rejected, because "Book a test drive"
  matches "How do I book a test drive?" perfectly, so requests would stop working.
- **B. A model reading, `asks_info`, plus code rules for general lookups.** Chosen.

**How it works:**

- The model sets `asks_info` when the customer asks how something works, what is offered, or a
  policy, rather than asking for it to be done. With a matching FAQ, the reviewed answer is shown
  with the button for that task, such as **Book a test drive**. No form opens.
- The model did not set it reliably for lookups, so code also prefers the answer when the model
  reads a lookup with nothing specific in it: hours with no town, offers with no make, a car status
  with no car, the service list, or changing or cancelling a booking. In that case the message must
  closely match the FAQ's own question both ways (`resembles_question`), so "hybrids" or "any
  offers" still get live results. "Bolton on Sunday" or "Kia offers" stay live.
- A car question gets the reviewed answer and the real matching cars.
- Symptoms the code spots always get safety advice first. A safety flag from the model alone gives
  way to a matching answer, such as the recall one, and still stops offers.
- The upselling price reply needs price words and only prices services the customer named. A named
  price question ("How much is an MOT?") skips the FAQ and gets live prices.
- Keywords were added to seven FAQ entries for common rewordings. No answer text changed.

**Consequences:** checked live against the local model: 28 of 28 (all 19 questions and 9
rewordings) answered from the FAQ, on two runs, with upselling, safety, search, and hours
unchanged. Each model turn is slightly longer for the bundled model (D-045).

**Revisit if:** FAQ entries are added; each needs a test question, and possibly keywords.

## D-047: FAQ answers rewritten to describe only Northstar

**Context:** the 19 reviewed answers in `faq.jsonl` were copied from the anonymised transcripts of
another dealer. They named that dealer's sites and phone numbers (Larkfield, Thistlewick and
others), and described things Northstar does not offer or publish: a £99 online reserve, a "BMW
Value Service" price, a 72-hour complaints acknowledgement, and a Financial Ombudsman phone number.
One answer promised to look a car up by registration, which chat cannot do. Others listed makes
with electric cars and offers that Northstar's stock and offers don't have.

**Choice:** the user asked for every answer to be fixed. Each answer now states only what
Northstar's website, platform data, or chat actually do:

- Warranty: "minimum six-month warranty and roadside assistance" and delivery between sites, from
  the website.
- Offers: PCP and PCH, from the platform's published offers. No list of makes, because it changes.
- Electric and hybrid: no list of makes; the customer is offered live stock.
- Recall, Motability, reserve, deposit, and complaints: pointed to the right team through an
  existing action, with no invented procedure or timescale.
- Test drives: "confirmed straight away" is true, because the platform confirms them.
- No phone numbers in answers. They would drift from the platform, so customers are sent to the
  live opening-hours lookup, which shows them.

Each entry now lists its `actions`, and a test checks that every button an answer names is shown
with it. Tests also reject other dealers' names, phone numbers, and the removed claims.

**Revisit if:** the dealership reviews the wording, or publishes policies (reserve, complaints,
Motability) that the answers should state.

## D-048: Keep workflow forms behind an explicit open button

**Context:** starting a workflow immediately displayed every relevant missing field in the chat,
including while the customer was still asking questions. The customer asked for a short response
with a button to open the form when needed.

**Options:**

- **A. Keep showing the form as soon as a workflow starts.** No extra click, but it can crowd out
  the conversation.
- **B. Show the workflow response and an "Open form" button; reveal fields only after the customer
  clicks it.** Adds one deliberate click while keeping the conversation visible.
- **C. Collect each missing field conversationally, using the form only for fields that need it.**
  More natural for some tasks, but a broader workflow redesign.

**Choice:** B, chosen by the user.

**Why:** the customer should see task-relevant information without a form appearing on every
question, and should choose when to view or complete it.

**Consequences:**

- New and restored collecting/verifying forms stay collapsed until the customer selects **Open
  form**. A form already put aside by an unrelated question still uses its existing Continue button.
- The form continues to show the fields required for the active workflow; workflow validation,
  confirmation, and submission behavior are unchanged.
- Starting a task now says to open the form when ready, rather than asking the customer to fill
  fields that are not yet displayed.

**Revisit if:** customers find the extra click slows down completing a task, or research supports
collecting some fields directly in the conversation.

## D-049: Keep upselling performance as a separate session-only prototype

**Context:** the dashboard brief asks managers to explore recommendation outcomes, edit demo
recommendations, compare performance, and preview a scoring approach. Connecting this work to the
live chatbot would change the recommendation behavior that this dashboard is meant to measure.

**Options:**

- **A. Connect dashboard settings and scoring to the live chatbot.** Edits would have immediate
  operational effect, but would mix an experimental score with the rule-based engine and require
  persistence, authorization, and rollout controls.
- **B. Build a session-only dashboard prototype with fictional events.** It can demonstrate the
  requested analysis and manager controls, but edits reset on reload and results do not describe
  real customers.
- **C. Build a read-only dashboard backed by real chatbot events.** It would provide operational
  metrics, but requires event instrumentation, privacy review, persistence, and data-quality work.

**Choice:** B, chosen by the user.

**Why:** the requested first version is a safe clickable prototype. Keeping scoring separate avoids
changing the chatbot or introducing unapproved real customer data and persistence.

**Consequences:**

- Recommendations, conversations, and outcomes are fictional and generated in the dashboard.
- Edits, enablement, and scoring weights live only in app memory and reset on reload or demo reset.
- The scoring preview is explanatory only; the live chatbot keeps using its existing rule-based
  recommendation logic.
- Estimated additional value is illustrative and does not mean a booking was made or work completed.

**Revisit if:** the dealership approves a production analytics source and requests persisted
management controls or a separately tested change to live recommendation behavior.
