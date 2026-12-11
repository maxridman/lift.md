# Roadmap

*Owner of: development phases, milestones, dependencies and acceptance criteria. Derived from the [PRD](../.claude/prds/lift-md-operations-platform.prd.md) delivery milestones; there is no separate implementation plan yet. Each milestone gets a detailed plan in `.claude/plans/` (via ECC `/plan`) when it starts. Current status lives in [PROGRESS.md](PROGRESS.md), not here.*

## Phases at a glance

| Phase | Milestones | Goal | Release |
|---|---|---|---|
| 0. Foundation | M0 | Empty but deployable app with the shared platform layer | internal |
| 1. MVP: billing loop | M1, M2 | Test the PRD hypothesis: statements generated from platform data with no manual edits | go-live after the M2 parallel run |
| 2. Money in | M3 | Payments matched automatically | increment |
| 3. Work coordination | M4, M5 | Projects and field reporting leave phone and Telegram | increments |
| 4. Sales to contract | M6 | Offer-to-contract handoff in the platform | increment |
| 5. Oversight and extras | M7, M8 | Management overview, extended accounting | increments |

M0 is not in the PRD; it is the engineering groundwork M1 needs. MVP sequencing (billing first) still needs Max's confirmation (OQ-16).

```mermaid
flowchart LR
  M0[M0 Foundation] --> M1[M1 Access, register, QR]
  M1 --> M2[M2 Billing]
  M2 --> M3[M3 Bank matching]
  M1 --> M4[M4 Projects]
  M2 --> M5[M5 Telegram intake]
  M4 --> M5
  M4 --> M6[M6 Sales and contracts]
  M2 & M3 & M4 & M6 --> M7[M7 Management overview]
  M2 & M6 --> M8[M8 Extended accounting]
```

