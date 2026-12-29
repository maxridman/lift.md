# Quarterly statements of works: ECC compliance audit

| | |
|---|---|
| **Audited commit** | `ed4a8d1` on `claude/project-thread-orxg08` (PR #203), 2026-12-27 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | [ADR-113](../DECISIONS.md#adr-113), plan [quarterly-statements.plan.md](../../.claude/plans/quarterly-statements.plan.md), migrations `0123` and `0124` |
| **ECC** | skills `tdd-workflow`, `verification-loop`; agents `architect`, `planner`, `typescript-reviewer` (twice), `database-reviewer`, `security-reviewer` |
| **Result** | **in review**: the merge, a run of `billing:reproduce` on live data and the accountant's check are open |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (production build without preview code)
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 1,158 warnings in the whole repository)
Format, i18n, SQL boundaries: PASS
Tests:     PASS unit and component 3,361; integration 983 passed, 10 skipped, 3 failed in the
           sandbox only (pg_dump 16 and a database without passwords); the same job is green in CI
Coverage:  billing engine 99.5 % of lines
E2E:       PASS register (sets a contract to quarterly), billing and help, 7 of 7, local
Security:  PASS no secrets, no console.log in the change
Overall:   READY for review
Target:    NOT PERFORMED on crm.lift.md (not merged)
Next permitted step: Max's go-ahead for the merge
```

After the full integration run one more fix was made (late parts before the quarter ends); the billing and servicing integration tests were run again and pass, CI runs all of them.

## 2. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, confirmed | PASS | Max chose "Акт и счёт раз в квартал" on 2026-12-27; no new dependency |
| Test first | PASS | golden 17 to 19 and `billing-quarterly.test.ts` (19 tests); both late-part faults were reproduced by a failing test |
| Code, security and database review | PASS | no critical; two high findings, both about the act a late part goes on, fixed with tests; the medium ones fixed or in PROGRESS, known issues |
| Module boundaries | PASS | `sql:check`, lint; servicing and register ask billing through ports |
| Authorize first | PASS | `permission-coverage.test.ts`; two port functions without an actor, exempted by name like `isLockedFrom` |
| Engine pure, money in bani | PASS | engine takes new optional fields only; old inputs keep their hash |
| Audit row per change | PASS | `register.contract.statement_cycle`, tested |
| UI, docs, help, status | PASS | `@/ui` only, three languages, help with new pictures, CRM update 2026.12.28.1, owning docs |
| Accountant's check | NOT VERIFIED | first quarterly PDF (one tax invoice per quarter confirmed by Max 2026-12-28) |

## 3. Open items

1. `pnpm billing:reproduce` on a copy of the live data (the sandbox can't read it).
2. No e2e makes a quarterly act; the integration tests go from generation to the invoice, the PDF text and the email.
3. A late part of an elevator that no longer has a contract is billed by nobody (older; PROGRESS, known issues).
