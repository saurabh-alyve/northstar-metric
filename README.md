# Northstar Metrics

Alyve Health's BI platform: D2C sales and Alliances channel dashboards. It follows the
shape of [Lighthouse Pro](https://github.com/Immunity-Health/lighthouse): a static React
single-page app with **no backend in this repo**. The browser signs in against the Laravel
API and reads the warehouse through its MCP data endpoint, scoped by the signed-in user's
bearer token.

## Run it

```bash
npm install
cp .env.example .env    # VITE_API_SERVER=protect, VITE_QUERY_MODE=sql
npm run dev             # http://localhost:5173
```

Sign in with the OTP flow, or open `http://localhost:5173/?token=<bearer token>` (the link
is the credential: it is stripped from the address bar on load, and validated by the same
`get-user` call every page load makes).

```bash
npm test                          # unit tests, no network
npm run typecheck && npm run lint
npm run build                     # static bundle in dist/
NS_TOKEN=... npm run check:queries   # runs every query against the live warehouse
npm run export:php                # writes dist-php/northstar_queries.php
```

## Stack

| | Northstar Metrics | Lighthouse Pro |
|---|---|---|
| UI | React 19, TypeScript, Vite | same |
| Charts | Recharts | Recharts |
| Tests / lint | vitest, eslint | same |
| Auth | OTP + token refresh + `?token=` links (`src/auth.ts`) | same |
| Data | `POST /api/mcp_data_tools` | same |
| Config | `public/config/nav.json` | `public/config/*.json` |
| Deploy | Static build on Vercel | same |

## Frontend and backend

There are two query modes, chosen by `VITE_QUERY_MODE`:

| Mode | Where the SQL is | Used for |
|---|---|---|
| `sql` | `src/queries/*`, bound in the browser (`queries/bind.ts`) and sent through the backend's `click-house-query-tool` | local development, today |
| `named` | registered in `immunity_web`; the browser sends only a key and parameters through `run-named-query-tool` | production |

The catalogue in `src/queries` is written in the same shape as `immunity_web`'s
`config/named_queries.php` (key, description, one statement with `{name:Type}`
placeholders, a spec per placeholder). `npm run export:php` turns it into a PHP file the
backend can merge, so moving to production is: generate the file, add it to `immunity_web`
as a new catalogue file, gate it with a Northstar permission, and set
`VITE_QUERY_MODE=named`. The frontend code does not change.

`queries/bind.ts` mirrors `NamedQueryService` (unknown params rejected, enums enforced,
numbers clamped, typed literals), so a query behaves the same locally as it will upstream.
`queries.test.ts` also checks every query against the SQL forms the backend's validator is
known to reject (`<=`, unspaced `<`/`>`, comments).

**Before production:** the SQL is bundled into the browser build in both modes, because
`pickParams` reads the parameter specs from the same objects. In `named` mode it is
unused, but a deployment that wants the SQL private should split the specs from the SQL.

## Ask Northstar (the chat)

A floating assistant on every dashboard, built the way Lighthouse's is: a rule-based
intent router with **no LLM and no model-written SQL**. A question is matched to an
intent, the intent picks catalogue queries, and the rows are worded, so every number
is one the dashboard shows.

- `src/chat.ts` is the engine; `askChat(scope, question)` is its only entry point (the
  seam where a hosted assistant service would go, with this as the outage net).
- `src/chatScope.ts` is what the dashboard publishes: the dashboard, date range,
  Compare with, measure and filters. Answers read the scope when a question is sent, and
  run the page's own queries with the page's own parameters, so they match it and cost
  no extra query when the page has already fetched them.
- `src/components/ChatWidget.tsx` is the panel: one transcript per dashboard and filter
  selection, word-by-word reveal, a thinking indicator, Stop, copy, regenerate and
  follow-up chips. In memory only.
- A comparison named in the question ("year on year", "vs last week", "yesterday")
  overrides Compare with for that answer.

It understands: a snapshot, totals and averages, a named category or channel, top
rankings, share, fastest growing and declining, comparisons (DoD, WoW, MoM, YoY),
the monthly trend, the busiest weekday, and (D2C) top programs and products.

## Structure

```
public/config/nav.json      sidebar sections and pages
src/config/dashboards.ts    one entry per dashboard: queries, filters, wording
src/queries/                the query catalogue (d2c, alliances), bind, shared fragments
src/warehouse.ts            the only place a query leaves the browser
src/analysis.ts             rows -> what the widgets draw (pure, tested)
src/windows.ts, dates.ts    date windows; any range, with or without data
src/pages/Dashboard.tsx     the generic dashboard page
src/components/             shell, filters, charts, tables, chat panel
src/chat.ts, chatScope.ts   the chat engine and the scope the page publishes to it
scripts/                    export-php, check-queries
```

D2C and Alliances are two configs of one page component. To add a dashboard: add its
queries to `src/queries`, an entry to `src/config/dashboards.ts`, and a page to
`public/config/nav.json`.

## Notes

- **Any date range.** The pickers have no limits. The comparison period is computed from the selection; ranges with no data
  show as zero.
- **Compare with.** One selector (DoD, WoW, MoM, YoY) sets the comparison period for the whole page: the selected date range moved back a day, a week, a month or a year. Every comparison follows it together with the date range: the KPI changes, the dotted trend line, the selected-period-vs-comparison chart, the summary-table comparison columns and the takeaways. The query returns it as the `cmp_*` window beside the selected one; there are no separate this-month windows.
- **Voluntary plans** are their own D2C category: any order whose product or program name contains "voluntary". They are taken out of whatever category the shared query would have put them in (or out of Others, which it excludes), so D2C category totals now differ from the shared query by design.
- **One query per widget family**, not per chart: `by_category` / `by_channel` feeds the
  KPIs, split, month comparison, table and takeaways at once. The backend caps results at
  1,000 rows, so every query aggregates in SQL.
- **Old periods.** The queries were run against 2024 and 2019 windows as well as recent ones (`npm run check:queries` does both). Legacy policies without a price attribute exist there, so the price casts are NULL-safe.
- **Totals match the BI queries.** For the same dates the D2C and Alliances queries return exactly the original BI queries' counts and sums, including the original `created_at` floor (D2C: 1 April of the financial year, applied per comparison window; Alliances: only the ID source's 1 April 2026 floor, as in the BI query). D2C is also reconciled against the shared Sales Performance query's category mapping, including the separate Cult Pro+One Pass category.
- **Cold warehouse.** The first query after a quiet spell can time out; the transport
  retries twice before showing an error.
- Alliances' ten-source policy union (nine sources plus BG CFH; Chola is dated by creation date) (`src/queries/alliance-union.ts`) is the original
  BI query with its commented-out date floors replaced by the requested window.
