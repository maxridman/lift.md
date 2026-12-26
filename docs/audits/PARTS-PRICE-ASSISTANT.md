# Parts price assistant: ECC compliance audit

| | |
|---|---|
| **Audited commit** | `e17d6ff` on `main` (PR #193), 2026-12-26 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | [ADR-106](../DECISIONS.md#adr-106), [ADR-108](../DECISIONS.md#adr-108), [ADR-109](../DECISIONS.md#adr-109); plan [parts-price-assistant.plan.md](../../.claude/plans/parts-price-assistant.plan.md) steps 1a to 3 (PRs #189, #190, #192, #193) |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1, 3 and 5 are open; they need the accountant, a decision on offer files, and a paid test |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (CI "Production build without preview code" on 03a5691, the same tree as e17d6ff)
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 1,159 warnings in the whole repository)
Format, i18n, SQL boundaries: PASS
Tests:     PASS unit and component 3,230; integration and backup jobs green in CI
Coverage:  procurement engine 100 % of lines (unit); services 97 %, db 85 % (integration); screens 92 % (component)
E2E:       PASS e2e, accessibility, auth e2e and on-screen guides in CI
Security:  PASS no secrets; no console.log in the module or the worker
Overall:   READY
Target:    PARTIAL on crm.lift.md: e17d6ff runs in app and worker, migrations applied
           2026-12-26 19:32 UTC, no app errors in the first ten minutes. The worker's first start
           timed out on the database and the automatic restart worked. Screens not opened by us
Next permitted step: pnpm parts:test, once Max agrees; the accountant's ten examples
```

## 2. Acceptance criteria

Status is in [ROADMAP.md](../ROADMAP.md#parts-price-assistant-adr-106).

| Criterion | Status | Evidence or reason |
|---|---|---|
| 1. Ten worked examples to the ban | NOT VERIFIED | the engine has golden tests of our own; the accountant's examples, the duty for 8431 31 and the customs fee are still missing |
| 2. Unknown cost is never cheapest | PASS | property test in `landed-cost.test.ts` |
| 3. No price without `procurement.quote.read` | PARTIAL | page, API and audit history tested; the part about files does not apply yet, because files of offers are not built |
| 4. Safety part needs a certificate | PASS | `procurement-safety.test.ts`; a part with an unusual name that nobody marks is not caught |
| 5. 30 real part numbers | NOT VERIFIED | `pnpm parts:test` is built; Max put the paid run off on 2026-12-26 |
| 6 to 9. Invented links, privacy, budget, audit rows | PASS | unit and integration tests named in ROADMAP |
| 10. Standard gate | PASS | this file |
| 11, 12. Answers and savings | PASS | `supplier-answer.test.ts`, `procurement-savings.test.ts` |

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Search first, plan first | PASS | plan confirmed by Max 2026-12-26; no new dependency in any step |
| Code, security and database review | PASS | each step was reviewed before its PR; no CRITICAL; HIGH findings fixed and listed in PROGRESS |
| Module boundaries | PASS | `sql:check`; `procurement/db` names no other schema; other modules only through their `index.ts` |
| Authorize first | PASS | the permission coverage test covers the services; prices need `procurement.quote.read` |
| Engine is pure, money in bani | PASS | no clock, fetch or database in `procurement/engine`; no `parseFloat` or `toFixed` in the module |
| External calls | PASS | only in the worker, through the outbox; one budget for search and answers |
| UI | PARTIAL | `@/ui` and tokens only; nine files import icons straight from `lucide-react`, the same drift as in the rest of the repository (ECC-COMPLIANCE, finding 5) |
| Docs, help and status | PASS | owning docs, help in three languages with pictures and guides, CRM update files, PROGRESS |

## 4. Open items and tech debt

1. Neither Find Prices nor Paste an Answer has been run against the real model in a test; the first real use is the first check.
2. A street, and a client called by one common word without its legal form, are not recognised in a pasted answer or a search.
3. The list of safety part kinds waits for the Head of Servicing.
4. Files of suppliers' offers can't be attached.
5. `service/quotes.ts`, `service/requests.ts` and `ui/quotes-card.tsx` are close to the 800-line ceiling; split them at the next change.
6. Step 4 (AliExpress API) is not started: it is only for a gap that the paid test would show.
