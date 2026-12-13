# M7 · Management overview

Status: **posted to Max 2026-12-13**; building under his "Skip m5 and move up to m8 incl", so the plan questions below run on their defaults until he answers. No new dependencies (Recharts is already behind `src/ui/charts`).

- **Branch:** `claude/m7-overview` (dev head e14fa44, M0 to M4 and M6 merged). PRs into the dev branch, about one per two phases.
- **Sources:** [ROADMAP M7](../../docs/ROADMAP.md#m7-management-overview) (the contract); PRD persona "Administration / management"; ARCHITECTURE 4.1 rule 3 (`v_public_*` exception), 4.2 `reporting` row, 3.5 jobs, 3.6 outbox; DATABASE sections 8 and 10 (`lift_readonly`); DECISIONS OQ-08, ADR-029, ADR-039, ADR-053, ADR-059. Next free ADR: **ADR-060**.

## What M0 to M6 already give us

- Kernel and worker: `authorize`/`can`, outbox `emit`, deterministic `jobId`, `processed_event`, `systemActor`, `alertAdmins`. pg-boss starts with `schedule: true` but nothing calls `boss.schedule()` yet; the only nightly work is an hourly `setInterval` (`paidTotalsCheck` after 02:00 Chisinau).
- Billing: `billing.period.closed.v1` / `billing.period.reopened.v1` (no subscribers yet); `selectReceivables` (outstanding, overdue at read time, oldest overdue, credit per client); `/billing/receivables?f.status=overdue|open|credit`.
- Money: `roundDiv` in `platform/money/arith.ts`; charts take bani as safe integers.
- UI: `KpiCard` (with `href`), `LineChart`, `BarChart`, `DonutChart`, `Sparkline`, `DataTable` with URL state, `FilterBar`, `Alert`, `Card`, `DescriptionList`, `MoneyText`, `DateText`, `StatusBadge`.
- Approved layout: the dashboard mock Max approved on 2026-12-11 (`src/dev/preview/screens/dashboard-screen.tsx`): KPI row, billed-vs-collected bars, idle-days line, fleet donut, attention list. M7 fills it with real data.
- Drill-down targets: `/billing/receivables` (`f.status`), `/billing/milestones` (`tab`), `/bank/transactions` (`tab`), `/procurement/requests` (`tab`), `/sales/contracts` (`tab`), `/sales/approvals`, `/servicing/idle-periods`, `/servicing/parts`, `/billing/periods/[month]`, `/projects` and `/sales` (no filters yet).

## Scope

In: a `reporting` module (each owning module publishes `v_public_*` views; materialized views in schema `reporting` only over those; refresh nightly, after a month is closed or reopened, and on request). One page `/overview` with eight cards: open problems, debtors, creditors, overdue totals, idle elevators, project stages, accounting brief, new leads and pipeline; plus a 3-month budget forecast, last refresh time and "Refresh now". Every figure links to the list that produced it (missing filters added in phase 6). New permission for the page, each card also gated by its source module's read permission. ro/ru/en, axe light/dark and phone.

Out: supplier payables (no supplier invoices or purchase prices until M8), paid state on sales milestones (M8), automatic legislation tracking (OQ-08 default), exports, email digests, per-department dashboards, ad-hoc reports.

## Docs and code that disagree (fixed in the phase named)

1. No `v_public_*` view exists yet; `lift_readonly` holds nothing (1).
2. ARCHITECTURE 4.1 rule 6 promises a CI grep for cross-schema SQL; none exists. Add `scripts/check-sql-boundaries.ts` (1).
3. `lift_owner` owns materialized views, so `lift_app` can't `REFRESH`: refresh goes through a `SECURITY DEFINER` function (2).
4. ARCHITECTURE 3.5 lists `billing.overdue-scan` and `efactura.sync-status`, and 4.4 names `worker/schedules.ts`; none exist. Overdue stays computed at read time (5).
5. `billing.payment.recorded.v1` / `billing.statement.overdue.v1` exist only in docs; refresh runs on month close/reopen, nightly and on request (5).
6. ARCHITECTURE 4.1 rule 5 says `fn(ctx, input, tx?)`; code uses `fn(db, ctx, input, deps)`. M7 follows the code.
7. `(app)/page.tsx` is a placeholder; FRONTEND-ARCHITECTURE calls it the operations dashboard (7).
8. "Creditors" and "budget forecast" have no data definition; defaults below use only data that exists.
9. ARCHITECTURE 4.2 `reporting` API names get replaced by the real ones (8).

## Definitions (defaults; see questions)

| Figure | Data | Freshness | Link |
|---|---|---|---|
| Open problems (one count each) | stale/needs-regeneration statements; e-Factura `failed`/`rejected`/`unknown`; bank lines unmatched or suggested; reported idle periods and requested parts; ordered purchase requests past `expected_on`; offers awaiting approval; milestones due; open project tasks past `due_on` | live (plain views) | billing month page, `/bank/transactions?tab=review`, `/servicing/idle-periods`, `/servicing/parts`, `/procurement/requests?tab=ordered&late=1` (new), `/sales/approvals`, `/billing/milestones?tab=due`, `/projects?f.overdue=1` (new) |
| Debtors | outstanding on approved statements per client, aging 0–30, 31–60, 61–90, 90+ days past due, top 5 | as of refresh; overdue judged on today's date | `/billing/receivables?f.status=overdue`, rows to the client |
| Overdue totals | sum past due and number of clients | as of refresh | same |
| Creditors | (a) credits owed to clients (overpayments, unallocated payments); (b) open supplier orders, count per supplier (no amounts exist); (c) last month's outgoing payments by bank category, excluding own transfers | as of refresh | `?f.status=credit`; `/procurement/requests?tab=ordered`; `/bank/transactions?tab=debits&category=&month=` (new) |
| Idle elevators | open idle periods: count, how many affect the fee, days stopped; idle days per month over 12 months | count live, chart as of refresh | `/servicing/idle-periods?tab=open` (new tab, `listOpenIdlePeriods`) |
| Project stages | active and on-hold projects per stage | as of refresh | `/projects?f.stage=&f.status=active` (new) |
| Accounting brief | last closed month, current month status, draft/approved/uploaded/signed counts, billed vs collected over 12 months, next dated VAT rule change (OQ-08 default) | as of refresh | `/billing/periods`, `/billing/settings/vat` |
| New leads and pipeline | opportunities created in the last 30 days by source; open pipeline per stage with estimated value | as of refresh | `/sales?view=list&f.created=` and `f.stage=` (new) |
| Budget forecast (current month + 2) | inflow: contracted net servicing fees in effect on the 1st (expected the month after service); open receivables not yet overdue by due month; sales milestones (`date` by month, due signing/stage in the current month, undue stage milestones shown apart as "unscheduled"). Outflow: 3-month average of categorized debits per category (`roundDiv`). Net = in − out; overdue shown as "at risk", outside the forecast | computed at read time by the pure engine | `/billing/periods`, receivables, milestones, bank debits |

Gaps stated on the page and in ADR-060: no supplier payables or purchase prices until M8; no paid state on milestones until M8; fees stored net (no VAT in the fee line); uncategorized debits shown as a separate count.

## Data model

Hand-written SQL, one migration per owning module. Every view `GRANT SELECT TO lift_readonly, lift_app`; no IDNO, IBAN, contacts or bank counterparties.

| Migration | Views |
|---|---|
| `0039_billing_public_views` | `v_public_receivable`, `v_public_client_credit`, `v_public_period`, `v_public_efactura_problem`, `v_public_vat_rule` |
| `0040_servicing_public_views` | `v_public_idle_period`, `v_public_open_item` |
| `0041_register_public_views` | `v_public_client` (id, name, archived), `v_public_fee` (servicing contracts only) |
| `0042_bank_public_views` | `v_public_transaction` (date, direction, amount, status, category) |
| `0043_projects_public_views` | `v_public_project`, `v_public_open_task` |
| `0044_procurement_public_views` | `v_public_request` |
| `0045_sales_public_views` | `v_public_opportunity`, `v_public_offer_pending`, `v_public_milestone` |
| `0046_reporting_foundation` | schema `reporting`, `refresh_run` (append-only), materialized views with the unique indexes `CONCURRENTLY` needs (`mv_receivable_by_client_due`, `mv_client_credit`, `mv_billing_month`, `mv_idle_by_month`, `mv_project_stage`, `mv_open_supplier_order`, `mv_bank_month_category`, `mv_sales_leads_by_week`, `mv_sales_pipeline`, `mv_milestone`, `mv_fee_version`), created `WITH NO DATA`; `reporting.refresh_all(trigger) SECURITY DEFINER` (empty search_path, lock/statement timeouts, advisory lock → `skipped`, plain refresh on first fill then `CONCURRENTLY`, writes the run row; EXECUTE only to `lift_app`) |

Drizzle declares only `reportingSchema` and `refreshRun`; views are read with the `sql` tag. Migration numbers may collide with the company-directory branch (draft PR #5): renumber there, never hand-merge the journal.

## Permissions

| Code | Allows | Roles |
|---|---|---|
| `reporting.overview.read` (sensitive) | `/overview` and its nav item; each card also needs its source permission (`billing.read`, `bank.read`, `servicing.read`, `projects.read`, `procurement.read`, `sales.read`, `sales.contract.read`); links only when the target opens | management, admin |
| `reporting.refresh` | "Refresh now" (audited `reporting.refresh.request` + outbox event) | management, admin |

## Jobs

`reporting.refresh` (retry 2, delay 60 s, expire 300 s, dead letter, `stately` policy so bursts collapse; `QueueSpec` gains `policy`), on `billing.period.closed.v1`, `billing.period.reopened.v1`, `reporting.refresh_requested.v1`, and a nightly pg-boss schedule at 02:30 Chisinau. Runs as `systemActor("worker:reporting.refresh", ["reporting.refresh"])`; a failure writes a `failed` run row and the last retry alerts admins. Fallback if `boss.schedule` misbehaves: the existing hourly nightly hook.

## Phases

| # | What | Exit check |
|---|---|---|
| 1 | Public views `0039`–`0045`, `scripts/check-sql-boundaries.ts` in CI, `roles.test.ts`: `lift_readonly` reads only `v_public_*` | view contract tests (`tests/integration/public-views.test.ts`), no PII columns, the check fails on a fixture; database review |
| 2 | Reporting foundation `0046`, module skeleton, permissions, ARCHITECTURE row | first refresh fills all; concurrent refresh under a reader; second call `skipped`; `lift_app` can't refresh directly; database and security review |
| 3 | Pure engine `reporting/engine/{aging,forecast,problems}.ts` in the pure-engine lint block | golden forecast cases, property tests, ≥ 90 % lines |
| 4 | Service `getOverview` (cards gated per permission, `today` from the clock), `getRefreshStatus`, `requestRefresh` | RBAC per card, 404 without the page permission; security review |
| 5 | Worker: queue, handler, subscriptions, schedule, failure row, alert | month close → one run; three quick requests → at most two runs; a failing view keeps old data readable |
| 6 | Drill-down filters: `/projects` `f.stage`, `f.status`, `f.overdue`; `/sales` list `f.stage`, `f.created`; `/servicing/idle-periods?tab=open`; `/bank/transactions` `category`, `month`; `/procurement/requests` `late=1`; billing month page `show=stale` if missing | component tests, URL round trip, old links unchanged |
| 7 | `/overview` page (`OverviewScreen` in `modules/reporting/ui`, existing `@/ui` components only), nav "Overview", `/` redirects holders there, "As of" + "Refresh now", stale banner over 26 h, ro/ru/en | component tests; e2e ro (close a month, page refreshes, every link opens a list with the same count), axe light/dark and phone; **demo checkpoint 1** |
| 8 | Demo data `scripts/seed/demo-reporting.ts` (categorized demo debits, one closed past month), `--scale 3` EXPLAIN check, reviews, docs, PROGRESS, ROADMAP | refresh < 10 s and `/overview` p95 < 300 ms at scale 3; **demo checkpoint 2** |

PRs: A = 1–2, B = 3–5, C = 6–7, D = 8. Test-first; database review on 1–2, security review on 2, 4, 5, typescript review on every PR.

## Test plan

- Unit: aging bucket edges (day 30/31, due today is not overdue); forecast golden cases (fee ending mid-forecast, contract starting next month, each milestone kind, empty bank history, average rounding); problem ordering and zero suppression.
- Integration: view contracts and grants; boundary script; refresh (first fill, concurrent under a reader, skip under lock, failure keeps old rows); `getOverview` RBAC per card; refresh on month close through the relay; schedule registered once; overdue judged on the injected date.
- Component: `OverviewScreen` (hidden cards, links only when allowed, stale banner, money via `MoneyText`); phase 6 filters.
- E2E: `tests/e2e/overview.spec.ts` (ro and ru, axe light/dark, phone).
- Coverage floor: 90 % lines on `reporting/engine`.

## Risks

- Refresh locking: only the first fill is plain; later refreshes are concurrent; advisory lock plus `stately` queue; timeouts on the function.
- Stale data: "As of" on the page, live problem counts, overdue at read time, "Refresh now", stale banner and admin alert on failure.
- Privilege through reporting: materialized views are owner-rights, so reads only after `authorize` plus per-card source permissions; views leave out PII; spend still needs `bank.read`.
- Contract drift: view contract tests; views owned by their module; expand/contract for changes.
- Performance at scale 3: small views; EXPLAIN in phase 8.
- Wrong definitions: isolated in the pure engine; asked early.

## Proposed ADR-060

Modules publish read-only `v_public_*` views (column contract, no PII); `reporting` builds materialized views only over them; refresh through `SECURITY DEFINER reporting.refresh_all` (concurrent after the first fill, advisory lock, runs recorded); triggers month closed/reopened, nightly 02:30 Chisinau, manual; queue counts live, trends/debtors/forecast from materialized views, overdue at read time; forecast and aging in the pure engine; permissions `reporting.overview.read` and `reporting.refresh` on top of per-card source permissions; default creditor and forecast definitions with gaps listed; OQ-08 stays on its default; CI check for cross-schema SQL.

## Docs to update

ARCHITECTURE (4.2 reporting row, 3.5 jobs and the missing ones, 4.1 rule 6), DATABASE (reporting section, module views, `lift_readonly` grants), SECURITY (permissions, refresh account), FRONTEND-ARCHITECTURE (`/overview`, home redirect, filters), UI-COMPONENTS (reporting screens), TESTING, DEPLOYMENT (nightly schedule), DECISIONS (ADR-060, OQ-08 note), ROADMAP, PROGRESS.

## Questions for Max (default in brackets)

1. What does "creditors" mean to you? (Credits we owe clients, open supplier orders by count, last month's outgoing payments by category; real supplier debts wait for M8.)
2. What should the budget forecast include, and how far ahead? (Contracted net servicing fees + receivables not yet overdue + sales milestones − 3-month average of categorized spending; current month + 2; overdue shown apart as "at risk".)
3. Who sees the overview? (Management and Admin; each card only if the person may see its source. Accounting does not by default.)
4. Should the overview replace the home page? (Yes for people who may see it.)
5. How fresh must debtors be? (Nightly, after each month close, and on "Refresh now"; problem counts always live.)
6. Legislation tracking (OQ-08)? (No; the brief shows the next dated VAT rule change.)
7. Aging buckets? (0–30, 31–60, 61–90, over 90 days past due.)
8. What counts as a "new lead"? (Opportunities created in the last 30 days, any stage.)

To verify during implementation: pg-boss accepts `policy` on queue creation via `installJobs`; `boss.schedule` with `tz` works under `lift_app` grants; the billing month page's `show` filter values.
