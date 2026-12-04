# Known limitations

Gaps in the Northstar Motors webchat, kept up to date as work proceeds. Nothing has been built yet,
so these are the gaps already known from `docs/PLATFORM-NOTES.md` and `docs/DECISIONS.md`.

## Platform behaviour we cannot change

- A workshop slot released by cancellation can never be rebooked. Chat hides the slots it knows
  about, but a slot cancelled elsewhere is found only when a booking fails (D-007).
- A platform reset is not detected, so the unbookable-slot table can hide good slots until their
  date passes (D-007).
- A reset also removes records that stored conversations still refer to.
- The platform has no attempt limit on lookup. Ours protects only requests that pass through chat
  (D-008).
- `GET /admin/api/summary` returns customer records with no key, with CORS open to all origins.
- The platform's request log keeps free text unredacted, so details typed into notes or messages
  are stored there (D-017).
- A new booking can be made in a slot with a past date, and past slots stay listed. Chat filters
  them, but the platform does not.

## Missing from the platform

- No privacy notice exists, only a contact address. Chat's statement is factual and has not been
  legally reviewed (D-011).
- Test drives cannot be found, amended, or cancelled. Chat can only send a request to sales, and
  bookings from other sessions cannot be seen (D-014).
- Registration and contact details on a workshop booking cannot be amended.
- Part-exchange estimates do not check that the vehicle is real.
- Vehicle state cannot be changed through the API, so stale-availability handling is tested only
  with mocks.

## Differences from the website or platform

- Chat offers fewer slots than the platform, because it hides those outside department hours
  (D-010).
- Chat does not show used-car monthly prices, though the website does (D-012).
- Only vehicles have stable website links. Offers and services do not.

## Dealership client

- A booking 500 is reported as `SlotUnbookable`. The platform source rolls back on that error, but a
  500 alone cannot prove nothing was saved, so a real booking could exist in a rare fault (D-020).
- After a lost `PATCH` or `DELETE`, a re-read could run before the request lands, and report "not
  applied" for a change that then happens. Chat should re-read before acting on that result.
- The 12 second limit is checked between attempts, so one slow attempt can run past it by up to its
  own 5 second timeout.
- `Retry-After` is read as a number of seconds only. The platform never sends it today.
- The client does not stop an amendment changing site or service. It reports the change, and the
  policy engine must enforce D-009.
- D-007's unbookable-slot table, D-008's attempt limits, and D-010's hours filter are not built
  yet. The client supplies the data they need.

## Product not built yet

Against the brief, these do not exist yet:

- Offers shown as links, because the website has no offer pages.
- Alerts and operational metrics. Operational logs exist (D-031), but nothing alerts on them, and
  the metric names in `docs/SCALING.md` are not built. The sales report (D-042) counts customer
  outcomes, not service health.

## Sales report

- Counts start when the report is installed. Earlier chats are not included.
- It is anonymous, so a form started but not sent cannot be followed up with that customer.
- "Outside sales hours" uses fixed Mon-Fri 9-6 and Sat 9-5 UK time. Bank holidays and per-site
  hours are ignored.
- "Most shown cars" counts cars the chat displayed, not what customers asked for. A model that is
  out of stock never appears, however often it is asked about.
- A buying conversation is judged from the model's reading of each message, so a misread message
  is counted under the wrong topic.
- A cancel or change confirmed only by a later read-back, after a lost response, is not counted.
- Requests to speak to a person are not counted; the chat has no such intent yet.
- The key is checked on every request, with no lockout after wrong guesses, and HTTP Basic sends it
  in every request, so it must be served over HTTPS outside local use.
- Rows are never deleted, so the table grows by a few rows per message.
- Logs go to stderr only. Keeping and rotating them is left to Docker or whatever runs the server.

## Sales dashboard prototype (D-043)

- Every customer, conversation and figure is fictional demo data, generated with a fixed seed. Nothing
  is connected to the webchat or the platform.
- Money figures are estimates: workshop value uses demo prices, which differ from the platform's
  service prices, and sales pipeline is the advertised price of cars in leads. Neither is revenue.
- Insights are pre-written rules over the demo data, not model analysis.
- Light mode only. Tested in jsdom plus screenshots at 1440px and 390px, not on real devices or
  screen readers.
- The production bundle is about 787 kB (228 kB gzipped, mostly Recharts), over Vite's 500 kB warning.
- "Mark as contacted", plans and dismissals are kept in memory and lost on reload.

## Upselling performance dashboard prototype (D-049)

- Recommendations, interactions, and chatbot examples are fictional; the page is not connected to
  live chatbot events or dealership data.
- Manager edits, enable/disable changes, comparison selection, and scoring weights are session-only
  and reset on reload or demo reset.
- The scoring preview does not affect the live rule-based chatbot. No recommendation is selected or
  changed based on the displayed scores.
