# Testing

*Owner of: test levels, what each level must cover, coverage targets, CI gates and acceptance testing. Per-milestone acceptance criteria are in [ROADMAP.md](ROADMAP.md); this file says how they are verified. Status (M0): unit, component, lint-rule and script tests in Vitest; M0 e2e journeys and axe checks in Playwright; visual baselines pending (they need the pinned CI container).*

## 1. Principles

1. **Tests first for domain logic.** Billing engine, permission resolution, bank matching and parsers are written test-first (ECC `tdd-workflow` skill or `ecc:tdd-guide` agent): failing test, smallest fix, refactor.
2. **Real Postgres for anything with SQL.** Constraints, triggers and transactions are part of the design (exclusion constraints, immutability triggers, gapless numbering), so integration tests run against Postgres 17, never a mock or SQLite.
3. **Fakes at the ports, not mocks inside modules.** Every port in [ARCHITECTURE.md](ARCHITECTURE.md) section 3.7 has a fake in `src/integrations/*/fake.ts` used by integration and e2e tests. No test calls a real external service.
4. **Never weaken a test to get green.** No skipping, deleting or loosening assertions to pass CI. A changed golden file needs a reason in the PR and the billing owner's approval.
5. **Deterministic time.** Code gets "now" and "today" from an injected `Clock` (`platform/clock.ts`, wired in the composition root), never from `new Date()` directly; tests use a fixed clock. Business timezone is `Europe/Chisinau`.

## 2. Test levels

| Level | Tool | Location | Scope | Runs |
|---|---|---|---|---|
| Unit | Vitest | `src/**/*.test.ts` next to the code | engine, money/date helpers, permission resolution, Zod schemas, mappers (e-Factura XML, bank file parsers); `scripts/db-drift.test.ts` fails when a Drizzle schema file and the SQL migrations disagree | every push |
| Golden + property | Vitest + fast-check | `tests/golden/billing/`, `*.property.test.ts` | billing engine (section 3); bank file parsers with real anonymized FinComBank samples | every push |
| Contract | Vitest | `src/integrations/*/*.contract.test.ts` | e-Factura XML validated against the official SFS XSD; Berlin Group adapter against Salt Edge sandbox recordings | every push |
| Integration | Vitest + Postgres 17 container | `tests/integration/` | services with a real DB: constraints (overlap, immutability), transactions, outbox and its relay (two relays at once, run as a `lift_app` login), pg-boss grants, auth email delivery, idempotency, permission checks, audit rows, database roles. `global-setup.ts` migrates one template database per run; each file copies it with `createMigratedDatabase()` (migration tests use an empty `createTempDatabase()`). `TEST_DATABASE_URL` must be a superuser (the Compose and CI default), because the roles test creates login roles inside the migration's group roles. `mailpit.test.ts` sends one auth email through the real SMTP adapter when `MAILPIT_URL` and `SMTP_URL` are set (CI runs a Mailpit service; locally `docker compose -f docker/compose.yml up mailpit`). `s3-storage.test.ts` runs against RustFS when `S3_TEST_ENDPOINT` is set (CI runs it as a service); other import tests use `createFakeStorage`. Import files are built in tests by `tests/factories/register-import.ts` | every push |
| Component | Vitest + Testing Library (jsdom) | `src/ui/**/*.test.tsx` | shared UI behaviour: render, interaction, accessible name, keyboard path, focus return | every push |
| Accessibility | Playwright + `@axe-core/playwright` | `tests/e2e/a11y.spec.ts`, `tests/e2e/*.mobile.spec.ts` | every `/ui-preview` section and screen and every critical journey, light and dark, against WCAG 2.2 AA; no serious or critical violation | every push (preview build) |
| Visual regression | Playwright screenshots | `tests/visual/` | M0 screens: 9 screens × light and dark × desktop (1440 px) and phone (390 px) = 36 baselines; later, one baseline per new shared pattern. Run in a pinned Playwright container so fonts render the same; a changed baseline needs a reason in the PR | every push (preview build) |
| E2E | Playwright | `tests/e2e/` | critical journeys (section 5), `ro` locale, one in `ru`, a smoke pass in `en`, mobile viewport for servicing and QR screens | `main` (M0 preview journeys: every push) |
| Acceptance | accountant, Head of Servicing | staging | parallel run (section 6) | per milestone |

## 3. Billing engine tests

