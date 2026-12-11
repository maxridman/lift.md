# Testing

*Owner of: test levels, what each level must cover, coverage targets, CI gates and acceptance testing. Per-milestone acceptance criteria are in [ROADMAP.md](ROADMAP.md); this file says how they are verified. Status: no tests yet (no code yet).*

## 1. Principles

1. **Tests first for domain logic.** Billing engine, permission resolution, bank matching and parsers are written test-first (ECC `tdd-workflow` skill or `ecc:tdd-guide` agent): failing test, smallest fix, refactor.
2. **Real Postgres for anything with SQL.** Constraints, triggers and transactions are part of the design (exclusion constraints, immutability triggers, gapless numbering), so integration tests run against Postgres 17, never a mock or SQLite.
3. **Fakes at the ports, not mocks inside modules.** Every port in [ARCHITECTURE.md](ARCHITECTURE.md) section 3.7 has a fake in `src/integrations/*/fake.ts` used by integration and e2e tests. No test calls a real external service.
4. **Never weaken a test to get green.** No skipping, deleting or loosening assertions to pass CI. A changed golden file needs a reason in the PR and the billing owner's approval.
5. **Deterministic time.** Code gets "now" and "today" from an injected `Clock` (`platform/clock.ts`, wired in the composition root), never from `new Date()` directly; tests use a fixed clock. Business timezone is `Europe/Chisinau`.

## 2. Test levels

| Level | Tool | Location | Scope | Runs |
|---|---|---|---|---|
| Unit | Vitest | `src/**/*.test.ts` next to the code | engine, money/date helpers, permission resolution, Zod schemas, mappers (e-Factura XML, bank file parsers) | every push |
| Golden + property | Vitest + fast-check | `tests/golden/billing/`, `*.property.test.ts` | billing engine (section 3); bank file parsers with real anonymized FinComBank samples | every push |
| Contract | Vitest | `src/integrations/*/*.contract.test.ts` | e-Factura XML validated against the official SFS XSD; Berlin Group adapter against Salt Edge sandbox recordings | every push |
| Integration | Vitest + Postgres 17 container | `tests/integration/` | services with a real DB: constraints (overlap, immutability), transactions, outbox, idempotency, permission checks, audit rows | every push |
| Component | Vitest + Testing Library | `src/ui/**/*.test.tsx` | shared UI kit behaviour and accessibility (labels, keyboard, focus) | every push |
| E2E | Playwright | `tests/e2e/` | critical journeys (section 5), `ro` locale, one in `ru`, mobile viewport for servicing and QR screens | `main` |
| Acceptance | accountant, Head of Servicing | staging | parallel run (section 6) | per milestone |

## 3. Billing engine tests

- **Golden files:** `tests/golden/billing/*.json`, each `{input, expected}`. Required cases: full month; mid-month start; mid-month termination; idle spanning a month boundary; open-ended idle; two idle periods; fully idle month; each idle policy; residential vs commercial; VAT rate change mid-year; parts with fractional quantity; zero fee; February in a leap year (2028). The accountant reviews and signs off the golden set; any change to an expected file needs review from the billing owner.
- **Property tests (fast-check):** `0 <= net <= fee`; `idle + billable = covered`; more idle days never increases `net`; `vat = 0` when treatment is exempt; `total = net + vat` per line and per statement; determinism (same input gives identical output and hash); permutation invariance (shuffled input arrays give the same output); `pro_rata` with zero idle equals `base`.
- **Reproducibility:** for every persisted version in staging, re-running the engine version recorded on it against its snapshot reproduces the stored lines exactly.

## 4. Coverage targets

| Area | Target (lines) | Gate |
|---|---|---|
| `src/modules/billing/engine/` | 90% | CI fails below |
| `src/modules/bank/` matching rules | 90% | CI fails below |
| `src/platform/` (money, dates, actor, idempotency, outbox) | 80% *(proposed in this doc set)* | CI fails below |
| Module services (`src/modules/*/service/`) | 80% *(proposed in this doc set)* | reported, not gated until M2 |
| Everything else | no percentage gate | reviewed in PRs |
| Permissions | 100% of exported mutating functions reject an actor without permission | "permission coverage" test fails |

Coverage is a floor, not the goal: every bug fix starts with a failing regression test.

## 5. Critical E2E journeys

M1 (from the M1 plan): admin onboarding with 2FA; granting and revoking a permission; entering the register chain client to fee; an import cycle with dry run; QR scan and rotation on a mobile viewport in `ru`; deactivating a user. Full set after M2:

1. Admin creates a user, sets role, grants and revokes a permission; the user logs in and 2FA is enforced for a privileged role.
2. Register: create client, building (residential and commercial), elevator, contract, monthly fee; import an XLSX with a dry run.
3. QR: open `/e/{token}` logged out (login page, no elevator data), log in, land on the elevator page; from M2 add a visit with a photo and report "stopped".
4. Servicing confirms an idle period and approves a spare part.
5. Accounting generates a month, reviews warnings, approves, uploads to the fake e-Factura, records a payment; statement shows `paid`.
6. Correction: reopen a closed month, create a correction, approve; previous version is `superseded`.
7. Locked period: editing an idle period dated in a closed month is refused with `period_locked`.
8. Same as journey 5 in the `ru` locale.

## 6. Acceptance testing

- **Per milestone:** each acceptance criterion in [ROADMAP.md](ROADMAP.md) maps to at least one automated test (integration or e2e) or a named manual check on staging. The milestone's plan in `.claude/plans/` lists that mapping.
- **Billing parallel run (M2):** for the first two billing months, accounting produces statements both ways; the platform's 214 statements must match the manual ones line by line, or every difference must be explained as a manual error. Go-live for billing only after a clean second month.
- **Data import (M1):** a full dry run of the real register import with zero blocking errors and the row counts confirmed by Max (clients, buildings, elevators, contracts).
- **Sign-off:** the department lead who owns the milestone (accounting for M2, Head of Servicing for QR and idle periods) signs off on staging; the result is recorded in [PROGRESS.md](PROGRESS.md).

## 7. CI gates

Every PR: `pnpm lint` (including module boundaries), `pnpm typecheck`, `pnpm test` (unit, golden, property, component), integration tests against Postgres 17 with all migrations applied to an empty database, `drizzle-kit check`, gitleaks, `pnpm audit --prod`. On `main`: the e2e suite and the image build. This file owns the gates; [ARCHITECTURE.md](ARCHITECTURE.md) section 9.4 owns the deploy steps.

## 8. Test data

- Factories in `tests/factories/` build valid entities with overridable fields; seeded actors exist for every role.
- No production data in tests or fixtures. Bank and register samples are anonymized before they enter the repository.
- `pnpm db:seed` loads a fake but realistic dataset (about 3x current volume) used by local development, e2e and the query-plan checks.