- Estimated value is an illustrative estimate from accepted demo events, not revenue, a confirmed
  booking, or completed work.
- The prototype has automated UI/accessibility checks but has not been evaluated by dealership
  managers or with real assistive technology.

## FAQ answers (D-041, D-046)

- The answers were rewritten from Northstar's own website and platform data (D-047), but have not
  been reviewed by the dealership. The MOT timing rule is general UK guidance.
- Phone numbers are not in the answers; customers are pointed to the live opening-hours lookup.
- Rewordings far from an entry's question and keywords still miss, and get the menu.
- Whether a question asks for information depends partly on the model's reading, which varies
  between runs.

## Upselling (D-044)

- An accepted extra is a line in the booking's notes. The workshop must read it, and nothing on the
  platform marks it as a separate job or adds its price.
- Prices are starting prices. Extras the platform doesn't sell use the manager's indicative price.
- Offers come from fixed rules and weights, not learned from what customers accept.
- Only an offer made after a typed message is checked. Choosing the service in the form, without
  typing, gets no offer.
- The safety screen is a keyword list. It errs towards caution, so a word like "puncture" stops an
  offer, and a symptom described in other words relies on the model's flag.
- The live webchat's manager settings page and upsell counts on its `/report` are not built yet
  (phases 4 and 5). The separate analytics prototype is D-049.

## Running on other computers

`.github/workflows/ci.yml` runs on every push, on real Windows, Linux, and macOS machines with Intel
and ARM chips, across Python 3.11 to 3.13 and Node 20 to 24. It covers every automated check,
`run.py`, and Docker on Linux. Gaps:

- Docker Desktop on Windows and macOS is not covered, because those build machines cannot run it.
- Browser tests run in Chromium on every machine, and in WebKit (Safari's engine) and Firefox on
  Linux only.
- The Linux Ollama setup in `webchat/README.md` has not been tried.
- AI reply speed depends on the computer. Only one machine has been measured.
- Machines with no Docker, and no Python 3.11 or Node, cannot run it at all.
- Old or 32-bit systems, and phones as a server, are not supported.
- Ports 4010, 4173, and 4020 are fixed, as the brief and the platform set them.
- The root `README.md` does not mention port 4020 or `run.py`, and was left unchanged on request.
  `WEBCHAT.md` beside it covers them instead, so a reader has to notice a second file.
- Docker makes its own pepper and keeps it on the same machine as the data, in a separate volume.
  No secrets manager is used (D-032).

## Widget

- The workflow buttons appear only before a conversation starts, or when the model is down. After
  that a customer starts another task by typing, which needs the model.
- Optional fields are not marked on screen. A required field is enforced, and an optional one is not.
- A cancel card shows the booking reference, service, and place, but not the appointment time.

- Tested in Chromium, WebKit (Safari's engine), and Firefox, with phones simulated by screen size and
  touch. No real phone, tablet, or screen reader has been tried. Accessibility checks are automated,
  and automation finds only some problems.
- Phones were simulated at one size, 390 by 740. Landscape, tablets, and very small screens have
  not been checked.
- A phone can only reach the chat if the computer running it is reachable on the network. Running
  it for real customers needs hosting, which this repository does not set up.
- The open panel covers part of the page behind it, including inside the vehicle dialog.
- Form field errors are general, and do not yet point at the field that failed.
- Customers cannot abandon a workflow from the widget, and there is no button to delete a chat (D-017).
- A form that needs a car lists up to 50 cars as a plain dropdown.
- A comparison is plain text. There is no table view for it.
- Stored stream events are not yet removed by the 30-day retention rule, because that job is not built.

## Scaling

- The concurrency gate, read cache, and per-session lock are per process (D-024).
- Vehicle cards can be up to 30 seconds out of date. Writes always recheck live data.
- `docs/SCALING.md` names metrics to add. None exist yet.

## LLM and grounding

- Memory holds only the last list of cars and the search behind it (D-029). Older lists, and
  wording such as "a cheaper one" or "lower mileage", are not understood.
- Cars can be compared only after they have been shown. "Compare the BMW X3 and the Volvo XC40"
  with nothing on screen gets an explanation, not a comparison.
- The model matches a car named by make, such as "the volvo", to a position. With two Volvos on
  screen it may pick the wrong one. If it starts a workflow, the customer still confirms the car.
- Stored search memory is not covered by the 30-day retention rule, because that job is not built.
- Only cancel and change are offered as buttons (D-030). A misread message can still open the form
  for another workflow, though no workflow can write without a confirmation.

- Greetings, small talk, and questions without a relevant FAQ match use fixed code-written text
  (D-027), so those replies can feel repetitive. Matched FAQ replies use the exact curated answer
  (D-037); they cannot adapt to a specific dealership or provide live hours or availability.
- Only complaint-category FAQ matches suggest the "Leave a message" action (D-040); the suggestion
  can be missed when heuristic FAQ retrieval does not find the complaint entry.
- FAQ retrieval is keyword-only (D-041): there is no semantic model. Phrasings not covered by
  question words or reviewed keywords miss, e.g. "I'm unhappy with my service" or "is my car under
  recall?". A matched entry may not answer every detail. FAQ text is not a substitute for live
  platform lookups.
- Generic words can pick a plausible but wrong entry: "what are your prices?" matches the
  service-price FAQ, and "PCP" matches the new-car offers FAQ rather than finance. FAQ lookup only
  runs for messages the model classifies as "other", which limits but does not prevent this.
- Retrieval regression cases are written by us, not drawn from real customer transcripts.
- The restricted-topic list (D-027) is a short list of words, so a claim in other words can pass on a
  turn that does have tool results.
- The validator checks values, not relationships. A real price attached to the wrong car passes.
- Model years, mileage, colours, and bare web domains are not checked.
- A customer's own stated budget passes only if the model also put it in the search filter.
- Rejected text is not stored, only its kinds, so labelling false positives needs a deliberate run.
- Accuracy figures come from 30 messages that were also used for tuning, so they are optimistic.

## Confirmation-gated writes

Pinned by strict expected-failure tests in `tests/writes/test_failure_injection.py`:

- A 500 returned after the platform really saved a booking is reported as `SlotUnbookable`, so the
  customer is told to choose another time while a booking exists.
- A customer who moves on from an unknown write can make a second booking for another time. The
  first may also exist, and parked workflows are never reconciled.
- A slow amend or cancel can land after its read-back, so the customer is told it did not apply when
  it did.

Also known:

- A change of service in an amendment is refused for now (D-022, departing from D-009).
- A keyed write older than 15 minutes is left unknown after a restart. "Check again" resends it, and
  that resend can create the booking if the original never landed, because the platform has no
  read-only way to look up a request by key.
- Only one server process may run. Recovery assumes nothing else is in flight.
- Crash tests cover process death, not power loss or disk failure.
- The confirmation token is stored unhashed in the session row, so reading the database and holding
  the session cookie would be enough to use it.
- Customers cannot resume a parked workflow, and prompts still use internal slot names.

## Workflows

- A booking check asks for the registration as well as the reference, surname, and phone. The
  platform requires all four and rejects a lookup without any one, so it cannot be dropped.
- New chat keeps the old conversation in the database, with no retention limit, and is unavailable
  while a request is being sent or its outcome is unknown (D-036).
- Cancel only works before anything is sent. Once a customer confirms, the booking cannot be
  dropped from the chat, and a sent booking needs the cancel workflow (D-035).
- A form put aside by a new question comes back only through its Continue button. The model is not
  asked whether a message continues the task, so "my reg is AB12 CDE" typed as a message is read as
  a new question.
- New or restored workflow forms start collapsed behind **Open form**. Once opened, the workflow's
  relevant missing fields are still shown together; the chat does not collect them one at a time.
- A value counts as `user` if it appears in the customer's message, even if they meant something
  else by it. Internal IDs do not match customer wording, so they stay `inferred` and get confirmed.
- A reference locked in another session also locks the current session until that lock ends, so a
  different booking cannot be looked up during that time.
- The exhaustive walk uses a fixed event catalogue at one fixed time. Time-based behaviour is
  covered by named tests and the random sequences, not by the walk.

## Local LLM

- A model turn takes a median of 6.8 seconds on an M1 Pro, longer after a regeneration (D-023).
- Customers share one local model, so simultaneous chats queue (D-019).
- Replies can be plainer, and template fallback more common, than with a stronger hosted model.
- Without Ollama on the computer, the chat uses a smaller model bundled in Docker. It needs no
  install, but AI replies took 25 to 80 seconds on Docker's default 2 cores, and it understands
  less (D-033). In one check it answered "is the second one still available?" without naming the
  car, and showed stray markup in a reply.
- The first Docker start downloads 4 to 5 GB and uses about 10 GB of disk, even when the computer's
  Ollama is used instead. Most of the Ollama image is graphics-card libraries a Mac cannot use.
- Which model to use is decided once, at start. Starting Ollama later needs a webchat restart.
- With the bundled model, a message that needs several model calls can take over a minute.
- Model accuracy comes from a 15-case check, not a proper evaluation.
- The bundled model waits up to 90 seconds before giving up on a turn (D-045). Upselling made
  each turn about a fifth slower on it.

## Not yet verified

- The widget's behaviour inside the vehicle dialog, which needs a real browser (D-015).
- Whether platform slots are true UTC or UK wall-clock times (D-010).
- Reliability of Colima on macOS 27, beyond two successful runs (D-018).
