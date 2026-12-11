---
paths:
  - "src/modules/billing/**"
  - "src/modules/servicing/**"
  - "src/modules/bank/**"
  - "src/platform/money.ts"
  - "tests/golden/**"
---
# Billing and money

- Money is `bigint` bani in the engine and integer bani in storage (`_bani` columns). No floats, no `parseFloat`, no `Number` arithmetic on money. Use `platform/money` (`roundDiv`, formatting).
- `modules/billing/engine/` is pure: imports only `platform/money`, `platform/dates` and its own types. No DB, no I/O, no `Date.now()`, no randomness.
- Engine behaviour changes need a new `engineVersion`; old versions must still reproduce stored statements.
- Change the engine test-first: add or edit a golden case in `tests/golden/billing/` or a property in the property test. A changed expected file needs a reason in the PR.
- Approved statement versions are immutable. Fixes are corrections (new version), never updates.
- Only confirmed, fee-affecting idle periods and approved billable spare parts feed billing. Records dated in a locked period are refused (`PeriodLockPolicy`).
- Rules and worked example: docs/ARCHITECTURE.md section 5. Idle-fee default is pro-rata by calendar day (ADR-006). Open: net vs gross fees (OQ-03).