- **Golden files:** `tests/golden/billing/*.json`, each `{input, expected}`. Required cases: full month; mid-month start; mid-month termination; idle spanning a month boundary; open-ended idle; two idle periods; fully idle month; each idle policy; residential vs commercial; VAT rate change mid-year; parts with fractional quantity; zero fee; February in a leap year (2028). The accountant reviews and signs off the golden set; any change to an expected file needs review from the billing owner. **As built (M2 phase 5):** 16 files `01-full-month` to `16-no-vat-rule` (the list above, plus the ARCHITECTURE 5.5 example, idle outside coverage and a missing VAT rule), each with a `description` that shows the arithmetic; amounts in bani as strings; run by `src/modules/billing/engine/golden.test.ts`. Expected values are worked out by hand, never regenerated from the engine. Properties and the invoice grouping are in `engine.test.ts`; lint keeps the engine free of imports other than its own files and `node:crypto`, and of `Date`, `Math.random`, `fetch` and `process` (`tests/lint/boundaries.test.ts`).
- **Property tests (fast-check):** `0 <= net <= fee`; `idle + billable = covered`; more idle days never increases `net`; `vat = 0` when treatment is exempt; `total = net + vat` per line and per statement; determinism (same input gives identical output and hash); permutation invariance (shuffled input arrays give the same output); `pro_rata` with zero idle equals `base`.
- **Reproducibility:** for every persisted version in staging, re-running the engine version recorded on it against its snapshot reproduces the stored lines exactly. **Built (M2 phase 12):** `pnpm billing:reproduce [--month YYYY-MM]` (`scripts/billing-reproduce.ts`, service `reproduceStatements`, `reviveStatementInput` in the engine) compares inputs hash, totals and every line and exits 1 on a difference; `engine/reproduce.test.ts` round-trips every golden input through the stored form, and `billing-close.test.ts` reproduces every version the billing tests leave (approved, superseded, corrected, manual lines) and catches an edited line. On the e2e database 340 of 340 versions reproduce, in about 1.6 s.

## 4. Coverage targets

| Area | Target (lines) | Gate |
|---|---|---|
| `src/modules/billing/engine/` | 90% | CI fails below |
| `src/modules/bank/engine/` (matching rules, dedup) and `src/integrations/bankfeed/` (statement parsers) | 90% | CI fails below (since M3 phase 2) |
| `src/platform/` (money, dates, actor, idempotency, outbox) | 80% *(proposed in this doc set)* | CI fails below |
| M0 logic: formatters, `PrefsStore`, permission stub, DataTable URL state | 90% | CI fails below |
| Module services (`src/modules/*/service/`) | 80% *(proposed in this doc set)* | reported, not gated until M2 |
| Everything else | no percentage gate | reviewed in PRs |
| Permissions | 100% of exported mutating functions reject an actor without permission | "permission coverage" test fails |

Coverage is a floor, not the goal: every bug fix starts with a failing regression test.

Code that only Postgres-backed tests reach (`src/platform/outbox`, `src/platform/idempotency`, `src/modules/audit`, `src/modules/notifications` (service and db; its actions and bell run in e2e) and `identity/service/preferences.ts` at 90% lines; `src/modules/register/service` at 85%) is gated in the integration job, which runs with `COVERAGE_SCOPE=integration`; the unit job gates everything else. Both floors live in `vitest.config.ts`.

## 5. Critical E2E journeys

M0 (preview build): switching language keeps the page and formats; switching theme and collapsing the sidebar survive a reload; the role switcher changes navigation and page actions; DataTable sort, filter and page round-trip through the URL; a quick edit in a drawer warns about unsaved changes; the production build returns 404 for `/ro/ui-preview`.

