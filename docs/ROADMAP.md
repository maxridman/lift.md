# Roadmap

*Owner of: development phases, milestones, scope, dependencies, deliverables and acceptance criteria. Derived from the [PRD](../.claude/prds/lift-md-operations-platform.prd.md) delivery milestones. Each milestone gets a detailed plan in `.claude/plans/` (ECC `/plan`) that Max approves before implementation; the M1 plan is drafted (see M1). Current status lives in [PROGRESS.md](PROGRESS.md), not here. Open questions are referenced by number and defined in [DECISIONS.md](DECISIONS.md#open-decisions).*

## Phases at a glance

| Phase | Milestones | Goal | Release |
|---|---|---|---|
| 1. MVP: billing loop | M1, M2 | Test the PRD hypothesis: monthly statements generated from platform data with no manual edits | go-live after the M2 parallel run |
| 2. Money in | M3 | Payments matched automatically | increment |
| 3. Work coordination | M4, M5 | Projects and field reporting leave phone and Telegram | increments |
| 4. Sales to contract | M6 | Offer-to-contract handoff in the platform | increment |
| 5. Oversight and extras | M7, M8 | Management overview, extended accounting | increments |

Billing-first sequencing follows the PRD and still needs Max's confirmation (OQ-16). The engineering foundation (scaffold, platform kernel, worker, CI) is the first part of M1, because the PRD has no separate milestone for it.

```mermaid
flowchart LR
  M1[M1 Foundation, access, register, QR] --> M2[M2 Billing + field records]
  M2 --> M3[M3 Bank matching]
  M1 --> M4[M4 Projects + procurement]
  M2 --> M5[M5 Telegram intake]
  M4 --> M5
  M4 --> M6[M6 Sales and contracts]
  M2 & M3 & M4 & M6 --> M7[M7 Management overview]
  M2 & M6 --> M8[M8 Extended accounting]
```

## Blocking questions per milestone

| Milestone | Must be answered before it can finish | Can start without an answer? |
|---|---|---|
| M1 | OQ-25 field staff accounts, OQ-20 email provider, OQ-21 domain (before printing stickers), OQ-07 data source (before the real import), OQ-09 languages, OQ-13 storage release, OQ-27 what "done" includes | Yes: foundation, kernel, identity core and register services don't depend on them |
| M2 | OQ-02 idle-fee rule, OQ-03 VAT basis and codes, OQ-01 and OQ-04 e-Factura, OQ-11 mixed-use buildings, OQ-12 statement granularity, OQ-18 QR field details, OQ-22 statement layout and numbering, OQ-23 targets, OQ-17 adoption policy | Engine and servicing records yes; e-Factura no |
| Go-live (after M2) | OQ-10 data protection review, OQ-24 who approves production deploys | n/a |
| M3 | OQ-05 only for the optional bank API adapter | Yes (file import) |
| M4 | OQ-16 sequencing, OQ-26 technician scope | Yes |
| M5 | OQ-15 speech-to-text bake-off | After the bake-off |
| M7 | OQ-08 legislation tracking | Yes |
| M8 | OQ-06 1C and salaries, OQ-14 MSign | No |

---

## M1. Foundation, access and shared register (+ QR stickers)

**Outcome (PRD):** every staff member logs in with their own role and permissions; all clients, buildings (residential/commercial) and elevators are in one place; every serviced elevator has a QR sticker that opens its page.

**Plan:** drafted (13 test-first phases), awaiting Max's approval; it will be committed as `.claude/plans/m1-access-register-qr.plan.md`.

**Scope:**
- *Foundation:* Next.js 16 + TypeScript 6.0.3 + pnpm 12.29.0 scaffold; Docker Compose for local (postgres, minio, gotenberg, mailpit); Drizzle with module schemas, DB roles and migration runner; `platform/` kernel (env, db/tx, uuid v7, clock, actor + `can`/`authorize`, `runAction`, problem+json, logger with redaction, AES-GCM, outbox, processed events, idempotency, rate limiting, CSP, `/api/v1/health`); worker with pg-boss and the outbox relay; CI with boundaries lint, tests and migration checks; `src/ui/` base vendored from TailAdmin free ([DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) section 10) and app shell in `ro`/`ru`.
- *Modules:* identity (Better Auth, 10 roles, permission catalog, grants and revokes, 2FA, deactivation, first-admin CLI), audit, register (clients, bank accounts, contacts, buildings, elevators, contracts, contract units, fee versions, XLSX import), documents (file storage, label PDF), notifications (auth emails only), servicing (`qr_scan` only).
- *QR:* automatic tag per elevator, bulk issue, rotation, `/e/{token}`, scan log, mobile elevator page with register data, A4 label sheet.

**Out of scope (M2 or later):** idle periods, spare parts, service log, uploads and history on the QR page, billing, statement PDFs, in-app notifications, Telegram, API keys, technician row scoping, and a hosted staging or production environment unless OQ-27 says otherwise.

**Depends on:** nothing (first milestone). Blocking questions: see the table above.

**Deliverables:** running scaffold with the `README.md` commands working; migrations for `identity`, `documents`, `register`, `servicing.qr_scan`, `notifications`, `audit`, `platform` ([DATABASE.md](DATABASE.md) sections 2, 3 and 6, including the notifications and import tables); login, 2FA, set-password and reset pages; `/admin/users` with the permission matrix; register screens and list API; XLSX import template, dry run and report; QR label PDF, `/e/{token}` and the mobile elevator page; audit history tab; six e2e journeys ([TESTING.md](TESTING.md) section 5); CI pipeline; updated [PROGRESS.md](PROGRESS.md).

**Acceptance criteria:**
- [ ] `pnpm dev` + `docker compose up` gives a running app and worker locally with fakes for every port; CI (lint including module boundaries, typecheck, unit and integration tests, migrations on an empty Postgres 17 with no drift, gitleaks, `pnpm audit`, image build) is green on `main`.
- [ ] An admin creates a user with one of the 10 roles; the user receives a set-password email (sent by the worker, not inside the request) and completes onboarding; there is no public sign-up; the first admin is created by CLI.
- [ ] Admin, accounting and management users cannot use the app without TOTP; a sensitive grant needs a reason and 2FA within the last 15 minutes; the last admin can't be removed.
- [ ] Individual permissions can be granted and revoked with a reason and optional expiry; a revoke wins over a role default; every exported mutating function rejects an actor without permission (permission coverage test).
- [ ] Deactivating a user ends their sessions immediately; sessions follow the per-role lengths in [SECURITY.md](SECURITY.md) section 1.
- [ ] Clients (IDNO and IBAN validated), buildings with type, elevators, contracts, contract units and dated monthly fees can be created and edited; contracts end by termination; overlapping coverage or fee periods are refused by the database; fees are visible only with `billing.read` or `register.fee.write`.
- [ ] The register imports from XLSX with a dry run that writes nothing and reports sheet, row, field and code per error; re-importing the same file reports "unchanged"; 600 elevators validate and commit in under 30 s; on real data the row counts match Max's figures (OQ-07).
- [ ] Every elevator covered by an active servicing contract has exactly one live QR tag; creating an elevator issues one automatically; an A4 label sheet prints and marks its tags as printed.
- [ ] Scanning while logged out shows only the login page with lift.md's phone number; after login the elevator page opens on a phone; the scan is logged; a rotated sticker shows "sticker replaced" and logs nothing.
- [ ] Every mutation appears in its entity's audit history; the whole UI works in Romanian and Russian; CI fails on a missing translation key.
- [ ] The security review leaves no open critical or high findings.

## M2. Servicing-to-accounting billing (+ field records from the QR page)

**Outcome (PRD):** servicing records idle periods, spare parts and service visits (on site by scanning the elevator's QR code, or from the office); accounting generates all monthly statements of works with VAT applied, and tracks paid and unpaid.

**Scope:** servicing (idle periods, spare parts, service log, elevator history, QR-page actions and uploads); billing (VAT rules, engine, periods, statements, versions and corrections, e-Factura adapter and export fallback, payments, receivables, overdue scan); documents (statement PDFs, media processing); notifications (in-app and email for billing events).

**Depends on:** M1. Blocking questions: see the table above. An e-Factura API spike with a real API user comes before the e-Factura part of the build.

**Deliverables:** idle-period and spare-part screens (office and QR page); service log with photo and video uploads; billing engine with golden and property tests; billing period page with checklist, generation, review diff and bulk approval; statement PDF templates (ro, ru); e-Factura adapter with XSD validation, reconcile-before-retry and XLSX/XML export fallback; payments and receivables screens; month close, reopen and correction flow; the `billing` schema and the rest of `servicing` ([DATABASE.md](DATABASE.md) sections 4 and 5).

**Acceptance criteria:**
- [ ] From the QR page and the office, staff add visits with photos and videos within the agreed limits, report an elevator stopped and back in service, and request a spare part (price optional until approval). The elevator history shows all of it.
- [ ] The Head of Servicing confirms or rejects idle periods and approves parts; idle periods never overlap per elevator; nothing from a scan reaches a statement without confirmation.
- [ ] Generating a month creates one draft statement per active contract in under 30 s; regenerating with unchanged inputs changes nothing.
- [ ] Every golden case in [TESTING.md](TESTING.md) section 3 passes and the accountant has signed off the golden set.
- [ ] A blocking checklist prevents approval while idle periods are unconfirmed, units lack fees or a VAT rule is missing.
- [ ] Bulk approval assigns gapless numbers and renders PDFs in ro or ru per client; approved statements can't be edited, only corrected as new versions.
- [ ] A servicing change after approval marks the statement stale and notifies accounting; after close, edits dated in that month are refused until it is reopened (ADR-025).
- [ ] Approved statements go to e-Factura as drafts with no duplicates after timeouts, or are exported as XLSX/XML and marked `exported` (scope per OQ-01); the month can be closed either way.
- [ ] Payments can be recorded and allocated; receivables show paid, partial, unpaid and overdue; servicing sees who has paid without statement detail.
- [ ] **Parallel run:** two consecutive months in which platform statements match the manually produced ones, or every difference is explained ([TESTING.md](TESTING.md) section 6).
- [ ] Baselines for the PRD success metrics are recorded (billing time, manual corrections, idle periods recorded in the platform).

## M3. Bank payment matching

**Outcome (PRD):** incoming and outgoing FinComBank payments appear in the platform and are matched to clients or expenses.

**Scope:** `bank` module; a statement-file adapter for each FinComBank export format; matching rules; unmatched queue; expense categories; optional Berlin Group adapter behind the same port.

**Depends on:** M2; sample statement exports from FinComBank.

**Deliverables:** bank import screen and parsers; match suggestion queue; auto-match rule; expense categories; `bank` schema migrations; consent screens only if the API adapter is built.

**Acceptance criteria:**
- [ ] Each supported statement format imports; re-importing the same file creates no duplicates.
- [ ] Credits quoting a statement number with the exact outstanding amount are matched automatically; other identified credits are suggested and need one click; the rest land in an unmatched queue.
- [ ] Debits can be given an expense category; every match decision is audited.
- [ ] Matching rules have 90% line coverage, with tests built from anonymized real samples.

## M4. Project management workspace (+ procurement requests)

**Outcome (PRD):** each installation project has a kanban board with stages (configuration, ordering, procurement, installation), tasks assignable to any department, and a history.

**Scope:** `projects` module (projects, stages, board, tasks, comments, files, history); `procurement` requests from projects and from approved servicing spare parts; `KanbanBoard` in `src/ui/`.

**Depends on:** M1 (register, users); can run in parallel with M2/M3 if OQ-16 says so.

**Deliverables:** project list and board; task dialogs with assignment, due dates, comments and files; project history; notifications on assignment; procurement request list and form; `projects` and `procurement` schema migrations.

**Acceptance criteria:**
- [ ] A project links to a client and building and moves through the four stages.
- [ ] Tasks can be created, assigned to a user or a department, moved on the board by mouse and keyboard, commented on and given files; assignees are notified.
- [ ] Every change appears in the project history.
- [ ] Procurement receives requests from project stages and from approved servicing spare parts, and tracks them to "goods received".

## M5. Telegram field reporting

**Outcome (PRD):** technicians' and installers' messages, photos, videos and Romanian/Russian voice notes from a Telegram group are transcribed and attached to the right elevator or project stage; procurement tasks are created when parts are needed.

**Scope:** `telegram-intake` module; webhook; local Bot API server; media fetch, ClamAV scanning, speech-to-text and LLM structuring behind ports; suggestion review screen; Telegram account linking.

**Depends on:** M2 and M4; the OQ-15 bake-off; a data-processing review of the STT and LLM providers (OQ-10).

**Deliverables:** bot and webhook; intake review queue; linking flow in the profile page; STT bake-off report; `telegram-bot-api` and `clamav` services; a rescan of existing files.

**Acceptance criteria:**
- [ ] The bot accepts group messages only from allow-listed chats and linked users; duplicate updates are ignored.
- [ ] Voice notes are transcribed; transcripts produce suggested records (idle period, part request, visit) that a human confirms or rejects; nothing is applied automatically.
- [ ] A confirmed message saying a part is needed creates a procurement request.
- [ ] Confirmed media appears in the elevator's or project's history with `source = telegram`.
- [ ] Videos over 20 MB are handled through the local Bot API server; every file is virus-scanned before it can be downloaded.

## M6. Sales pipeline and contracts

**Outcome (PRD):** sales tracks prospects on a kanban, prepares commercial offers, sends them to administration for approval, then to project management, legal (contract registration) and accounting (invoices, milestone payments).

**Scope:** `sales` module (leads, opportunities, vendor specification requests, offers with versions, approvals, sales contracts) and its events into projects, register and billing.

**Depends on:** M4.

**Deliverables:** sales board; vendor specification request form; offer editor with versions; approval flow for administration; contract registration for legal; milestone payment schedule visible to accounting; `sales` schema migrations.

**Acceptance criteria:**
- [ ] Leads and opportunities move on a sales board.
- [ ] A vendor specification can be requested and attached before an offer is drafted.
- [ ] An offer approved by administration creates a project and a contract registration task for legal.
- [ ] A registered contract appears in the register, and its milestone payments are visible to accounting.

## M7. Management overview

**Outcome (PRD):** administration sees problems, debtors and creditors, project stages, servicing summary, accounting brief and a budget forecast.

**Scope:** `reporting` module with materialized views over published `v_public_*` views; one overview page; the chart library is chosen then.

**Depends on:** M2, M3, M4, M6; OQ-08.

**Deliverables:** overview page; debtor and creditor reports; servicing summary; project pipeline; accounting brief; leads summary; budget forecast; refresh jobs.

**Acceptance criteria:**
- [ ] One page shows open problems, debtors and creditors, overdue totals, idle elevators, project stages, an accounting brief, new leads and a budget forecast, refreshed after each month close and nightly.
- [ ] Each figure links to the list that produced it.

## M8. Extended accounting

**Outcome (PRD):** salary distribution, statements of works from sales contracts, corporate email integration, and optionally MSign.

**Scope:** `payroll` module if OQ-06 keeps salaries here; statements from sales-contract milestones in `billing`; corporate email in `notifications`; optional MSign adapter.

**Depends on:** M2, M6; OQ-06, OQ-14, OQ-20.

**Deliverables and acceptance criteria:** defined when the milestone is planned. Fixed now: payroll data is restricted to explicit grants and marked sensitive.
