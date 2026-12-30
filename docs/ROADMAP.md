# Roadmap

*Owner of: implementation phases, milestones, scope, dependencies, deliverables and acceptance criteria. Derived from the [PRD](../.claude/prds/lift-md-operations-platform.prd.md) delivery milestones and Max's final development instructions (2026-12-11). Each milestone gets a detailed plan in `.claude/plans/` (ECC `/plan`) that Max approves before implementation. Current status lives in [PROGRESS.md](PROGRESS.md), not here. Open questions are referenced by number and defined in [DECISIONS.md](DECISIONS.md#open-decisions).*

## Implementation sequence

Max's five phases (2026-12-11), mapped to milestones. M1 to M8 keep the PRD's numbering; the foundation work is a milestone of its own, M0 ([ADR-027](DECISIONS.md#adr-027)).

| Phase | Milestone | Goal | Gate to the next step |
|---|---|---|---|
| 1. Project foundation | M0 | Repository, TailAdmin integrated, Docker-based local dev with Postgres, quality tools and CI | CI green on an empty shell |
| 2. UI foundation | M0 | Tokens and typography, app shell, primitives, DataTable and CRUD patterns, i18n (ro, ru, en), `/ui-preview` | every component in `/ui-preview`, all tests green |
| 3. Visual approval | M0 | Nine representative screens with realistic mock data, responsive and in both themes | **Max approves the UI in writing** |
| 4. Business modules | M1 to M8 | PRD outcomes, one milestone at a time, each with its own approved plan | per milestone below |
| 5. Infrastructure and production | Phase 5 track | Hosting chosen and approved, staging and production, deploys, backups, monitoring | ready before the M2 parallel run ([ADR-033](DECISIONS.md#adr-033)) |

Within Phase 4 the PRD's release grouping still holds:

| Release | Milestones | Goal |
|---|---|---|
| MVP: billing loop | M1, M2 | Test the PRD hypothesis: monthly statements generated from platform data with no manual edits; go-live after the M2 parallel run |
| Money in | M3 | Payments matched automatically |
| Work coordination | M4, M5 | Projects and field reporting leave phone and Telegram |
| Sales to contract | M6 | Offer-to-contract handoff in the platform |
| Oversight and extras | M7, M8 | Management overview, extended accounting |

Billing-first sequencing follows the PRD; Max confirmed the order M1 to M8 on 2026-12-12 ([ADR-037](DECISIONS.md#adr-037)).

```mermaid
flowchart LR
  M0[M0 Foundation and UI<br/>Phases 1-3] --> M1[M1 Access, register, QR]
  M1 --> M2[M2 Billing + field records]
  P5[Phase 5 Infrastructure] --> GL((Go-live))
  M2 --> GL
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
| M0 | none (final logo comes later and replaces the text logo, [ADR-031](DECISIONS.md#adr-031)) | Yes |
| M1 | Max's sample Excel and Word files before the real import (OQ-07, OQ-20, OQ-21 and OQ-25 answered in [ADR-037](DECISIONS.md#adr-037)) | Yes: identity core and register services don't depend on them |
| M2 | OQ-03 VAT basis and codes, OQ-04 e-Factura details, OQ-22 statement layout and numbering, OQ-23 target numbers (OQ-01, OQ-11, OQ-12 and OQ-17 answered in [ADR-037](DECISIONS.md#adr-037)) | Engine and servicing records yes; e-Factura no |
| Phase 5 | none: hosting chosen (Railway Amsterdam, [ADR-064](DECISIONS.md#adr-064), which also closes OQ-10); QR domain, data residency and maintenance answered in [ADR-037](DECISIONS.md#adr-037) | Yes (in progress) |
| M3 | OQ-05 only for the optional bank API adapter | Yes (file import) |
| M4 | none (OQ-16 and OQ-26 answered in [ADR-037](DECISIONS.md#adr-037)) | Yes |
| M5 | OQ-15 speech-to-text bake-off | After the bake-off |
| M7 | OQ-08 legislation tracking | Yes |
| M8 | none: OQ-06 and OQ-14 answered in [ADR-037](DECISIONS.md#adr-037); MSign deferred ([ADR-061](DECISIONS.md#adr-061)) | Yes (built) |

---

## M0. Foundation and UI

*M0 is `done` (Max approved the screens on 2026-12-11, PROGRESS). Its criteria were not ticked at the time; the ECC audit of 2026-12-13 ticked those that a test or CI job proves. The rest stay open until checked: visual baselines are still not recorded (PROGRESS, M0 tech debt).*

**Outcome (Max's Phases 1 to 3):** a running, tested project skeleton with the complete UI foundation, and a visual language Max has approved on realistic screens before any business module is built.

**Plan:** [`.claude/plans/m0-foundation-ui.plan.md`](../.claude/plans/m0-foundation-ui.plan.md), drafted with ECC search-first and the planner agent; awaiting Max's approval.

**Depends on:** nothing. Blocking questions: see the table above.

### Phase 1: Project foundation

**Scope:** a TailAdmin compatibility spike with our pinned versions (Next 16.5.1, React 19, TypeScript 6.0.3 strict, pnpm 12.29.0, Node 24); repository scripts; layer folders and boundary lint ([FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#1-layers)); TailAdmin copied into `src/ui/` and pruned (demo pages, assets and unused dependencies removed, MIT notice kept, icons replaced by Lucide); Docker Compose with Postgres 17; `.env.example` and Zod-validated env; Drizzle connection, baseline migration and `/api/v1/health`; Prettier, ESLint, Vitest with Testing Library, Playwright with axe; GitHub Actions CI and image build ([DEPLOYMENT.md](DEPLOYMENT.md#8-build-deploy-and-rollback)).

**Deliverables:** the scaffold; `docker/compose.yml`; `.env.example`; CI workflow; the spike's findings as an ADR.

**Acceptance criteria:**
- [ ] `docker compose up` then `pnpm db:migrate` and `pnpm dev` give a running app whose health endpoint reports the database as up.
- [ ] CI is green on an empty shell page: lint (including layer boundaries), format, typecheck, unit tests, migrations twice on an empty Postgres 17, production build, gitleaks, `pnpm audit`.
- [x] Lint fixtures prove that forbidden imports between layers fail. *(`tests/lint/boundaries.test.ts`, CI.)*

### Phase 2: UI foundation

**Scope:** preview isolation first ([ADR-030](DECISIONS.md#adr-030)); self-hosted Inter Variable and the type scale; design tokens and the token lint ([DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#2-tokens)); light and dark themes; the `PrefsStore` (browser now, database in M1); permission stub and navigation config; the app shell (collapsible grouped sidebar, top bar, breadcrumbs, global search over navigation, notifications menu, user menu, mobile navigation, page actions); i18n in ro, ru and en with Moldovan formatters; restyled primitives plus `Drawer`, `ConfirmDialog` and `Toast`; forms (`Form`, `FormField`, `MoneyInput`, `DateInput`, unsaved-changes guard); `DataTable` with the Phase 2 capabilities in [UI-COMPONENTS.md](UI-COMPONENTS.md#41-datatable); `/ui-preview`.

**Deliverables:** `src/ui/` with the components marked Phase 2 in [UI-COMPONENTS.md](UI-COMPONENTS.md); `messages/{ro,ru,en}.json`; `/ui-preview`; registry rows switched to **built**.

**Acceptance criteria:**
- [ ] `/ui-preview` shows every Phase 2 component in light and dark and in ro, ru and en; switching language keeps the page.
- [x] No raw colour or pixel value outside the token files (lint); changing one token changes every component that uses it. *(`tests/lint/no-raw-design-values.test.ts`, `tests/tokens/`; audit 2026-12-13 found no hex outside the token files.)*
- [ ] The sidebar state, theme and table density survive a reload with no layout jump; the role switcher changes navigation and actions.
- [x] Formatters give exact Moldovan strings in all three locales (dates, `1 234,56 lei`, negatives, large amounts, DST edges); `MoneyInput` parses `1 234,56` to `123456` bani. *(`src/platform/money/money.test.ts`, `src/platform/dates/dates.test.ts`, `src/ui/forms/forms.test.tsx`.)*
- [ ] DataTable state round-trips through the URL; sort or filter changes reset the page; skeleton, empty and error states work; keyboard use and `aria-sort` work.
- [x] The production build contains no preview routes or mock data (CI check); axe reports no serious or critical issue on `/ui-preview`. *(CI `assert-no-preview`, `tests/e2e/no-preview-in-production.spec.ts`, `tests/e2e/a11y.spec.ts`.)*

### Phase 3: Visual approval

**Scope:** charts behind the `Chart` wrapper (Recharts); hand-written deterministic mock data with an in-memory data source; nine screens built only from shared components: operations dashboard, elevator registry, elevator detail, client registry, client detail, service management (with quick edit in a drawer), financial overview, create and edit forms for clients and elevators, and the mobile technician elevator card; DataTable column resizing and reordering stay deferred until a module needs them (UI-COMPONENTS section 4.1).

**Deliverables:** the screens under `/ui-preview/screens/*`; 36 visual baselines (9 screens × light and dark × desktop and phone); a screenshot gallery in project files; a live walkthrough of the preview build (a hosted preview only once Phase 5 has staging).

**Acceptance criteria:**
- [ ] Every screen works at 1440 px and 390 px with no sideways scrolling outside tables, in light and dark, in ro, ru and en.
- [ ] Navigation, filters, tables, forms, drawers, dialogs and charts on the screens are the shared components from `src/ui/`; no screen has its own table or form system.
- [ ] axe reports no serious or critical issue on any screen; the visual baselines are committed.
- [x] **Max approves the screens in writing.** Feedback and the approval are recorded in [PROGRESS.md](PROGRESS.md); approval unlocks M1.

---

## M1. Access and shared register (+ QR stickers)

**Outcome (PRD):** every staff member logs in with their own role and permissions; all clients, buildings (residential/commercial) and elevators are in one place; every serviced elevator has a QR sticker that opens its page.

**Plan:** [m1-access-register-qr.plan.md](../.claude/plans/m1-access-register-qr.plan.md), rebased onto M0 on 2026-12-11 (12 phases); confirmed by Max on 2026-12-11, in progress.

**Scope:**
- *Platform (on top of M0):* object storage (RustFS, ADR-038), gotenberg and mailpit in Compose; module schemas, DB roles; `platform/` kernel (db/tx, uuid v7, clock, actor + real `can`/`authorize` replacing the M0 stub, `runAction`, problem+json, logger with redaction, AES-GCM, outbox, processed events, idempotency, rate limiting, CSP); the `worker` service with pg-boss and the outbox relay; the database `PrefsStore` and saved views ([FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#7-user-preferences)); global search over real records.
- *Modules:* identity (Better Auth, 10 roles, permission catalog, grants and revokes, deactivation, first-admin CLI; no 2FA in the first version, [ADR-036](DECISIONS.md#adr-036)), audit, register (clients, bank accounts, contacts, buildings, elevators, contracts, contract units, fee versions, XLSX import), documents (file storage, label PDF), notifications (auth emails only), servicing (`qr_scan` only).
- *QR:* automatic tag per elevator, bulk issue, rotation, `/e/{token}`, scan log, mobile elevator page with register data, A4 label sheet.

**Out of scope (M2 or later):** idle periods, spare parts, service log, uploads and history on the QR page, billing, statement PDFs, in-app notifications, Telegram, API keys, technician row scoping, and any hosted environment (Phase 5, [ADR-028](DECISIONS.md#adr-028)).

**Depends on:** M0, including Max's visual approval. Blocking questions: see the table above.

**Deliverables:** the `README.md` commands working; migrations for `identity`, `documents`, `register`, `servicing.qr_scan`, `notifications`, `audit`, `platform` ([DATABASE.md](DATABASE.md) sections 2, 3 and 6, including the notifications and import tables); login, set-password and reset pages (2FA later, ADR-036); `/admin/users` with the permission matrix; register screens and list API; XLSX import template, dry run and report; QR label PDF, `/e/{token}` and the mobile elevator page; audit history tab; six e2e journeys ([TESTING.md](TESTING.md) section 5); updated [PROGRESS.md](PROGRESS.md).

**Acceptance criteria:**
- [ ] `pnpm dev` + `docker compose up` gives a running app and worker locally with fakes for every port; CI ([TESTING.md](TESTING.md#7-ci-gates)) is green on `main`. **Open:** local app, worker and the Compose demo work ([LOCAL-DEMO.md](LOCAL-DEMO.md)) and CI is green on the M1 branch `claude/project-thread-uvz78f`; merging into `main` waits for Max's go-ahead.
- [x] An admin creates a user with one of the 10 roles; the user receives a set-password email (sent by the worker, not inside the request) and completes onboarding; there is no public sign-up; the first admin is created by CLI. *(e2e `admin-users.spec.ts` "an admin creates an accountant…", `auth.spec.ts` "the first admin sets a password…"; integration `auth.test.ts` "refuses sign-up…", `first-admin.test.ts`, `worker.test.ts` delivery. Roles grew to 11 plus custom roles, ADR-043, ADR-045.)*
- [x] A sensitive grant needs a reason and is audited; the last admin can't be removed. (2FA is not in the first version, [ADR-036](DECISIONS.md#adr-036).) *(The reason became optional by Max's decision, ADR-042; every grant is audited: `user-admin.test.ts` "grants a sensitive permission…", "never leaves the company without a user manager".)*
- [x] Individual permissions can be granted and revoked with a reason and optional expiry; a revoke wins over a role default; every exported mutating function rejects an actor without permission (permission coverage test). *(`user-admin.test.ts` "revokes a role default…", e2e `admin-users.spec.ts` "a revoke beats the role default…", unit `src/modules/permission-coverage.test.ts`: 70 exported services refuse an actor without permission before touching the database.)*
- [x] Deactivating a user ends their sessions immediately; sessions follow the per-role lengths in [SECURITY.md](SECURITY.md) section 1. *(e2e `admin-users.spec.ts` "…deactivating signs the user out at once"; `user-admin.test.ts` "deactivation ends the user's sessions…"; `auth.test.ts` "gives a technician a 30-day session…", "ends an admin session idle for 12 hours…".)*
- [x] Clients (IDNO and IBAN validated), buildings with type, elevators, contracts, contract units and dated monthly fees can be created and edited; contracts end by termination; overlapping coverage or fee periods are refused by the database; fees are visible only with `billing.read` or `register.fee.write`. *(`register.test.ts` contracts, coverage and fees suite; e2e `register.spec.ts` chain; `register-api.test.ts` fee visibility.)*
- [ ] The register imports from XLSX with a dry run that writes nothing and reports sheet, row, field and code per error; re-importing the same file reports "unchanged"; 600 elevators validate and commit in under 30 s; on real data the row counts match Max's figures (OQ-07). **Open only for the real-data check:** dry run, error report, "unchanged" and 600 elevators (about 3 s locally, 7 to 55 s on CI runners) are proved by `register-import.test.ts` and e2e `import.spec.ts`; Max sends the real Excel after M8.
- [x] Every elevator covered by an active servicing contract has exactly one live QR tag; creating an elevator issues one automatically; an A4 label sheet prints and marks its tags as printed. *(`qr.test.ts`; e2e `qr.spec.ts` PDF download through Gotenberg.)*
- [x] Scanning while logged out shows only the login page with lift.md's phone number; after login the elevator page opens on a phone; the scan is logged; a rotated sticker shows "sticker replaced" and logs nothing. *(e2e `qr.mobile.spec.ts` on a phone in Russian.)*
- [x] Every mutation appears in its entity's audit history; every M1 screen is built from `src/ui/` components and works in Romanian, Russian and English; CI fails on a missing translation key. *(History card on client, elevator, contract and user pages, checked in e2e `register.spec.ts`; services audit in the same transaction, `register.test.ts` "refuses every mutation to a reader and writes no audit row"; `pnpm i18n:check` in CI.)*
- [x] Theme, language, sidebar state, table preferences and saved views are stored per user and follow the user to another device. *(e2e `preferences.spec.ts`; `preferences.test.ts`.)*
- [x] The security review leaves no open critical or high findings. *(Per-phase reviews plus the M1 pass on 2026-12-12; see PROGRESS.)*

## M2. Servicing-to-accounting billing (+ field records from the QR page)

**Outcome (PRD):** servicing records idle periods, spare parts and service visits (on site by scanning the elevator's QR code, or from the office); accounting generates all monthly statements of works with VAT applied, and tracks paid and unpaid.

**Scope:** servicing (idle periods, spare parts, service log, elevator history, QR-page actions and uploads); billing (VAT rules, engine, periods, statements, versions and corrections, e-Factura adapter and export fallback, payments, receivables, overdue scan); documents (statement PDFs, media processing); notifications (in-app and email for billing events).

**Depends on:** M1; Phase 5 must deliver staging and production before the parallel run ([ADR-033](DECISIONS.md#adr-033)). Blocking questions: see the table above. An e-Factura API spike with a real API user comes before the e-Factura part of the build.

**Deliverables:** idle-period and spare-part screens (office and QR page); service log with photo and video uploads; billing engine with golden and property tests; billing period page with checklist, generation, review diff and bulk approval; statement PDF templates (ro, ru); e-Factura adapter with XSD validation, reconcile-before-retry and XLSX/XML export fallback; payments and receivables screens; month close, reopen and correction flow; the `billing` schema and the rest of `servicing` ([DATABASE.md](DATABASE.md) sections 4 and 5).

**Acceptance criteria:**
- [x] From the QR page and the office, staff add visits with photos and videos within the agreed limits, report an elevator stopped and back in service, and request a spare part (price optional until approval). The elevator history shows all of it.
- [x] The Head of Servicing confirms or rejects idle periods and approves parts; idle periods never overlap per elevator; nothing from a scan reaches a statement without confirmation.
- [x] Generating a month creates one draft statement per active contract in under 30 s; regenerating with unchanged inputs changes nothing.
- [ ] Every golden case in [TESTING.md](TESTING.md) section 3 passes and the accountant has signed off the golden set.
- [x] A blocking checklist prevents approval while idle periods are unconfirmed, units lack fees or a VAT rule is missing.
- [x] Bulk approval assigns gapless numbers and renders PDFs in ro or ru per client; approved statements can't be edited, only corrected as new versions.
- [x] A servicing change after approval marks the statement stale and notifies accounting; after close, edits dated in that month are refused until it is reopened (ADR-025).
- [ ] Approved statements go to e-Factura as drafts with no duplicates after timeouts, or are exported as XLSX/XML and marked `exported` (scope per OQ-01); the month can be closed either way. *(Built and proved against the fake gateway and XML export, M2 phase 10; open until the e-Factura test server confirms it, OQ-04.)*
- [x] Payments can be recorded and allocated; receivables show paid, partial, unpaid and overdue; servicing sees who has paid without statement detail.
- [ ] **Parallel run:** two consecutive months in which platform statements match the manually produced ones, or every difference is explained ([TESTING.md](TESTING.md) section 6).
- [x] Baselines for the PRD success metrics are recorded (billing time, manual corrections, idle periods recorded in the platform). *(PROGRESS, M2 phase 12; targets wait for OQ-23.)*

## M3. Bank payment matching

**Outcome (PRD):** incoming and outgoing FinComBank payments appear in the platform and are matched to clients or expenses.

**Scope:** `bank` module; a statement-file adapter for each FinComBank export format; matching rules; unmatched queue; expense categories; optional Berlin Group adapter behind the same port.

**Depends on:** M2; sample statement exports from FinComBank.

**Deliverables:** bank import screen and parsers; match suggestion queue; auto-match rule; expense categories; `bank` schema migrations; consent screens only if the API adapter is built.

**Acceptance criteria:**
- [x] Each supported statement format imports; re-importing the same file creates no duplicates. *(FinComBank XML, ADR-057: integration `bank-import.test.ts`, e2e `bank.spec.ts`.)*
- [x] Credits quoting a statement number with the exact outstanding amount are matched automatically; other identified credits are suggested and need one click; the rest land in an unmatched queue. *(`bank-matching.test.ts`, engine rule tables, review queue e2e; the real auto-match rate is known only after real statements.)*
- [x] Debits can be given an expense category; every match decision is audited. *(`bank-matching.test.ts` audit assertions, e2e category and reverse.)*
- [x] Matching rules have 90% line coverage, with tests built from anonymized real samples. *(98.9 % lines for `bank/engine` and the parser; one anonymized real week, 88 lines.)*

## M4. Project management workspace (+ procurement requests)

**Outcome (PRD):** each installation project has a kanban board with stages (configuration, ordering, procurement, installation), tasks assignable to any department, and a history.

**Scope:** `projects` module (projects, stages, board, tasks, comments, files, history); `procurement` requests from projects and from approved servicing spare parts; `KanbanBoard` in `src/ui/`.

**Depends on:** M1 (register, users); runs after M3 in the order Max confirmed (ADR-037).

**Deliverables:** project list and board; task dialogs with assignment, due dates, comments and files; project history; notifications on assignment; procurement request list and form; `projects` and `procurement` schema migrations.

**Acceptance criteria:**
- [x] A project links to a client and building and moves through the four stages.
- [x] Tasks can be created, assigned to a user or a department, moved on the board by mouse and keyboard, commented on and given files; assignees are notified.
- [x] Every change appears in the project history.
- [x] Procurement receives requests from project stages and from approved servicing spare parts, and tracks them to "goods received".

## M5. Telegram field reporting

**Outcome (PRD):** technicians' and installers' messages, photos, videos and Romanian/Russian voice notes from a Telegram group are transcribed and attached to the right elevator or project stage; procurement tasks are created when parts are needed.

**Scope:** `telegram-intake` module; webhook; local Bot API server; media fetch, ClamAV scanning, speech-to-text and LLM structuring behind ports; suggestion review screen; Telegram account linking.

**Depends on:** M2 and M4; the OQ-15 bake-off; a data-processing review of the STT and LLM providers (OQ-10).

**Deliverables:** bot and webhook; intake review queue; linking flow in the profile page; STT bake-off report; `telegram-bot-api` and `clamav` services; a rescan of existing files.

**Acceptance criteria:**
- [x] The bot accepts group messages only from allow-listed chats and linked users; duplicate updates are ignored. (Gate C, [M5 audit](audits/M5-TELEGRAM-GATE-C.md).)
- [x] Voice notes are transcribed; transcripts produce suggested records (idle period, part request, visit) that a human confirms or rejects; nothing is applied automatically. (Gate C.)
- [x] A confirmed message saying a part is needed creates a procurement request. (Gate C: a project purchase request; for a lift a requested spare part ordered through the parts queue.)
- [x] Confirmed media appears in the elevator's or project's history with `source = telegram`. (Phase 10 part 5: a confirmed visit, note or photo item takes the report's stored photos and videos into the service log entry or the project's files; integration test "puts a confirmed report's photos into the lift's and the project's history".)
- [x] Videos over 20 MB are handled through the local Bot API server; every file is virus-scanned before it can be downloaded. (2026-12-13 on crm.lift.md: Railway `telegram-bot-api` and `clamav` services; Max's 80 MB video was stored through our server at 20:12 UTC and scanned `clean`; rescan of 11 older files, none infected.)

## M6. Sales pipeline and contracts

**Outcome (PRD):** sales tracks prospects on a kanban, prepares commercial offers, sends them to administration for approval, then to project management, legal (contract registration) and accounting (invoices, milestone payments).

**Scope:** `sales` module (leads, opportunities, vendor specification requests, offers with versions, approvals, sales contracts) and its events into projects, register and billing.

**Depends on:** M4.

**Deliverables:** sales board; vendor specification request form; offer editor with versions; approval flow for administration; contract registration for legal; milestone payment schedule visible to accounting; `sales` schema migrations.

**Acceptance criteria:**
- [x] Leads and opportunities move on a sales board.
- [x] A vendor specification can be requested and attached before an offer is drafted.
- [x] An offer approved by administration creates a project and a contract registration task for legal.
- [x] A registered contract appears in the register, and its milestone payments are visible to accounting.

## M7. Management overview

**Outcome (PRD):** administration sees problems, debtors and creditors, project stages, servicing summary, accounting brief and a budget forecast.

**Scope:** `reporting` module with materialized views over published `v_public_*` views; one overview page; charts use the M0 `Chart` wrapper.

**Depends on:** M2, M3, M4, M6; OQ-08.

**Deliverables:** overview page; debtor and creditor reports; servicing summary; project pipeline; accounting brief; leads summary; budget forecast; refresh jobs.

**Acceptance criteria:**
- [x] One page shows open problems, debtors and creditors, overdue totals, idle elevators, project stages, an accounting brief, new leads and a budget forecast, refreshed after each month close and nightly.
- [x] Each figure links to the list that produced it.

## M8. Extended accounting

**Outcome (PRD):** salary distribution, statements of works from sales contracts, corporate email integration, and optionally MSign.

**Scope:** `payroll` module if OQ-06 keeps salaries here; statements from sales-contract milestones in `billing`; corporate email in `notifications`; optional MSign adapter.

**Depends on:** M2, M6; OQ-06, OQ-14, OQ-20.

**Plan:** [m8-extended-accounting.plan.md](../.claude/plans/m8-extended-accounting.plan.md) ([ADR-061](DECISIONS.md#adr-061)), posted to Max 2026-12-13; built under "Skip m5 and move up to m8 incl" with the plan's defaults for OQ-06, OQ-14 and OQ-20.

**Acceptance criteria:**
- [x] A due milestone of a registered contract becomes one approved statement with a PDF act and one e-Factura invoice, however many times "Issue" is pressed; VAT follows the building type and net + VAT equals the milestone amount (phase 2, `tests/integration/billing-milestones.test.ts`).
- [x] Milestone statements are paid, allocated, bank-matched and shown in receivables like monthly ones; monthly generation, approval and close are unchanged for servicing statements (phases 1-2, `billing-milestone-month.test.ts`, `billing-milestones.test.ts`).
- [x] Milestones can be changed with a reason by `sales.milestone.write` holders until one is due or invoiced; then they are fixed (phase 2).
- [x] Accounting sends each client its approved statements (PDF) and invoice reference by email in the client's language; every send, resend and failure is logged; no email leaves inside a request (phases 3-4, `notifications-documents.test.ts`, `billing-send.test.ts`).
- [x] A payroll month is generated from base salaries and credited installations, gets leave, additions, deductions and withholdings, is approved, exported to XLSX (1C and bank sheets) and marked paid; approved and paid months can't change (phases 5-7, `payroll.test.ts`, `payroll-schema.test.ts`, e2e `payroll.spec.ts`).
- [x] Only users with an explicit `payroll.*` grant see payroll data: not roles, not the Global Admin by default, not the audit log, not `lift_readonly` (phase 5, `explicit-permissions.test.ts`, `payroll-schema.test.ts`).
- [ ] MSign recorded as deferred (ADR-061); no open critical or high security finding; ro, ru, en; axe clean in light, dark and on a phone. **MSign is deferred** (OQ-14 default, [ADR-061](DECISIONS.md#adr-061)): no adapter is built, documents are signed outside the platform. Left open: the deferral is Max's to confirm, and the payroll e2e spec had one axe dark-mode failure in 11 local runs that did not reproduce (PROGRESS known issues).

---

## Company directory (built now, ADR-062)

**Outcome:** staff find any Moldovan company by name or IDNO from the ASP state register, new clients are filled in from it with duplicate and status warnings, and accounting sees when a client goes into liquidation or insolvency.

**Plan:** [m1-company-directory.plan.md](../.claude/plans/m1-company-directory.plan.md) ([ADR-046](DECISIONS.md#adr-046), amended by [ADR-062](DECISIONS.md#adr-062)). Max moved it out of M1 on 2026-12-12 and scheduled it after Phase 5; on 2026-12-13 ("Company directory finalize") he decided to build it now. Steps 1 to 5 (parsers, schema, import, download job, search) are on branch `claude/companydir`, ported from draft PR #5. The UI steps (6 and 7) and hardening (8) remain.

**Acceptance criteria:** the ASP file imports in under 5 minutes; a re-run of the same file reports "unchanged"; a file with missing columns or a large row drop is rejected and changes nothing; searching by IDNO, by a Latin or Cyrillic name, or by a name with its legal form finds the company in under 50 ms (95th percentile); a client can be created from the register with a duplicate-IDNO warning.

## Mobile app for field staff (after M5, ADR-066)

**Outcome:** technicians and installers reach the field pages in one tap from Telegram or the phone home screen, scan stickers in-app and are not asked to log in again, with no second codebase.

**Plan:** [mobile-app.plan.md](../.claude/plans/mobile-app.plan.md). Max chose a Telegram Mini App plus an installable web app on 2026-12-13 ([ADR-066](DECISIONS.md#adr-066)); no new dependency, no native store apps. Starts after M5, whose Telegram linking it uses.

**Acceptance criteria:**
- [ ] Lighthouse "installable" passes for `/ro/m` on Android Chrome; the installed app opens full screen on the field home (Android and iPhone screenshots).
- [x] `init-data.test.ts` (telegram engine): a valid launch payload passes; a changed field, a wrong bot token or data older than 5 minutes is refused (reuse is refused by `auth-telegram.test.ts`); 100% branch coverage of the engine file.
- [x] `auth-telegram.test.ts`: a linked technician gets an `origin = telegram` session lasting 24 hours; unlinked, deactivated and 2FA-role users get `403` and no session; refusals with a known user (2FA role, deactivated) and every success are audited, the rest logged (ADR-066, as built).
- [ ] In Telegram on Android and iPhone, the bot's menu button opens the field home signed in, with no password, in under 3 seconds on 4G (timed, recorded in PROGRESS).
- [ ] The Telegram scanner opens a scanned sticker's lift page and logs one scan; a foreign QR code navigates nowhere.
- [x] A `startapp=lift_<code>` launch signs in to `/{locale}/m?lift=<code>`, which opens that lift (`auth-telegram.test.ts` and the field home page; a browser e2e can't produce Telegram's signed launch, so the device check covers the last step).
- [ ] A photo and a 100 MB video uploaded from the Mini App reach `verified` on Android and iPhone.
- [x] The CSP is unchanged and keeps `frame-ancestors 'none'` on every route; Telegram's script is appended only inside Telegram by nonce-trusted code (`'strict-dynamic'`, ADR-066 as built; existing `csp.test.ts`).
- [ ] No new npm dependency; all quality gates pass; no axe violations on `/m` and `/tg` (light, dark, phone).

## Elevator map (confirmed 2026-12-14, ADR-071)

**Outcome:** every lift has a pin on its building, everyone (office and field) browses all lifts on one map with filters, each elevator page shows a small map, and technicians can set a lift's location from the phone.

**Plan:** [elevator-map.plan.md](../.claude/plans/elevator-map.plan.md), confirmed by Max 2026-12-14 09:12 Chisinau (revision 2: no approval step, grey = not checked, every role sees the map). Building on `claude/project-thread-tho0ob` (PR #85).

**Acceptance criteria:**
- [ ] `/register/map` shows every active lift whose building has a pin, with clusters; with 600 demo lifts, navigation until pins are drawn takes under 2 s (median of 5 Playwright runs on dev, outside CI, recorded in PROGRESS).
- [x] On the map and the elevator map card, no browser request leaves the app origin and the configured storage origin once the self-hosted map is on (e2e network log; if Max keeps OpenFreeMap, its host is the one allowed extra). Verified 2026-12-14 on a local run with the real Moldova file: 16 tile ranges, 0 requests to other hosts; to repeat on dev once `MAP_TILES_KEY` is set there.
- [ ] Each filter (state, client, technician, building type, locality, not checked, only my lifts) narrows pins and the list to exactly the matching lifts (component and e2e tests). Built: search (address, client, lift), pin colour (includes not checked), locality, only my lifts (unit tests on `filterMapBuildings`, e2e on search). Not built: technician and building type filters.
- [x] Every role sees the map; without `register.location.write` nobody can set, move, mark checked or clear a pin or run the lookup (integration tests per permission).
- [ ] Address lookup sends at most 1 request a second (unit test), never overwrites an existing pin, leaves results grey; a one-off real run on dev pins at least 90% of demo buildings (count in PROGRESS).
- [x] Set, move, mark checked and clear each write exactly one audit row with old and new position in the same transaction; an address change clears the checked mark (integration tests).
- [ ] "I'm here: set location" moves the pin to the phone's position at once, checked, with accuracy (e2e with mocked geolocation); Max signs off on Telegram and the installed app on his phone.
- [ ] Every elevator page (office and phone) shows a small map with its pin or "No location yet"; light and dark maps follow the tokens; no axe violations on the map pages.
- [ ] All quality gates pass and Max signs off on screenshots.

## Phase 5: Infrastructure and production

**Outcome (Max's Phase 5):** staging and production run on infrastructure Max has approved, with automated deploys, monitoring and tested backups.

**Scope:** the data-residency check (OQ-10); hosting provider, location, server size and deployment platform (plain Compose over SSH or Coolify) chosen against [DEPLOYMENT.md](DEPLOYMENT.md#10-hosting-selection-phase-5) and recorded as an ADR; domain and accounts (OQ-21); staging and production servers; `compose.prod.yml` and `deploy.yml`; secrets in the platform store; pgBackRest and object backups to a second provider; error tracking and uptime monitoring; restore runbook; optional Cloudflare in front.

**Plan:** [`.claude/plans/p5-production.plan.md`](../.claude/plans/p5-production.plan.md), posted 2026-12-13; confirmed by Max 2026-12-13 (hosting: [ADR-064](DECISIONS.md#adr-064), Railway, Amsterdam).

**Depends on:** M0 (the image builds in CI). Timing: the provider is selected before the M2 parallel run with time to deploy and verify staging ([ADR-033](DECISIONS.md#adr-033)). Nothing is bought before Max approves the cost estimate.

**Deliverables:** the hosting ADR with cost estimate; staging and production environments; deploy and rollback workflows; backup and monitoring setup; `docs/runbooks/restore.md`.

**Acceptance criteria:**
- [ ] A merge to `main` deploys to staging automatically and passes the health check; a production deploy needs Max's approval and records image SHA, migrations and approver.
- [ ] A failed health check after a production deploy rolls back to the previous image automatically.
- [ ] Postgres, object storage and the worker are not reachable from the internet (external port scan shows only 80 and 443).
- [ ] A restore from the off-site backup onto staging succeeds within the RTO and is recorded in [PROGRESS.md](PROGRESS.md).
- [ ] The production location satisfies the lawyer's answer to OQ-10; production secrets are absent from Git, images and logs (gitleaks and a log review).

---

## M9. Email inbox (Gmail) and corporate file storage

**Outcome:** each employee works their own corporate Gmail inside the platform (read, reply, mark read, archive, label, trash, kept in step with Gmail); client correspondence shows on the client's page; the shared addresses become work queues that turn emails into idle reports, purchase requests or project tasks; attachments can be saved to Private or Shared corporate storage in a new Files area.

**Plan:** [m9-email-inbox.plan.md](../.claude/plans/m9-email-inbox.plan.md) ([ADR-065](DECISIONS.md#adr-065); plan confirmed by Max 2026-12-13 13:05 Chisinau with his answers to the plan questions). Max wants it in the **first production version** (2026-12-13), so it is a go-live item next to Phase 5; revision 2 (same day) made the personal mailbox the employee's full corporate inbox with the `gmail.modify` scope and added Files; revision 3 applied his answers (owner-only personal mail, domain matching, attachments and signatures in replies, per-folder rights). It reverses M8's "no mailbox reading" ([ADR-061](DECISIONS.md#adr-061)).

**Depends on:** M1 (register addresses), M2 (idle reports), M4 (purchase requests, project tasks), `documents` storage; Phase 5 production for real mailboxes; Max's Google Workspace setup (Internal OAuth app); the lawyer's staff and client notice (Law 195/2024).

**Acceptance criteria:**
- [ ] A staff user connects their own corporate Gmail and sees it Active within 1 minute; only their own address can be connected as personal; the refresh token is stored only sealed; disconnecting revokes it.
- [ ] A new email shows in the platform inbox within 2 minutes, and read, archive, label and trash done in the platform show in Gmail within 2 minutes (production check, test mailbox, 10 emails each).
- [ ] A personal inbox and private files are invisible to every other user, the Global Admin included, also on client pages; a client page shows shared-inbox threads to members by exact and domain match, domain matches badged, public providers never matched.
- [ ] An email in a shared inbox becomes an idle report, a purchase request or a project task in one action, linked both ways (built, `mail-queue.test.ts`; e2e `mail-inbox.spec.ts` open); non-members get 404 (done: `mail-queue.test.ts`).
- [ ] A reply with an attachment, a photo, a link and the address's signature lands in the same Gmail thread and in Sent (production check, open); a retried send job sends once (done: `mail-compose.test.ts`); the Global Admin edits the company signature and any address's own (done: `mail-compose.test.ts`).
- [ ] (saving: done in `mail-attachments.test.ts`; e2e open) An attachment is saved to My Files or a Shared folder in one action and downloads with the same sha256; shared folder rights set by the creator are enforced and the Global Admin can change them (e2e `files.spec.ts`).
- [ ] No subject, body, address, file name or token in logs or audit rows; no external call inside a request; `lift_readonly` can't read `mail` or `files`.
- [ ] Purge, erase by address, bin purge and leaver hand-over work as the plan defines (integration tests).
- [ ] The Google OAuth app is Internal (Max's sign-off), and the lawyer approved the notice before the first real mailbox connects.
- [ ] Standard gate green (lint, format, typecheck, i18n, sql:check, unit, component, integration, build, e2e, auth e2e; axe light, dark, phone; no open critical or high security finding).

## QR sticker printing (office Zebra ZD421t, ADR-072)

**Outcome:** office staff print durable QR stickers for any lift, building or every unprinted tag with one "Send to Printer" click in the CRM, on a Zebra ZD421t with white polyester labels.

**Plan:** [qr-label-printer.plan.md](../.claude/plans/qr-label-printer.plan.md), confirmed and built 2026-12-14 with a demo printer; the gateway runs inside the worker (ADR-072). The hardware spike (phase 0) and the criteria that need the real printer wait for it.

**Acceptance criteria:**
- [x] `zpl.test.ts`: golden ZPL for three labels (short, long, diacritics) matches exactly; the encoded QR URL equals `qrUrl()`; 100% branch coverage of `engine/zpl.ts`. (14 tests; 100% branches)
- [x] `printing` integration tests: only `printing.printers.manage` adds or changes printers, only `register.qr.manage` holders queue sticker jobs; the printer secret is stored hashed and shown once; every change is audited. (`tests/integration/printing.test.ts`, 10 tests)
- [x] Gateway protocol tests against the fake printer: wrong secret, unknown serial, disabled printer, text and oversized frames refused; the newest connection for a serial replaces the old one; a job reaches the printer once and is `done`; paper out and offline end `failed` with the reason and a bell; a gateway killed mid-send leaves the job `unknown`, never resent; two gateways never send the same job. (`print-gateway.test.ts`, 5 tests, plus the two-gateway race in `printing.test.ts`; text frames are accepted until phase 0 shows what the printer sends, and "a gateway killed mid-send" is covered by the lease sweep test)
- [x] Tags are marked printed only after the job is `done`, once, and only while still live; a failed or partial job leaves them unprinted (integration test). (`printing.test.ts`, a rotated tag stays unprinted)
- [ ] On the real ZD421t: one sticker prints within 10 seconds of "Send to Printer"; 50 stickers for a building print in one job; each scans to the right lift page from 5 to 25 cm in dim light on an older Android phone and an iPhone (photos in PROGRESS).
- [ ] The ZPL download prints the same label from the Zebra Setup Utilities without the gateway.
- [ ] Standard gate green; no critical or high security finding; axe passes on the Printers page and print dialogs (light, dark, phone); `ws` is the only new dependency.

## CRM revision 1 (Max's ten remarks, ADR-074)

**Outcome:** the ten changes from Max's `revise_1.docx` (2026-12-14): client tabs by agreement, sortable register lists with whole-row links, sticker preview, map zoom and share, billing checkboxes and visible stopped-day deductions (PR A); per-stop billing exclusion, parts to purchase requests, one Resolved per query card (PR B); receivable types, manual receivables, a period filter and payments against a type (PR C).

**Plan:** [crm-revision-1.plan.md](../.claude/plans/crm-revision-1.plan.md), the five business rules approved by Max on 2026-12-14.

**Acceptance criteria:**
- [x] Clients tabs and the Elevators agreement and equipment filters return the right rows; a lift under two contracts is listed once (`tests/integration/register.test.ts`, "splits clients and lifts by agreement and equipment type").
- [x] Every register column sorts both ways, missing values last; search and filters stay in SQL (`src/modules/register/ui/table-defs.test.tsx`).
- [x] The whole row is the link with the blue hover, one tab stop per row, row controls stay clickable (`data-table.test.tsx`).
- [x] Sticker preview on the elevator page for sticker managers; a locality pick zooms the map; Share gives a valid Google Maps URL (`map-link.test.ts`).
- [x] 30-day month, 6 stopped days, fee 1,500.00 lei: 300.00 lei off shown in blue bold; generating for ticked clients leaves the others alone (`billing-statements.test.ts`, `billing-screens.test.tsx`).
- [x] PR B: approve without price creates a purchase request with responsible person and media; unpriced billable part warns at close; a stop marked "not excluded" keeps the whole fee; Resolved applies every chip in one transaction with audit rows (`procurement-bridges.test.ts` "sends an unpriced part...", `servicing-records.test.ts` "approves a part with or without a price..." and "switch a stop in or out of billing", `telegram-picker.test.ts` "resolves a card's chips", `queue-screens.test.tsx`, `queries-screen.test.tsx`).
- [x] PR C: add and list receivables by period and type; a payment against a manual receivable lowers it; RBAC tests for `billing.receivable_type.manage` (`tests/integration/billing-receivables.test.ts`, four tests; `open-items.test.tsx`).
- [x] Standard gate green on each PR; code, security and database reviews recorded in the PR and PROGRESS ([audit](audits/CRM-REVISION-1.md)).

## Tasks from Telegram @mentions (general tasks, ADR-076)

**Outcome:** "@ion schimbați contactorul" in a Telegram group gives Ion a CRM task; general tasks for everyone in Overview > Tasks (Max 2026-12-14, "General tasks for everyone", "Build it as planned").

**Plan:** [telegram-mention-tasks.plan.md](../.claude/plans/telegram-mention-tasks.plan.md).

**Acceptance criteria:**
- [x] "@vasile_m schimbați contactorul L-…" creates one open task linked to the lift, once per message, with an audit row (`tests/integration/telegram-mention-tasks.test.ts`).
- [x] The assignee gets the bell and a private message with "✅ Готово"; pressing it closes the task and tells the giver; someone else's press changes nothing (same file).
- [x] An unlinked person (one hint a day), an unlinked sender, the bot, oneself and a private chat create nothing; a task message is not asked "which lift?" (same file).
- [x] RBAC: giver and assignee see the task, another technician doesn't, Global Admin does; only the giver cancels or edits (`tests/integration/tasks.test.ts`, `telegram-mention-tasks.test.ts`).
- [x] `/mytasks` lists general tasks with project tasks (`telegram-mention-tasks.test.ts`, `telegram-picker.test.ts`).
- [ ] Standard gate green on the PR; code, security and database reviews recorded in the PR and PROGRESS.


## CRM revision 2 (leads, offers, project stages, permits, rosters, fixes)

**Outcome:** the project manager's remarks sent by Max on 2026-12-15: a lead needs only name, contact and source, with project and building stage and a client elevator specification instead of vendor requests (PR A); Shaft Construction and Installation Design steps (with a CTSiC/INST permits board) and a prepayment gate before Ordering, on the four existing stages (PR B); a maintenance roster and an installation roster, one per technician, with visits recorded in the CRM and assigned visits as CRM tasks (PR C); the Telegram bot parts are Part 2 of the same plan. Max's `revise_2.docx` (2026-12-15) adds: the Back in Service fix, three elevator states and board alignment (PR D, first); offers for any lead, prospect to client, manual sales contracts, milestones on the contract with links to statements (PR E); one task list and Billing Months always listed (PR F). `revise_3.docx` and `revise_telegram1.docx` (2026-12-15) add queries search and media, an Installation menu section (PR G), debtors by department, deferrals and client notices (PR H), and the bot changes T1 to T3.

**Plan:** [crm-revision-2.plan.md](../.claude/plans/crm-revision-2.plan.md), confirmed by Max 2026-12-15 ("ok proceed"); building, PR D first.

**Acceptance criteria** (from the plan; ticked as each PR is built):

- [x] 1. A lead with only name, phone and source saves; without a phone and email, or without a source, it is refused. *(`tests/integration/sales-leads.test.ts` "lead rules", `src/modules/sales/schemas.test.ts`; the message is `errors.contactRequired`.)*
- [x] 2. Project stage and building stage save and show on the lead; the title is filled from the name when empty. *(`sales-leads.test.ts`, `sales/engine/lead.test.ts`.)*
- [x] 3. Moving to Offer without a specification is refused (`spec_required`); with one it passes. "Request specification" is gone from the page. *(`sales/engine/pipeline.test.ts`, `sales-leads.test.ts` "Offer gate", `sales-screens.test.tsx`.)*
- [x] 4. A new project has Shaft Construction and Installation Design steps and CTSiC and INST permit cards; Installation Design can't be Done while a permit is open. *(`tests/integration/project-permits.test.ts`, `projects/engine/configuration.test.ts`, `configuration-screens.test.tsx`, e2e `projects.spec.ts`.)*
- [x] 5. Configuration > Ordering is refused while the prepayment is unpaid, except by the accountant with a reason; paid in full, it passes. *(`tests/integration/sales-contracts.test.ts` with the real `prepaymentPolicy`, `configuration.test.ts` gate cases.)*
- [x] 6. A visit a technician records in the CRM creates a Visited roster entry for that person, lift and day within one worker run. *(`tests/integration/roster.test.ts` "puts a technician's recorded visit in their roster, once".)*
- [x] 7. Assigning a visit creates a Planned entry, a general task and a bell notification; recording a visit on that lift that day marks it Visited and closes the task. *(`roster.test.ts` "assigns a visit..." and "closes a plan from a visit a day late"; e2e `roster.spec.ts`.)*
- [x] 8. Assigning installers to a project creates their entries and tasks; Procurement > Installation is refused without an assigned installer. *(`roster.test.ts` crew gate with the real `crewPolicy`, also refused once the crew's stretch has ended.)*
- [x] 9. RBAC: only `roster.maintenance.manage` assigns maintenance visits, only `roster.installation.manage` assigns installers; technicians see only their own entries. *(`roster.test.ts` "lets only the right managers assign", `permission-coverage.test.ts`.)*
- [x] 10. PR D: Back in Service on a stop with a later planned return date saves and moves the date. *(`servicing-records.test.ts`, `board.test.ts`; PR #123.)*
- [x] 11. PR D: only In Service, Out of Service and Broken appear in the CRM; Broken excludes the days and Out of Service bills them. *(`billing-statements.test.ts` "bills an Out of Service stop and leaves Broken days out", `servicing-records.test.ts` billing default per kind, `board.test.ts`.)*
- [x] 12. PR E: an offer is created on a prospect-only lead and approved once the client is added (from the company directory through Qualify); a sales contract made by hand with milestones that add up is saved and registered, wrong totals are refused. *(`tests/integration/sales-prospect-contracts.test.ts`, `offers-panel.test.tsx`, `pipeline.test.ts`.)*
- [x] 13. PR E: a billed milestone links to its statement and the statement back to the contract and milestone. *(`contract-screen.test.tsx`, `describeMilestones` in `sales-prospect-contracts.test.ts`; issuing itself is covered by `billing-milestones.test.ts`.)*
- [x] 14. PR F: Overview > Tasks lists general and project tasks together with the source filter; December shows in Billing Months before any statement exists. *(`tasks-screen.test.tsx`, `billing-screens.test.tsx` PeriodsScreen, `listPeriods` in `billing-statements.test.ts`, e2e `projects.spec.ts`.)*
- [x] 15. PR F: a reminder every 2 hours rings the bell until the task is done or stopped, only 08:00 to 20:00; an Urgent task sorts first; an overdue task shows in the overdue colour; the latest note shows on the row. *(`tests/integration/task-reminders.test.ts`, `engine/tasks.test.ts`, `tasks-screen.test.tsx`.)*
- [x] 16. PR G: searching a technician's name, an Elevator code or a word finds the query; the media grid groups photos by day and Elevator and links to that day's report; one voice note plays at a time; a Buyer gets a task that follows the request. *(`telegram-picker.test.ts` search test, `queries-screen.test.tsx`, `procurement-bridges.test.ts` Buyer tests.)*
- [x] 17. PR H: the Debtors card and Receivables split overdue by Servicing, Projects, Installation; an approved deferral moves the due date and is in the history *(part 1: `billing-deferrals.test.ts`, `engine.test.ts` department split, `open-items.test.tsx`)*; "Not now" on a payment notice creates a task; a sent notice is logged *(part 2: `client-messages.test.ts`, `client-messages.test.tsx`)*.
- [x] 18. T1: each message is answered in its own language; a photo alone gets the question; Planned Maintenance and False Call need no office action; a rescue report is recorded and closed; the address answer is not stored as a note. *(`telegram-picker.test.ts` "answers each message in its own language", "asks once for the problem when a known elevator gets only photos", "Planned maintenance and False call go into the history at once", "a rescue report is recorded and its visit closed", "marks a typed answer to 'which elevator?' so it never becomes a note"; PRs #132, #133.)*
- [x] 19. T2: an open visit is reminded every 30 minutes, 08:00 to 20:00, and not after closing; the next report opens a new visit. *(`telegram-picker.test.ts` "reminds a technician of a visit still open every 30 minutes"; PR #134.)*
- [x] 20. T3: an installation group message becomes an Installation Query linked to its project; a blocking problem shows on the project; Ask sends one private message to the chosen person; Make Task links the task. *(`telegram-picker.test.ts` "query card actions and launch blockers" (3 tests); roster and task notices "sends a planned visit to the technician's Telegram with a Done button"; PRs #135, #136.)*
- [x] 21. Standard gate green on each PR; code, security and database reviews recorded; verification loop and compliance audit in [CRM-REVISION-2.md](audits/CRM-REVISION-2.md).

## Telegram bot v2 (maintenance and installation as two logics)

**Outcome:** Max's 44 suggestions on the bot logic doc (2026-12-17): the maintenance group (Head Of Servicing) and the installation group (Head Of Installation) work as two separate logics. Maintenance: a message without a lift joins the sender's open visit, a visit closes through "В работе" or "Не работает" and "Нужны запчасти?", the model adds one extra status, visits close at 20:00, the chat keeps only the card. Installation: project first, then the lift, three buttons. Tasks: "Взять в работу" and "Переназначить".

**Plan:** [telegram-bot-v2.plan.md](../.claude/plans/telegram-bot-v2.plan.md), confirmed by Max 2026-12-18 with the QR library ([ADR-091](DECISIONS.md#adr-091)).

**Acceptance criteria:**
- [x] 1. A maintenance-group message with a lift code opens a visit; three later messages without a code from the same sender join it without a question; a message from another sender without a code is asked "which lift?". *(PR B: `telegram-picker.test.ts` "puts messages naming no lift into the sender's open visit, and asks anyone else")*
- [x] 2. Close visit, Не работает, Нужны запчасти? Нет, a reason: the lift is Out of Service, the stop has the reason and Exclude from billing off, the visit is closed `out_of_service`. *(`telegram-picker.test.ts` "closes Not working, no parts, with the reason", billing asserted since PR C)*
- [x] 3. Close visit, В работе, Да, photo and words: one part request pending approval, the open stop ended, the visit closed `in_service`. *(PR B: "closes Working with parts", "takes the part photo as part of the answer", "takes a captioned part photo as the whole answer")*
- [x] 4. The closed visit's extra status lands as the right history kind (fake model); the office's reject removes it from the lift history. *(PR C: `engine/visit-status.test.ts`; `telegram-picker.test.ts` "reads the closed visit's extra status into the history", "writes a technician's note into the history at once")*
- [x] 5. At 20:00 Chisinau an open visit closes `auto`; the Head Of Servicing has a bell and a queued Telegram message. *(PR D: `telegram-picker.test.ts` "closes the day's open visits at 20:00...")*
- [x] 6. After close, delete requests are queued for every visit message under 48 hours except the card, only once all its files are stored. *(PR D: `telegram-picker.test.ts` "leaves only the card in the group ten minutes after a visit closes..."; also kept: @mention tasks; only where the bot may delete)*
- [x] 7. A maintenance group never matches a lift without a live servicing contract *(PR A: `telegram-picker.test.ts` "finds only lifts under a servicing contract in the maintenance group")*; an installation group lists only installation projects *(the projects module holds installation projects only; "offers open projects first in the installation group")*.
- [x] 8. A photographed QR sticker names its lift *(PR A: `integrations/zxing/qr.test.ts` decodes a real QR image; `telegram-picker.test.ts` "reads a photographed QR sticker as the lift and answers the question", "leaves the question when a photo's code is a replaced sticker or no sticker")*.
- [x] 9. An installation report on a project with two elevators asks "which lift?" with both; the three buttons create progress, problem and materials suggestions. *(PR E: `telegram-picker.test.ts` "asks which lift of an installation project, and offers the three buttons", "applies project reports and materials under Installation Queries"; `engine/actions.test.ts`)*
- [x] 10. Взять в работу sets `in_progress`; Переназначить by the creator moves the task and messages the new assignee; a self-mention creates a task. *(PR F: `telegram-mention-tasks.test.ts` "takes a task on, reassigns it from Telegram, and gives a task to oneself"; `service/mentions.test.ts`. In progress is stored as `started_at` on an open task, ADR-093)*
- [x] 11. Standard gate green on each PR; code, security and database reviews recorded; verification loop and ECC compliance audit saved. *(Done except Max's live check after merge: [TELEGRAM-BOT-V2.md](audits/TELEGRAM-BOT-V2.md))*

## MTender tenders (public procurement, ADR-095)

**Outcome:** the CRM lists public tenders about elevators, escalators, travelators, platforms and related work from MTender as suggestions; the procurement department decides which ones the company takes part in; the procurement department fills in the participation; rights are role permissions.

**Plan:** [mtender-tenders.plan.md](../.claude/plans/mtender-tenders.plan.md), confirmed by Max 2026-12-19; built in one PR, in review.

**Acceptance criteria:**
- [x] 1. The match engine keeps every recorded fixture whose items carry a listed CPV code or a listed keyword (RO or RU, with or without diacritics) and drops the non-matching fixtures; a property test shows any code under a listed parent matches. *(`tenders/engine/match.test.ts`)*
- [x] 2. `tenders.sync` on the fake feed stores matching processes once, advances the cursor, updates a kept tender's deadline, marks a cancelled one, survives an empty 200 answer, and a second run with no changes writes nothing. *(integration `tenders-sync.test.ts`)*
- [x] 3. Each service refuses a user without its permission (`tenders.read`, `tenders.decide`, `tenders.bid`, `tenders.settings`) and writes an audit row on every change. *(integration `tenders.test.ts`, RBAC cases)*
- [x] 4. e2e: a suggestion is set to Participate, procurement fills lots, price and platform, marks it Submitted; it shows under Participating. *(`e2e/tenders.spec.ts` sets Participate, fills in platform and notes, sees it under Participating and undoes it, with axe checks; passed locally 2026-12-19. Lots, prices and Submitted are covered by integration `tenders.test.ts`.)*
- [x] 5. An award to the company's IDNO proposes Won, to another supplier proposes Lost. *(`tenders/engine/outcome.test.ts`)*
- [x] 6. Daily suggestions bell and the 3-day deadline reminder are created once. *(integration)*
- [ ] 7. Live: on crm.lift.md the first run finds at least one real elevator tender from the last 90 days, and Max checks the list. *(Max)*
- [x] 8. Standard gate green on each PR; code, security and database reviews recorded; verification loop and ECC audit saved. *([audits/MTENDER-TENDERS.md](audits/MTENDER-TENDERS.md); CI on the PR)*

## Telegram notices (CRM bell and tasks in Telegram, ADR-097)

**Outcome:** every CRM bell notice and every new task also reaches the person's private Telegram chat, and each person chooses in Profile which kinds come to the bell and to Telegram, their quiet hours and their burst limit.

**Plan:** [telegram-bell-notices.plan.md](../.claude/plans/telegram-bell-notices.plan.md), confirmed by Max 2026-12-19 ("Build it"); built on PR #147, in review.

**Acceptance criteria:**
- [x] 1. Every bell template has a `describeNotice` case, and the bell renders the same text and link as before. *(`notifications/service/describe.test.ts`; the `Record` type fails the build if a template has no case)*
- [x] 2. A bell row for a linked user with the switch on queues exactly one Telegram message with the bell's words and an Open in CRM link; a repeated event queues nothing. *(integration `telegram-bell-notices.test.ts`)*
- [x] 3. Nothing is sent to an unlinked or deactivated user, a user without the template's permission at send time, or a user who switched that kind off in Telegram; a kind switched off in the bell writes no bell row. *(integration)*
- [x] 3a. Every template belongs to one kind; the Profile card shows only the kinds the person holds and saves each switch (no audit row). *(`categories` coverage, `settings-card.test.tsx`, integration; no e2e yet, see PROGRESS)*
- [x] 4. `tasks.task.assigned`, `tasks.task.reminder` and `telegram.visit.auto_closed` reach Telegram once only (their own message). *(integration)*
- [x] 5. With the default settings, a notice written at 22:00 Chisinau is sent at 08:00 and the sixth notice within 10 minutes becomes one "N more" message; own quiet hours (across midnight, switched off) and limits (no limit) follow the person's choice. *(`telegram/engine/quiet.test.ts`, integration with a fixed clock)*
- [x] 6. Standard gate green; reviews recorded; verification loop and ECC audit saved. *([audits/TELEGRAM-BELL-NOTICES.md](audits/TELEGRAM-BELL-NOTICES.md); CI on PR #147)*
- [ ] 7. Live: Max gets a project task and a tender notice in Telegram on crm.lift.md. *(Max)*

## Calendar in Tasks (meetings and reminders, ADR-099)

**Outcome:** in Overview > Tasks each person plans tasks and meetings on a calendar (month, week, day, agenda), invites colleagues, and gets reminders in the CRM and in Telegram (Max, 2026-12-20).

**Plan:** [tasks-calendar.plan.md](../.claude/plans/tasks-calendar.plan.md), proposed 2026-12-20, approved by Max 2026-12-29.

**Acceptance criteria:**
- [x] 1. Tasks with a due day (and time) and my meetings appear on the right day and time in Month, Week, Day and Agenda, in Chisinau time, ro/ru/en. *(`calendar.test.tsx`, `tasks-calendar.spec.ts`)*
- [x] 2. The giver drags a task to another day and its due day changes with an audit row; the assignee can't drag it; the organiser moves a meeting by drag. *(`tasks-calendar.test.ts`, `tasks-calendar.spec.ts`)*
- [x] 3. A meeting with three participants rings each one's bell (and Telegram, per their settings) when made, changed and cancelled; answers reach the organiser; Going in Telegram sets the answer. *(`tasks-calendar.test.ts`, `telegram-mention-tasks.test.ts`)*
- [x] 4. A 15-minute reminder rings once per occurrence at the right time, across a daylight saving change too; a cancelled occurrence rings nothing. *(`engine/calendar.test.ts`, `tasks-calendar.test.ts`)*
- [x] 5. A participant sees the meeting; a colleague not invited sees only a Busy block; Global Admin sees it in full; nobody sees another person's tasks beyond the List's rules. *(`tasks-calendar.test.ts`, `permission-coverage.test.ts`)*
- [x] 6. The calendar link returns a valid iCalendar file with the person's own items only; a replaced link answers 404. *(`tasks-calendar.test.ts`, `ical.test.ts`, `calendar-route.test.ts`)*
- [x] 7. Standard gate green; reviews recorded; verification loop and ECC audit saved. *([TASKS-CALENDAR.md](audits/TASKS-CALENDAR.md))*
- [ ] 8. Live: Max plans a meeting with a colleague on crm.lift.md and both get the reminder in Telegram. *(Max)*

## Administration > Audit (whole audit log in one place)

Plan: [audit-log-page.plan.md](../.claude/plans/audit-log-page.plan.md), confirmed by Max 2026-12-19 (ADR-067 amended).

- [x] 1. A Global Admin opens Administration > Audit and sees the newest entries first, 50 a page, with who, action, object and note. *(`audit-search.test.ts`, `audit-screen.test.tsx`)*
- [x] 2. Filters by person (or the system), module, period (Chisinau days) and text narrow the list; wildcards are literal; the URL keeps them. *(`audit-search.test.ts`)*
- [x] 3. Without `audit.read` the services refuse and the page is 404 with no menu link; payroll entries only with `payroll.read`; personal mail and Files entries only to their author. *(`audit-search.test.ts`, `permission-coverage.test.ts`)*
- [x] 4. The Backup Downloaded notice opens the Audit page filtered to backups. *(`describe.test.ts`)*
- [x] 5. lint, format, typecheck, i18n, sql:check, unit, integration and build pass. *(local 2026-12-19; CI on the PR)*
- [ ] 6. Live: Max opens the notice on crm.lift.md and sees who downloaded the backup. *(Max)*

## Own mail server (Stalwart, ADR-098)

**Outcome:** company mail runs on our own Stalwart server and staff read and send it in the CRM's Mail module; Google Workspace mail is switched off without losing mail.

**Plan:** [own-mail-server.plan.md](../.claude/plans/own-mail-server.plan.md), proposed 2026-12-19, **parked by Max 2026-12-20** (stay on Google; maybe Migadu after go-live) ([ADR-098](DECISIONS.md#adr-098)).

**Acceptance criteria (proposed):**
- [ ] 1. `mail.lift.md` passes external checks: PTR matches, SPF, DKIM and DMARC pass, MTA-STS and TLS-RPT valid, no listing in Spamhaus, Barracuda or UCEPROTECT L1. *(mail-tester score 10/10; DMARC report with 100 % aligned)*
- [ ] 2. Test mail from `mail.lift.md` lands in the inbox (not spam) at Gmail, Outlook.com and Yahoo. *(manual check, 3 of 3)*
- [ ] 3. The JMAP adapter passes its contract tests against a pinned Stalwart container in CI, and the Gmail adapter's tests still pass after R1. *(CI)*
- [ ] 4. A new email shows in CRM Mail within 2 minutes; read, move, junk and trash in the CRM show in a phone mail app within 2 minutes, and the other way round. *(production check, 10 emails each)*
- [ ] 5. A reply with attachment and signature from the CRM lands in the same thread at the recipient and in Sent; a retried send sends once. *(integration test + production check)*
- [ ] 6. After cut-over every migrated mailbox has the same message count per folder as in Google (within the delta pass), and existing CRM thread links, client matches and queue states are kept. *(count report + integration test of the re-keying)*
- [ ] 7. A user with Telegram linked signs in to the CRM with a code from the bot while the mail server is stopped. *(integration test + manual check)*
- [ ] 8. Restore drill: the nightly mail backup restores onto a fresh server and a test mailbox opens with its mail. *(runbook log)*
- [ ] 9. Uptime, blocklist and backup-heartbeat alerts reach Telegram technical notices. *(manual trigger)*
- [ ] 10. Standard gate green on each PR; security, database and TypeScript reviews recorded; verification loop and ECC audit saved.

## Zoho Mail instead of Google Workspace (ADR-112)

**Outcome:** company mail runs on Zoho Mail in the EU, staff read and send it in the CRM's Mail module or in Zoho's own apps; Gmail mailboxes still work in the CRM, and Google can be cancelled without losing mail.

**Plan:** [zoho-mail.plan.md](../.claude/plans/zoho-mail.plan.md), confirmed by Max 2026-12-27: switch first, connector after ([ADR-112](DECISIONS.md#adr-112)).

**Acceptance criteria:**
- [ ] 1. The trial answered every must-have of the plan's section 6 before anything was paid. *(answers in the plan)*
- [x] 2. The adapter passes its contract tests against a real IMAP server in CI: new, moved, copied and deleted messages, read state, a missing UIDVALIDITY and a connection broken mid-message lose and duplicate nothing. *(CI)*
- [x] 3. A moved message keeps its client links, assignee and linked work. *(integration test)*
- [x] 4. The bytes sent hold no Bcc header; a lost answer never sends a message twice. *(unit and integration tests)*
- [ ] 5. A new email shows in CRM Mail within 2 minutes; read, archive and trash show in Zoho within 2 minutes, and the other way round. *(production check, 10 emails each)*
- [ ] 6. Test mail lands in the inbox at Gmail and Outlook.com, with SPF, DKIM and DMARC passing. *(manual check)*
- [ ] 7. A document email and a sign-in code arrive through the CRM's own sender with Google switched off. *(production check)*
- [ ] 8. Message counts per mailbox match Google's, duplicates from labels explained. *(count report)*
- [ ] 9. Drive files are exported and Google sign-ins on `@lift.md` replaced before Workspace is cancelled, if it is. *(Max)*
- [ ] 10. The lawyer has updated the staff notice. *(Max)*
- [ ] 11. Standard gate green on each PR; security, database and TypeScript reviews recorded; verification loop and ECC audit saved.

## News, in-app Help and improvement requests (ADR-100)

**Outcome:** every CRM window has a Help tab (what it is for, a screenshot with numbered markers, step-by-step scenarios, statuses, common mistakes, company notes); staff see each CRM version's changes and company news on Overview, Home and the phone home; anyone can send an improvement request that the Global Admin plans into the next update.

**Plan:** [news-and-help.plan.md](../.claude/plans/news-and-help.plan.md), confirmed by Max 2026-12-20 ("Строй"); step 1 (Help tab, help centre, first article), step 2 (automatic screenshots with numbered markers), step 3 (improvement requests), step 4 (News), step 5 (articles for the 15 main windows), step 7 (articles for every other window), step 6 (company notes) and step 8 (gates, [audit](audits/NEWS-AND-HELP.md)) built.

**Acceptance criteria:**
- [x] 1. Every page under `(app)` and `m` has an article or is on the backlog list; the test fails for a new page without one. *(`help/coverage.test.ts`)*
- [x] 2. The Help tab shows the current page's article in the reader's language and the URL keeps it; `/help` search finds articles in ro, ru and en. *(component tests, e2e `help.spec.ts`)* *(`help-tabs.test.tsx`, `engine/search.test.ts`, `tests/e2e/help.spec.ts`, passed locally 2026-12-20)*
- [x] 3. Without a page's permission its article is hidden in the tab, search and `/help/<id>`. *(`help/service/read.test.ts`: the services need no database, so a unit test covers it; `/help/[id]` answers 404 on null)*
- [x] 4. `pnpm help:screens` produces every screenshot and marker file the articles name, in three languages. *(command result, file test)*
- [x] 5. The 15 most used windows have full articles in three languages with screenshots. *(file test + Max reads three)* *(built in step 5, `help/coverage.test.ts` and `help/screens.test.ts` pass; waits for Max to read three)*
- [x] 6. Any staff member sends an improvement request from a Help tab with the window filled in; the Global Admin moves it through the statuses; the author is notified at each step; colleagues can support it. *(integration + e2e)* *(`tests/integration/suggestions.test.ts`, `tests/e2e/suggestions.spec.ts`, passed locally 2026-12-20)*
- [x] 7. "Copy as task list" gives the planned requests as text; a done request shows "suggested by" in its version news. *(unit + integration)* *(`engine/suggestions.test.ts`; "suggested by" on the version page and the What's new dialog, `tests/integration/news.test.ts`, passed locally 2026-12-20)*
- [x] 8. One version news item lists all its changes, appears once deployed, and the "What's new" dialog shows it once per person. *(unit, integration, component)* *(`news/engine/news.test.ts`, `news/releases/releases.test.ts`, `tests/integration/news.test.ts`; the dialog skips people who joined after the version's day, ADR-100 as built, step 4)*
- [x] 9. Published news shows on Overview, Home, `/m` and `/news`; proposals wait for a publisher and the author hears the result; Important items stay pinned, collect "I have read it", and reach the bell and Telegram once. *(integration + e2e)* *(`tests/integration/news.test.ts`, `tests/e2e/news.spec.ts`, passed locally 2026-12-20)*
- [x] 10. Company notes show under their article; all changes are audited; people without the rights are refused. *(integration, `permission-coverage.test.ts`)* Done 2026-12-20: `tests/integration/help-notes.test.ts`, e2e `help.spec.ts`.
- [x] 11. Standard gate green; reviews recorded; verification loop and ECC audit saved. *(CI, `docs/audits/NEWS-AND-HELP.md`)* Done 2026-12-20: [NEWS-AND-HELP.md](audits/NEWS-AND-HELP.md).
- [x] 12. Live: Max opens Help on three windows, sends an improvement request and posts a test news item on crm.lift.md. *(Max)* Done 2026-12-20: Max confirmed ("Сделал"), which also covers reading three articles (criterion 5).

## Contract files and the orange "no contract file" marker (ADR-101)

**Outcome:** every maintenance contract in the CRM carries its signed copy and other versions; clients and elevators whose contract has no file stand out in orange until someone adds it; the office loads the whole prepared folder of contracts in one go.

**Plan:** [contract-files.plan.md](../.claude/plans/contract-files.plan.md), confirmed by Max 2026-12-22 ("Ок" on PR #180). The former clients and the 4 draft contracts from the documents come in a second PR.

**Acceptance criteria:**
- [x] 1. A user with `register.contract.files` uploads a PDF on a contract page and sees it listed and viewable; a user without it sees no upload control and is refused by the service; a technician cannot list or download contract files. *(`tests/integration/register-contract-files.test.ts`, `register/ui/contract-files.test.tsx`, `permission-coverage.test.ts`, passed locally 2026-12-22)*
- [x] 2. At most one live signed copy per contract. *(database constraint test in `register-contract-files.test.ts`)*
- [ ] 3. After the main import every contract shows the orange marker; after the bulk upload of the prepared folder the "Contract File" filter lists exactly the contracts that have no file (28 expected), with their clients and elevators. *(flags and filters: integration test passed; the real numbers: on crm.lift.md after the real import)*
- [ ] 4. Bulk tab: after the v3 import the prepared folder previews as 180 contracts matched and 0 unknown numbers; confirm attaches them; dropping the same folder again attaches nothing twice. *(the flow: `tests/e2e/contract-files.spec.ts`, passed locally 2026-12-22; the real folder: on crm.lift.md)*
- [x] 5. Draft contracts carry the "Not In Acts" marker and produce no billable unit. *(integration test; loading the 4 real drafts is the second PR)*
- [x] 6. Every add, signed-copy change and remove writes an audit row. *(integration test)*
- [ ] 7. All quality gates pass: lint, format, typecheck, i18n, sql check, unit, component, integration, build, e2e. *(CI on the PR)*

## AI assistant in the CRM (ADR-105)

**Outcome:** a person asks by text or voice how to do something, gets a short answer from the help, and on Show Me a cursor leads them through the real pages and buttons. The person presses every button that changes data.

**Plan:** [ai-assistant.plan.md](../.claude/plans/ai-assistant.plan.md), confirmed by Max 2026-12-25; steps 1 to 5 of 6 built.

**Acceptance criteria:**
- [x] 1. The first 10 guides play from the Help tab to their last step in ro, ru and en, across pages and inside drawers. *(`tests/e2e/guides.spec.ts`, 2026-12-25)* Step 5: every other how-to scenario has a guide that finds all its controls on the demo data, or a written reason why not. *(`guides.spec.ts`, `guides.test.ts`, `not-shown.ts`)*
- [x] 2. The player presses no control that saves, sends, approves or deletes, and chooses no record; a half-filled form asks before the page changes. *(`guide-provider.test.tsx`, `guides.spec.ts`)*
- [x] 3. A person without a guide's permissions sees no Show Me for it and gets a text answer. *(`tests/integration/assistant.test.ts`)*
- [ ] 4. In the 75 covered test questions the right guide or article comes back in at least 90 % per language; in the 15 not covered at least 14 get "I don't know". *(answer test report)*
- [ ] 5. A typed question is answered in 6 s for half the questions and in 12 s for 95 %; a spoken one in 3 s more. *(measured on the pilot)*
- [x] 6. At 100 % of the monthly budget no paid call is made, also with parallel questions and repeated jobs; Help and Show Me still work. *(`tests/integration/assistant.test.ts`)*
- [x] 7. Identifiers are replaced in every text sent out; another person's question, answer or audio answers 404; audio is erased on time and is not in the nightly dump. *(`redact` unit tests, `tests/integration/assistant.test.ts`, `backup.test.ts`)*
- [ ] 8. The cost view matches the providers' own bills within 10 % for the pilot month. *(comparison)*
- [ ] 9. Standard gate green; code, security and database reviews recorded; verification loop and ECC audit saved.
- [ ] 10. Live: Max asks five questions by text and voice on crm.lift.md and follows three guides. *(Max)*

## Exchange rates (ADR-107)

**Outcome:** everyone sees today's rate in every window and counts currency into lei without leaving the CRM.

**Acceptance criteria:**
- [x] 1. The top bar shows the rate on every page, on a desktop and on a phone. *(`currency-ui.test.tsx`, help pictures, 2026-12-26)*
- [x] 2. The worker reads the National Bank's rates daily and fills missed days. *(`currency-rates.test.ts`; run against the real site 2026-12-26: 7 days added)*
- [x] 3. Only `currency.manage` types the bank's rates; each change is audited. *(`currency-rates.test.ts`, 2026-12-26)*
- [x] 4. The calculator uses the selling rate when we buy and the buying rate when we sell. *(`currency-ui.test.tsx`, 2026-12-26)*
- [ ] 5. Max or the accountant confirms which of the bank's rates contracts follow.
- [x] 6. FinComBank's rate comes by itself every working day, and a typed one is never replaced. *(`currency-rates.test.ts`, `bank-rates.test.ts`; first real reading on Railway 2026-12-26 23:24 UTC: 24 of the last 30 days saved, no errors)*
- [x] 7. The top bar shows two decimals; the page charts a week, 30 days, a quarter and a year. *(`currency-ui.test.tsx`, help pictures, 2026-12-29)*

## Parts price assistant (ADR-106)

**Outcome:** on a purchase request the buyer compares suppliers' quotes by what each costs in our warehouse, finds offers on the web with links, and the CRM remembers what was paid.

**Plan:** [parts-price-assistant.plan.md](../.claude/plans/parts-price-assistant.plan.md), confirmed by Max 2026-12-26. Steps: 1a quotes and delivered cost (built 2026-12-26), 1b safety parts and previous prices (built 2026-12-26), National Bank rates (built 2026-12-26 with ADR-107), 2 web search (built 2026-12-26, the real test is open), 3 request text, pasted answers and the savings report (built 2026-12-26, ADR-109), 4 only if needed, 5 final gate (audit 2026-12-26).

**Acceptance criteria:**
- [ ] 1. The delivered cost of 10 worked examples, checked by the accountant, matches to the ban. *(golden test)*
- [x] 2. A quote with an unknown cost is never marked cheapest. *(property test in `landed-cost.test.ts`, 2026-12-26)*
- [ ] 3. Without `procurement.quote.read` no price reaches the page, the API, the audit history or a quote file's download. *(`procurement-quotes.test.ts`, `procurement-safety.test.ts`; quote files are not built yet)*
- [x] 4. A safety part can't be ordered without a certificate file, with or without a quote. *(`procurement-safety.test.ts`, 2026-12-26; a part whose name isn't recognised and that nobody marked is not caught)*
- [ ] 5. On 30 real part numbers at least 20 have one or more correct exact matches; no wrong part is marked Exact; every shown price is on its page when a person opens it, or marked as changed. *(`pnpm parts:test`, not run yet: it needs the key and Max's go-ahead)*
- [x] 6. Invented links, prices without quoted text and a listing with instructions for the model are caught. *(`part-search.test.ts`, 2026-12-26)*
- [x] 7. The search text never holds the client, address or elevator code. *(`part-search.test.ts`, `names-in-text.test.ts`, integration `part-search.test.ts`, 2026-12-26; a client called by one common word is not recognised)*
- [x] 8. The budget stops searches; quotes keep working. *(integration `part-search.test.ts`, 2026-12-26)*
- [x] 9. Every change of quotes, rates and the choice is audited. *(`procurement-quotes.test.ts`, 2026-12-26)*
- [x] 10. Standard gate green; reviews, verification loop and ECC audit recorded. *([PARTS-PRICE-ASSISTANT.md](audits/PARTS-PRICE-ASSISTANT.md), 2026-12-26)*
- [x] 11. A figure that isn't in the supplier's answer never reaches the draft, no contact or bank detail leaves the CRM, and nothing is saved without a person. *(`supplier-answer.test.ts` unit and integration, `supplier-messages.test.tsx`, 2026-12-26)*
- [x] 12. Savings count only items with a full cost and a reference. *(`savings.test.ts`, integration `procurement-savings.test.ts`, 2026-12-26)*

## Files: folder tree, rights, bin, external links (ADR-111)

**Outcome:** files are found in a folder tree as in Windows, people get read, edit or delete per person, deleted items come back for 30 days, and a file or folder goes outside the company as a link with a password and an end date.

**Plan:** [files-explorer.plan.md](../.claude/plans/files-explorer.plan.md), confirmed by Max 2026-12-27.

**Acceptance criteria:**
- [x] 1. The ten criteria of the plan (section 6), each with its test. *(2026-12-27)*
- [x] 2. Standard gate green; reviews, verification loop and ECC audit recorded. *([FILES-EXPLORER.md](audits/FILES-EXPLORER.md), 2026-12-27)*
- [ ] 3. On crm.lift.md Max makes a link to a real file and downloads it without signing in. *(the only path not run against the real storage)*
- [ ] 4. The first nightly purge on the server removes what is 30 days old. *(not before 2027-01-12; worker log)*

## Edit statements with approval (ADR-114)

**Outcome:** accounting corrects a month's draft statements in one grid; each change takes effect only when the Head of Servicing approves it.

**Plan:** [act-edits.plan.md](../.claude/plans/act-edits.plan.md), confirmed by Max 2026-12-29.

**Acceptance criteria:**
- [x] 1. Before approval no register, servicing or statement row changes. *(`billing-act-edits.test.ts`)*
- [x] 2. Each kind of edit, once approved, gives the act the previewed total, and the next month follows. *(`billing-act-edits.test.ts`)*
- [x] 3. A returned or outdated edit changes nothing and shows its reason. *(`billing-act-edits.test.ts`)*
- [x] 4. Only the two permissions propose or approve; accounting has no way around approval, a deleted draft included. *(`billing-act-edits.test.ts`, `permission-coverage.test.ts`)*
- [x] 5. About 210 statements with 630 elevators open in under 2 s; a price is changed with the keyboard alone. *(production build on demo data: 1.0 to 1.9 s; `act-edits.spec.ts`)*
- [ ] 6. Every stored version still reproduces. *(demo data; still to run on a copy of the live data, `pnpm billing:reproduce`)*
- [ ] 7. Accounting and the Head of Servicing correct and approve a real month. *(sign-off)*

## One act per address (ADR-115)

**Outcome:** a contract with elevators at several addresses gets an act for each address and month; the client still gets one invoice.

**Plan:** [act-per-address.plan.md](../.claude/plans/act-per-address.plan.md), direction chosen by Max 2026-12-29.

**Acceptance criteria:**
- [x] 1. Two addresses give two acts and one invoice, with the same total as the former single act. *(`billing-act-per-address.test.ts`)*
- [x] 2. A contract with one address keeps its inputs hash. *(`billing-act-per-address.test.ts`, golden set)*
- [x] 3. An approved whole act is not split and can be corrected. *(`billing-act-per-address.test.ts`)*
- [x] 4. Changing one act leaves a deleted one and the other's amounts alone. *(`billing-act-per-address.test.ts`)*
- [x] 5. A month with an address that has no act can't close, and the message names it. *(`billing-act-per-address.test.ts`)*
- [ ] 6. Accounting generates and approves a real month with acts per address. *(sign-off)*

## Quarterly statements of works (ADR-113)

**Outcome:** a contract whose client asks for it gets one statement and one invoice per calendar quarter; the others stay monthly.

**Plan:** [quarterly-statements.plan.md](../.claude/plans/quarterly-statements.plan.md), confirmed by Max 2026-12-27.

**Acceptance criteria:**
- [x] 1. Three fees of 1 000,01 make 3 000,03, and 600,01 of VAT on it. *(golden 17, 18)*
- [ ] 2. Existing versions reproduce with 0 mismatches. *(`billing-close.test.ts`, `billing-quarterly.test.ts`; still to run on a copy of the live data, `pnpm billing:reproduce`)*
- [x] 3. January and February make no act for a quarterly contract and name it as billed later; March makes one. *(`billing-quarterly.test.ts`)*
- [x] 4. To the ban: a stop, a fee change, an elevator added, gone or moved, a part of January, a changed VAT rule. *(golden 19, `billing-quarterly.test.ts`)*
- [x] 5. A contract ended in February is billed in March. *(`billing-quarterly.test.ts`)*
- [x] 6. A month with a due contract and no act, or with a quarterly contract's undecided stop, can't close. *(`billing-quarterly.test.ts`)*
- [x] 7. The setting is refused inside a quarter, without permission, in a closed month and over an approved act; drafts are flagged. *(`billing-quarterly.test.ts`, `permission-coverage.test.ts`)*
- [x] 8. A part of a closed month approved after the quarter goes on the quarter's act while it is a draft. *(`billing-quarterly.test.ts`)*
- [x] 9. PDF, invoice line and email name the three months; a client with both kinds gets one invoice. *(`forma2` unit, `billing-quarterly.test.ts`)*
- [x] 10. The forecast expects the money after the quarter. *(`forecast` unit)*
- [x] 11. Standard gate green; reviews, verification loop and ECC audit recorded. *([QUARTERLY-STATEMENTS.md](audits/QUARTERLY-STATEMENTS.md))*
- [ ] 12. The accountant checks the first quarterly PDF. (One tax invoice per quarter: confirmed by Max 2026-12-28.) *(sign-off)*

## Start page for each person (ADR-117)

**Outcome:** everyone in the office opens the CRM on the figures, open items, tasks and meetings of their own work, and arranges the page to suit themselves (Max, 2026-12-29).

**Plan:** [start-page.plan.md](../.claude/plans/start-page.plan.md); mockups approved by Max 2026-12-29 ("Ок").

**Acceptance criteria:**
- [x] 1. Accounting, servicing, projects, installation, sales and management each open on their own set of blocks; field roles still open `/m`. *(`home-layout.test.ts`, `home-audience.test.ts`, screenshots of 8 roles)*
- [x] 2. Nobody gets a figure, count or block whose list they can't open. *(`reporting-overview.test.ts`, `permission-coverage.test.ts`, security review)*
- [x] 3. My Tasks and Today are on everyone's page; a task is added and closed there. *(`start-cards.test.tsx`, `overview.spec.ts`)*
- [x] 4. Customize moves, hides and brings back blocks for this person only and lasts after a reload; As It Was restores the usual page. *(`start-screen.test.tsx`, `preferences.test.ts`, `overview.spec.ts`)*
- [x] 5. Every block of the former Overview is still available. *(`home-layout.test.ts`)*
- [x] 6. No axe violation on the page, in Customize and on a phone. *(`overview.spec.ts`)*
- [x] 7. Standard gate green; reviews, verification loop and ECC audit recorded. *([START-PAGE.md](audits/START-PAGE.md))*
- [ ] 8. Max opens the page on crm.lift.md, customizes it (dragging too) and is satisfied. *(sign-off)*

## Push notifications on computers and phones (ADR-119)

**Outcome:** a person learns of a new task or CRM notice on their computer or phone even when the CRM is closed (Max, 2026-12-30).

**Plan:** [web-push.plan.md](../.claude/plans/web-push.plan.md), confirmed by Max 2026-12-30.

**Acceptance criteria:**
- [x] 1. A notice queues exactly one push per device that is on; a repeated event queues nothing. *(integration `push-notices.test.ts`)*
- [x] 2. Nothing is sent to a deactivated person, one without the template's permission at send time, or for a kind switched off in Push. *(integration)*
- [x] 3. Quiet hours (silent and hold) and the limits 3, 5, 10 and none hold for push, and Telegram's results do not change. *(`quiet.test.ts`, integration, `telegram-bell-notices.test.ts`)*
- [x] 4. A 404 or 410 removes the device; a 5xx retries only that device. *(integration on the fake gateway)*
- [x] 5. Sign-out, an ended session, a password reset and deactivation leave no subscription; idle expiry keeps it. *(integration, `auth.test.ts`, e2e for sign-out)*
- [x] 6. An address outside the allowed services, on another port or on a private host is refused. *(`push-endpoint.test.ts`, security review)*
- [x] 7. Opening a notice marks it read and lands on its page; someone else's id opens only the list; with a session that ran out it opens after sign-in. *(integration, `push.spec.ts`)*
- [x] 8. The card shows the right state for: can turn on, on, blocked, iPhone in Safari, not supported, Telegram Mini App. *(`push.test.tsx`)*
- [x] 9. No axe violation on Profile and on the card; ro, ru and en complete. *(`push.spec.ts`, `i18n:check`)*
- [x] 10. Standard gate green; reviews, verification loop and ECC audit recorded. *([WEB-PUSH.md](audits/WEB-PUSH.md))*
- [ ] 11. Live: Max gets a test push and a real task on their computer and on a phone, with the CRM closed. *(Max)*

## Voice secretary (ADR-123)

**Outcome:** a person presses Call in the CRM, asks in Romanian, Russian or English and hears the answer from the CRM's data (Max, 2026-12-30).

**Plan:** [voice-secretary.plan.md](../.claude/plans/voice-secretary.plan.md), approved by Max 2026-12-30.

**Acceptance criteria:**
- [x] 1. No tool tells anything of a section the caller can't open; none gives payroll, IDNO, IBAN, phones or emails. *(integration `secretary-tools.test.ts`)*
- [x] 2. Rights withdrawn or a session ended during a call stop the next answer. *(integration `secretary.test.ts`)*
- [x] 3. Only ElevenLabs can connect to the voice service, only for a call we started. *(`upstream-auth.test.ts`, `voice-gateway.test.ts`)*
- [x] 4. One call per person, ten minutes, no call past the budget. *(integration)*
- [x] 5. New speech stops the answer in progress. *(`voice-gateway.test.ts`)*
- [x] 6. The Global Admin sets the voice, character and each person's format; nobody else can. *(integration, `secretary.spec.ts`)*
- [x] 7. No axe violation in the call window and settings; ro, ru and en complete. *(`secretary.spec.ts`, `i18n:check`)*
- [x] 8. Standard gate green; reviews, verification loop and ECC audit recorded. *([VOICE-SECRETARY.md](audits/VOICE-SECRETARY.md))*
- [ ] 9. 150 questions on real models and demo data: at least 95 % right, no invented figure; first words within 3 s in 9 of 10; the client found or asked again in 95 %. *(needs Max's yes for the cost)*
- [ ] 10. Live: Max calls from a computer, an iPhone, an Android phone and Telegram in three languages. *(Max)*
- [ ] 11. Before real data and other staff: Max's consent for names and amounts (given 2026-12-30 for his own test calls only), data-processing agreements with both providers, a lawyer's answer on confidentiality clauses. *(Max)*

## Office TrueNAS and disaster recovery (ADR-124, ADR-125)

**Outcome:** the CRM can be brought back outside Railway within two hours, and an office NAS holds a copy a Railway thief can't destroy; the Global Admin sees and runs the NAS from the CRM (Max, 2026-12-30).

**Plan:** [truenas-disaster-recovery.plan.md](../.claude/plans/truenas-disaster-recovery.plan.md), proposed 2026-12-30, awaiting Max. Its 17 acceptance criteria move here once he confirms it.