Open questions are listed by number; see [DECISIONS.md](DECISIONS.md#open-decisions).

---

## M0. Foundation

**Outcome:** a deployable, empty application with the shared platform and CI, so feature work starts on solid ground.

**Scope:** repository scaffold per [ARCHITECTURE.md](ARCHITECTURE.md) section 4.4; Docker Compose for local and staging; `platform/` kernel (tx, outbox, actor, money, dates, problem, idempotency, logger, env); worker with outbox relay; Drizzle setup with module schemas and DB roles; `src/ui/` base and app shell (after OQ-19); next-intl `ro`/`ru`; CI pipeline; staging deploy; Sentry and uptime check.

**Depends on:** OQ-19 (UI base), OQ-21 (hosting and domain) for staging; OQ-20 (email) for M1 invites.

**Deliverables:** Next.js + worker scaffold; `docker/compose.yml` (postgres, minio, gotenberg, mailpit); `src/platform/*` with tests; Drizzle config, module schemas, DB roles and the first migrations; `src/ui/` base with app shell, auth layout and tokens; `messages/ro.json`, `ru.json`; `.github/workflows/ci.yml` and `deploy.yml`; staging VPS with Caddy; `.env.example`; README commands working.

**Acceptance criteria:**
- [ ] `pnpm dev` + `docker compose up` gives a running app and worker locally with fakes for every port.
- [ ] CI runs lint (including module boundaries), typecheck, unit and integration tests, migration check, secret scan; all green on `main`.
- [ ] Staging deploys automatically from `main`; `/api/v1/health` reports DB, storage and queue status.
- [ ] Money, dates and `roundDiv` have unit and property tests; outbox relay and idempotency have integration tests.
- [ ] The app shell renders in `ro` and `ru` with the chosen UI base and passes an axe check.

## M1. Access and shared register (+ QR stickers)

**Outcome (PRD):** every staff member logs in with their own role and permissions; all clients, buildings (residential/commercial) and elevators are in one place; every serviced elevator has a QR sticker that opens its page.

**Scope (modules):** identity, register, audit, documents (files), notifications (email invites), servicing (service log and QR scan only).

**Depends on:** M0; OQ-07 (data sources) and OQ-09 (languages) before go-live; OQ-18 (QR details) before printing stickers; OQ-20 (email).

**Deliverables:** login, 2FA and password-reset pages; `/admin/users` with permission matrix; permission catalog and role seeds; register screens (clients, buildings, elevators, contracts, fees) with search; XLSX import template and import report; QR tag issuing, label-sheet PDF, `/e/{token}` and the mobile elevator page with service log and uploads; audit history tab; tables in [DATABASE.md](DATABASE.md) sections 2, 3, 6 and the service-log/QR tables of section 4.

**Acceptance criteria:**
- [ ] Admin creates users, sets a role, grants and revokes individual permissions with reason and optional expiry; a revoke wins over a role default.
- [ ] Admin, accounting and management cannot use the app without TOTP 2FA; deactivating a user ends their sessions immediately.
- [ ] Clients (IDNO validated), buildings with type, elevators, contracts, contract units and dated monthly fees can be created, edited and archived; overlapping coverage or fees are refused by the database.
- [ ] The real register imports from XLSX with a dry-run report; re-running the import creates no duplicates; row counts match Max's figures (200+ clients, 600+ elevators, 214 contracts).
- [ ] QR tags exist for every active elevator; an A4 label sheet prints; scanning while logged out shows only the login page with lift.md's phone number; scanning while logged in opens the elevator page; a rotated sticker shows "sticker replaced".
- [ ] From the elevator page a technician adds a visit with photos (and a video within the agreed limit) on a phone.
- [ ] Every mutation appears in the audit history of its entity.

## M2. Servicing-to-accounting billing

**Outcome (PRD):** servicing records idle periods, spare parts and service visits (on site by QR or from the office); accounting generates all monthly statements of works with VAT applied, and tracks paid and unpaid.

**Scope (modules):** servicing (idle periods, parts), billing (engine, periods, statements, e-Factura, payments, receivables), documents (PDF), notifications.

**Depends on:** M1; **OQ-02 (idle-fee rule)**, OQ-03 (net fees, VAT codes), OQ-01 and OQ-04 (e-Factura target and details), OQ-11, OQ-12, OQ-22 (statement layout and numbering). An e-Factura API spike with a real API user happens before the M2 build.

**Deliverables:** idle-period and spare-part screens (office and QR); billing engine with golden and property tests; billing period page with checklist, generation, review diff, bulk approval; statement PDF templates (ro, ru); e-Factura adapter with XSD validation, reconcile-before-retry and XLSX/XML export fallback; payments and receivables screens; overdue scan and notifications; month close and reopen; correction flow; billing tables in [DATABASE.md](DATABASE.md) section 5.

**Acceptance criteria:**
- [ ] Idle periods can be reported (office or QR), confirmed or rejected by the Head of Servicing, ended, and never overlap per elevator; spare parts can be requested and approved.
- [ ] Generating a month creates one draft statement per active contract in under 30 seconds; regenerating with unchanged inputs changes nothing.
- [ ] Every golden test case in [TESTING.md](TESTING.md) section 3 passes and the accountant has signed off the golden set.
- [ ] A blocking checklist prevents approval while idle periods are unconfirmed, units lack fees or a VAT rule is missing.
- [ ] Bulk approval assigns gapless numbers and renders PDFs in ro or ru per client; approved statements cannot be edited, only corrected as new versions.
- [ ] Approved statements upload to e-Factura as drafts (or export as XLSX/XML if the API is unavailable) with no duplicates after timeouts.
- [ ] Payments can be recorded and allocated; receivables show paid, partial, unpaid and overdue.
- [ ] Editing a servicing record dated in a closed month is refused until the month is reopened by someone with `billing.period.reopen`.
- [ ] **Parallel run:** two consecutive months where platform statements match the manually produced ones, or every difference is explained ([TESTING.md](TESTING.md) section 6).
- [ ] Baseline for the PRD metrics recorded: billing time, number of manual corrections (OQ-23 targets).

## M3. Bank payment matching

**Outcome (PRD):** incoming and outgoing FinComBank payments appear in the platform and are matched to clients or expenses.

**Depends on:** M2; sample statement exports from FinComBank; OQ-05 only for the optional API adapter.

**Scope:** `bank` module; statement-file adapter; matching rules; unmatched queue; expense categories; optional Berlin Group adapter behind the same port.

**Deliverables:** bank import screen and parsers per FinComBank format; match suggestion queue; auto-match rule; expense categories; `bank` schema migrations; consent screens only if the API adapter is built.

**Acceptance criteria:**
- [ ] A FinComBank statement file (each supported format) imports; re-importing the same file creates no duplicates.
- [ ] Credits that quote a statement number with the exact outstanding amount are matched automatically; other identified credits are suggested and need one click; the rest land in an unmatched queue.
- [ ] Debits can be assigned an expense category; every match decision is audited.
- [ ] Matching rules have 90% line coverage and tests built from anonymized real samples.

## M4. Project management workspace

**Outcome (PRD):** each installation project has a kanban board with stages (configuration, ordering, procurement, installation), tasks assignable to any department, and a history.

**Depends on:** M1 (register, users). Can run in parallel with M2/M3 if OQ-16 says so.

**Scope:** `projects` module (projects, stages, board, tasks, comments, files, history); first part of `procurement` (requests from projects); `KanbanBoard` in `src/ui/`.

**Deliverables:** project list and board pages; task dialogs with assignment, due dates, comments and files; project history; notifications on assignment; procurement request form; `projects` and `procurement` schema migrations.

**Acceptance criteria:**
- [ ] A project links to a client and building and moves through the four stages.
- [ ] Tasks can be created, assigned to a user or department, moved on the board by mouse and keyboard, commented and given files.
- [ ] Every change is in the project history; assignees are notified.
- [ ] Procurement requests can be created from a project stage.

## M5. Telegram field reporting

**Outcome (PRD):** technicians' and installers' messages, photos, videos and Romanian/Russian voice notes from a Telegram group are transcribed and attached to the right elevator or project stage; procurement tasks are created when parts are needed.

**Depends on:** M2 and M4; OQ-15 (STT bake-off); data-processing review of STT and LLM providers (OQ-10).

**Scope:** `telegram-intake` module; Telegram webhook; local Bot API server; media fetch, ClamAV scan, STT and LLM structuring behind ports; suggestion review screen; Telegram account linking.

**Deliverables:** bot and webhook; intake review queue; linking flow in the profile page; STT bake-off report; Compose services `telegram-bot-api` and `clamav`; provider data-processing review.

**Acceptance criteria:**
- [ ] The bot receives group messages only from allow-listed chats and linked users; duplicate updates are ignored.
- [ ] Voice notes are transcribed; transcripts produce suggested records (idle period, part request, visit) that a human confirms or rejects; nothing is applied automatically.
- [ ] Confirmed media appears in the elevator's history with `source = telegram`.
- [ ] Videos over 20 MB are handled (local Bot API server); files are virus-scanned before download.

## M6. Sales pipeline and contracts

**Outcome (PRD):** sales tracks prospects on a kanban, prepares commercial offers, sends them to administration for approval, then to project management, legal (contract registration) and accounting (invoices, milestone payments).

**Depends on:** M4 (board, projects).

**Scope:** `sales` module (leads, opportunities, vendor specification requests, offers, approvals, sales contracts) and its events into projects, register and billing.

**Deliverables:** sales board; offer editor with versions; approval flow for administration; contract registration for legal; milestone payment schedule visible to accounting; `sales` schema migrations.

**Acceptance criteria:**
- [ ] Leads and opportunities move on a sales board; offers have versions and lines.
- [ ] Offer approval by administration creates a project and a contract registration task for legal.
- [ ] A registered contract appears in the register and its milestone payments are visible to accounting.

## M7. Management overview

**Outcome (PRD):** administration sees problems, debtors and creditors, project stages, servicing summary, accounting brief and a budget forecast.

**Depends on:** M2, M3, M4, M6 (data sources); OQ-08.

**Scope:** `reporting` module with materialized views over published `v_public_*` views; one overview page; chart library chosen then.

**Deliverables:** overview page; debtor and creditor reports; servicing summary; project pipeline; cash forecast; refresh jobs.

**Acceptance criteria:**
- [ ] One overview page with debtors, overdue totals, idle elevators, open problems, project pipeline and cash forecast, refreshed after each month close and nightly.
- [ ] Each figure links to the list that produced it.

## M8. Extended accounting

**Outcome (PRD):** salary distribution, statements of works from sales contracts, corporate email integration, and optionally MSign.

**Depends on:** M2, M6; OQ-06 (1C, salaries), OQ-14 (MSign), OQ-20 (email).

**Scope:** salary distribution (`payroll` module, if OQ-06 keeps it here), statements of works from sales contracts, corporate email integration, optional MSign adapter.

**Deliverables:** defined when the milestone is planned.

**Acceptance criteria:** defined when the milestone is planned. Fixed now: payroll data is restricted to explicit grants and marked sensitive.