M1 (from the M1 plan): admin onboarding (2FA later, ADR-036); granting and revoking a permission; entering the register chain client to fee; an import cycle with dry run; QR scan and rotation on a mobile viewport in `ru`; deactivating a user. Built in M1 phase 12: `auth.spec.ts` and `admin-users.spec.ts` (onboarding, grant, a revoke beating the role default, deactivation ending another browser's session), `register.spec.ts` (chain to fee, contract history card), `import.spec.ts`, `qr.mobile.spec.ts` (ru). M3 phase 4 adds `bank.spec.ts` (ru: own account, the anonymized week uploaded, checked, imported, then refused as `duplicate_file`; needs the worker) and `tests/integration/bank-import.test.ts`; M3 phase 7 extends `bank.spec.ts` (after the import: the review queue, a category given and reversed with a reason, axe on both pages); M3 phase 6 adds `tests/integration/bank-matching.test.ts` (rule 1, suggestions, double confirm, reverse and re-match, rules, permissions). M4 adds `tests/integration/projects.test.ts` and `project-tasks.test.ts` (phases 1-2) and `tests/e2e/kanban.spec.ts` (phase 3, preview build: a keyboard drag, Escape, the Move menu and a rolled-back move; dnd-kit's keyboard sensor listens from the tick after pick-up, so the test waits 100 ms there), and in phase 4 `tests/e2e/projects.spec.ts` (auth: create a project on a seeded site, add and assign a task, My Tasks, the Move menu, comment, done, history, ro board, axe) with component tests `src/modules/projects/ui/projects-screens.test.tsx`. Phase 5 adds `tests/integration/procurement.test.ts` (suppliers, requests by hand and per project stage, partial receipts, database guards, who may cancel, notices) and the property test in `procurement/engine/receipt.test.ts`. The auth e2e helper `linkFor` reads an invite from Mailpit (`MAILPIT_URL`) when the worker already sent it. Permission coverage: `src/modules/permission-coverage.test.ts` (unit) calls every exported function of every module with an actor without permissions and a database that throws if touched; each must throw `Forbidden`, or be listed with its reason as not a service. A new export fails the test until it is classified. The history card has its own component test (`src/modules/audit/ui/entity-history.test.tsx`); the audit integration floor covers `audit/{service,db}`. Full set after M2: M4 phase 7 adds `tests/e2e/procurement.spec.ts` (ru, in `test:e2e:auth`; needs the worker): an approved part becomes a purchase request, is ordered from a supplier and received, and the elevator page shows it received.

1. Admin creates a user, sets role, grants and revokes a permission; the user logs in (the 2FA check is added when 2FA returns, ADR-036).
2. Register: create client, building (residential and commercial), elevator, contract, monthly fee; import an XLSX with a dry run.
3. QR: open `/e/{token}` logged out (login page, no elevator data), log in, land on the elevator page; from M2 add a visit with a photo and report "stopped". Built M1 phase 11 as `tests/e2e/qr.mobile.spec.ts` (`pnpm test:e2e:auth:mobile`, ro; replaced sticker included) and `tests/e2e/qr.spec.ts` (label PDF through Gotenberg); services in `tests/integration/qr.test.ts`.
4. Servicing confirms an idle period and approves a spare part.
5. Accounting generates a month, reviews warnings, approves, uploads to the fake e-Factura, records a payment; statement shows `paid`.
6. Correction: reopen a closed month, create a correction, approve; previous version is `superseded`.
7. Locked period: editing an idle period dated in a closed month is refused with `period_locked`.
8. Same as journey 5 in the `ru` locale.

Built so far for journeys 5 and 8 (M2 phases 7 to 11): `tests/e2e/billing.spec.ts` generates, approves, issues and sends a month, records a payment (statement partly paid or overdue on the client account) and opens receivables in `ru`; payment rules and the database guards are in `tests/integration/billing-payments.test.ts`. M2 gate mapping: journey 3 `qr.mobile.spec.ts` and `servicing.mobile.spec.ts`; journey 4 `servicing.spec.ts`; journeys 5 and 8 `billing.spec.ts`; journey 6 the correction in `billing.spec.ts` and reopen in `billing-close.test.ts`; journey 7 `billing-close.test.ts` and `servicing-records.test.ts` (`period_locked`). Closing a month is not in the e2e flow because the e2e database is reused between runs and a closed month would block the next run.

## 6. Acceptance testing

- **Per milestone:** each acceptance criterion in [ROADMAP.md](ROADMAP.md) maps to at least one automated test (integration or e2e) or a named manual check on staging. The milestone's plan in `.claude/plans/` lists that mapping.
- **Billing parallel run (M2):** for the first two billing months, accounting produces statements both ways; the platform's 214 statements must match the manual ones line by line, or every difference must be explained as a manual error. Go-live for billing only after a clean second month.
- **Data import (M1):** a full dry run of the real register import with zero blocking errors and the row counts confirmed by Max (clients, buildings, elevators, contracts).
- **Sign-off:** the department lead who owns the milestone (accounting for M2, Head of Servicing for QR and idle periods) signs off on staging; the result is recorded in [PROGRESS.md](PROGRESS.md).

## 7. CI gates

Every PR and push:

