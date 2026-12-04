# Northstar sales dashboard (prototype)

A clickable prototype of a sales analytics dashboard for Northstar Motors' chat. **Every customer,
conversation and figure is fictional demo data.** It is not connected to the webchat or the
dealership platform. See D-043 and D-049 in `docs/DECISIONS.md` and the limitations in `docs/LIMITATIONS.md`.

## Run it

```sh
cd dashboard
npm install
npm run dev        # http://localhost:4030
```

## Check it

```sh
npm run check      # TypeScript
npm test           # data consistency, interaction and accessibility tests
npm run build      # production build in dist/
```

## What's inside

- `src/data/demo.ts`: seeded generator for two years of conversations. The last 30 days are pinned
  to the brief's figures.
- `src/data/metrics.ts`: every number on every page is derived from that one list.
- `src/data/insights.ts`: rule-based insight cards with plain-English figures.
- `src/data/upselling.ts`: fictional recommendation and interaction events, metrics, and scoring
  preview calculations.
- `src/pages/`: Overview, Sales, Services, Leads, Chatbot, Upselling, Insights and Settings. The
  Upselling page demonstrates filters, comparisons, session-only recommendation edits, and a
  non-operational scoring preview. The Settings page has demo controls for slow loading and a
  simulated error.

Money is always an estimate: workshop value is the demo price of confirmed bookings, and sales
pipeline is the advertised price of cars in leads. Neither is collected revenue.
