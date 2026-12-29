# Edit statements with approval: ECC compliance audit

| | |
|---|---|
| **Audited** | branch `claude/project-thread-yae4xm` (PR #204), 2026-12-29 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | [ADR-114](../DECISIONS.md#adr-114), plan [act-edits.plan.md](../../.claude/plans/act-edits.plan.md), migration `0125` |
| **ECC** | skills `tdd-workflow`, `verification-loop`; agents `architect`, `typescript-reviewer` (twice), `database-reviewer`, `security-reviewer` |
| **Result** | **in review**: merged and live 2026-12-29; `billing:reproduce` on live data and the first real month are open |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 1,158 warnings in the whole repository)
Format, i18n, SQL boundaries: PASS
Tests:     PASS unit and component 3,415, then 5 new for the save queue; integration: 2 of about 1,000 fail in the sandbox only
           (backup.test.ts, pg_dump 16 against Postgres 17); two billing-close tests needed the new
           openEdits count and were run again
Coverage:  new files 97.7 % of lines, 82.6 % of branches
E2E:       PASS act-edits, billing, register, news. help.spec.ts: one test timed out locally on demo
           data with 634 elevators (the Help tab opens, 1 to 2 s after a click made while the page
           loads); the window is not changed here, CI decides
Guides:    the three new ones play; issue-invoices needs the worker, which did not run locally
Security:  PASS no secrets, no console.log in the change
Overall:   READY for review
Target:    NOT PERFORMED on crm.lift.md (not merged)
Later:     merged on Max's card 2026-12-29; Railway app and worker deployed without errors
```

## 2. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, confirmed | PASS | Max chose "Да, прямо в CRM" on 2026-12-29; no new dependency |
| Test first | PARTIAL | the service and the grid's model from tests; the save queue's component test (`use-act-edits.test.tsx`) was written after the code; the two screens are covered by e2e only |
| Code, security and database review | PASS | first round 1 critical and 8 high (two reported twice), second round 2 high; all fixed, with integration, unit or component tests |
| Module boundaries | PASS | `sql:check`, lint |
| Authorize first | PASS | `permission-coverage.test.ts` |
| Engine pure, money in bani | PASS | engine unchanged; 214 stored demo versions reproduce with 0 differences |
| Audit row per change | PASS | save, send, recall, withdraw, check, approve, return; the changes made on approval keep their own rows |
| UI, docs, help, status | PASS | `@/ui` only, three languages, two help articles with pictures, CRM update 2026.12.29.2, owning docs |

## 3. Deleting an act (added 2026-12-29)

Edit kind `act_delete`, no migration. Test first: `billing-act-edits.test.ts` 24 of 24 (5 new), model test, `act-edits.spec.ts` with axe in both themes. Reviews: `typescript-reviewer` and `security-reviewer`, no critical, high or medium finding; the three low ones are fixed (the deletion is tied to what the draft was computed from, a reason is cut to 500 characters, the dialog says other edits are lost right away).

New buildings in `unit_add` and the PDF that shows by itself, the same day: integration 25 of 25, component tests, e2e. Reviews: one medium finding (another spelling of an address made a second building) and one low, both fixed.

## 4. One act per address (ADR-115, added 2026-12-29)

Plan with an `architect` review (10 points, all taken in or written down). Migration `0126`. Test first for the calculation: `billing-act-per-address.test.ts` (11 cases, the migration's backfill among them) and `match.test.ts`; screens by component tests and e2e. Reviews: `typescript-reviewer`, `database-reviewer` and `security-reviewer`, no critical or high finding. Fixed: a manual line generated the whole month again and brought deleted acts back; the backfill could give an act rejected by e-Factura a single address; the notice about a changed contract number missed other months; an invoice still in draft could stand for the sent one in bank matching. Written down in PROGRESS: no rollback of the app past `0126`, deferrals per act, 10 MB per email.

## 5. Open items

1. `pnpm billing:reproduce` on a copy of the live data (the sandbox can't read it).
2. Contract numbers can't be swapped between two contracts in one step.
3. Sending 210 acts takes about 7 s; each save holds the billing key while it recomputes.