1. `pnpm lint` (module and layer boundaries, token lint: no raw colours or pixel values outside token files, no `dangerouslySetInnerHTML`), `pnpm format:check`, `pnpm typecheck`.
2. `pnpm i18n:check`: `ro`, `ru` and `en` have the same keys and placeholders, Russian has all plural forms, no unused keys.
3. `pnpm test`: unit, golden, property and component tests with the coverage gates in section 4.
4. Integration tests against Postgres 17, with the integration coverage floors (`COVERAGE_SCOPE=integration`): all migrations applied twice to an empty database, `drizzle-kit check`, no drift.
5. Production build, then `assert-no-preview`: the route manifest has no `ui-preview` route and no built file contains the mock-data marker ([ADR-030](DECISIONS.md#adr-030)).
6. Auth e2e (M1 phase 5, job "Auth e2e"): Postgres 17 service, throwaway secrets, `pnpm db:migrate`, production build, then `pnpm test:e2e:auth` (`tests/e2e/auth.spec.ts`, `tests/e2e/admin-users.spec.ts`, `tests/e2e/preferences.spec.ts` and `tests/e2e/register.spec.ts`, one worker: login redirect, first admin sets a password from the link and signs in and out in ro, ru and en, a wrong password and a hostile `next`, the nonce CSP header; an admin creates an accountant with a field error for a taken email, grants one permission with a reason, the accountant sets a password and signs in without user admin (404); the last admin can't demote themselves; theme, sidebar, density, a hidden column, a saved view and the language set in one browser context appear in a second one, and sign-in there opens the saved language; since M1 phase 9 the register chain from client to building, elevator, contract, coverage and a "1 234,56" fee entered in the UI, the global search finding the client and its elevator, and axe in light and dark on the four register screens). The list API itself is covered by `tests/integration/register-api.test.ts` (401, 403, cursor round-trip over JSON, the 200 clamp, fee visibility).
7. Preview build (`ENABLE_UI_PREVIEW=1`), then the M0 e2e journeys, axe and visual baselines. The production-build check (`tests/e2e/no-preview-in-production.spec.ts`) runs against the production server with `E2E_PRODUCTION=1`.

Locally, if the installed Chromium build differs from the one Playwright expects, set `PW_CHROMIUM_PATH` to the browser binary; CI uses the Playwright container and never sets it.
8. gitleaks (reviewed false positives go in `.gitleaksignore` by fingerprint, with a comment), `pnpm audit --prod`, a licence check (MIT notice for TailAdmin, OFL for Inter, ISC for Lucide present; no new copyleft or commercial-licence dependency without an ADR).

On `main` additionally: the full e2e suite, the image build and Trivy scan. This file owns the gates; [DEPLOYMENT.md](DEPLOYMENT.md#8-build-deploy-and-rollback) owns the build, deploy and rollback steps.

## 8. Test data

- Factories in `tests/factories/` build valid entities with overridable fields; seeded actors exist for every role.
- No production data in tests or fixtures. Bank and register samples are anonymized before they enter the repository. Bank statements (M3, ADR-057): `pnpm bank:anonymize <real.xml> <fixture.xml>` (`scripts/bank/anonymize.ts`) runs locally on a real FinComBank XML export and writes a fixture with every IBAN, IDNO, name, bank line id, document number and amount replaced consistently, purposes reduced to common payment words, dates and e-Factura series with fake numbers; a leak check refuses output still holding a real identifier, and a person reviews the file before commit. `tests/fixtures/bank/fincombank-week.xml` (88 lines, 7 to 11 December 2026) came from it; parser edge cases are built inline in `fincombank-xml.test.ts`. Demo statements are synthetic: `pnpm bank:demo-statement <out.xml>` (`scripts/bank/demo-statement.ts`, tested against the real parser) writes a FinComBank XML whose payers are the fake demo register's clients (contract number or IDNO, partial payments, unknown payers, expenses; `--quote` adds exact payments of approved statements).
- `pnpm db:seed [--scale 1..5] [--as email]` (`scripts/seed.ts`) loads a fake register from `scripts/seed/demo-register.ts`: deterministic, every ref `DEMO-`, 210 clients, 243 buildings and 628 elevators at scale 1 (about today's volume; `--scale 3` for the query-plan checks). It runs through the real import as the first Global Admin (dry run, commit on their behalf, audit rows, QR stickers), so a second run reports "already loaded". It refuses `NODE_ENV=production`. `tests/integration/register-import.test.ts` proves the demo register imports with no errors and re-imports unchanged. Since M2 phase 12 it then gives last month (by the Chisinau date) confirmed stops on about one elevator in nine, approved spare parts on about one in thirteen, and generates the draft statements (`scripts/seed/demo-month.ts`), once: a month with statements is left alone.
