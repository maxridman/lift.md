# CRM revision 1: ECC compliance audit

| | |
|---|---|
| **Audited commit** | `2ebdd56` (`main`, PR #106 merged, 2026-12-14 16:48 UTC) |
| **Date** | 2026-12-14 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's ten remarks (`revise_1.docx`), plan [crm-revision-1.plan.md](../../.claude/plans/crm-revision-1.plan.md), [ADR-074](../DECISIONS.md#adr-074); PRs #103 (A), #105 (B), #106 (C); migrations `0074`, `0075`, `0076` |
| **ECC** | plugin `ecc` 2.2.3; skills `plan`, `search-first`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **done**: all ROADMAP criteria verified, every mandatory check green on each PR; one gate PARTIAL (ECC check not written into the plan), documentation only |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build, local and CI "Production build without preview code")
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings pre-existing)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 1,853/1,853 (PR C head); integration whole suite green in CI on #103, #105, #106
           (Postgres 17, with the integration coverage floors); local: billing, bank, receivables, identity, telegram picker
E2E:       PASS preview e2e, accessibility and visual; auth e2e (incl. register, billing) on each PR's final head
Security:  PASS secrets and dependency audit on each PR
Overall:   READY
```

## 2. Acceptance criteria (ROADMAP, CRM revision 1)

| Criterion | Status | Evidence |
|---|---|---|
| Client tabs and Elevators agreement/equipment filters | PASS | `register.test.ts` "splits clients and lifts by agreement and equipment type" |
| Every register column sorts; search and filters in SQL | PASS | `register/ui/table-defs.test.tsx` |
| Whole row is the link with the blue hover | PASS | `data-table.test.tsx` |
| Sticker preview, locality zoom, Google Maps share | PASS | `map-link.test.ts`, elevator page tests |
| Stopped-day deduction shown, ticked clients regenerated | PASS | `billing-statements.test.ts`, `billing-screens.test.tsx` |
| PR B: parts to purchase requests, unpriced warns, exclude switch, one Resolved | PASS | `procurement-bridges.test.ts`, `servicing-records.test.ts`, `telegram-picker.test.ts`, `queue-screens.test.tsx`, `queries-screen.test.tsx` |
| PR B follow-up (Max 15:42 UTC): newest first, per day, day filter, problems chart | PASS | `telegram-picker.test.ts` "lists the newest reports first and counts problems per period", `queries-screen.test.tsx`, `activity.test.ts` |
| PR C: receivables by period and type, payment against a receivable, RBAC | PASS | `billing-receivables.test.ts` (4 tests), `open-items.test.tsx` |
| Standard gate green on each PR; reviews recorded | PASS | CI on #103, #105, #106; PR bodies and PROGRESS entries |

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PARTIAL | ECC 2.2.3 agents and skills were available and used from the start, but the plan does not record the check as quality-gates.md asks; note it in the next plan |
| PRD and architecture reviewed, search-first, plan-first | PASS | plan approved by Max 2026-12-14 14:35 UTC ("Approve all five"); no new dependency |
| Measurable acceptance criteria | PASS | ROADMAP section above |
| verification-loop | PASS | section 1 |
| Code and security review | PASS | TypeScript, security and database reviewers on each PR; PR C: 1 high (client helper called on the server) fixed, no critical or high open |
| Architectural compliance | PASS | `@/modules/<m>` imports, `sql:check`, authorize-first (permission coverage test lists every new export), audit rows in the same transaction, money in bani, UI from `@/ui` only |
| Docs and status | PASS | DATABASE, API, SECURITY, FRONTEND-ARCHITECTURE, UI-COMPONENTS, DECISIONS (ADR-074), ROADMAP, PROGRESS |
| Unresolved issues recorded | PASS | section 4 and PROGRESS |

## 4. Fixes found on the way and open items

1. Fixed in #105: since PR #101 toasts sat bottom-right above drawers and covered the next drawer's Save button (register e2e). Toasts are now bottom-left on desktop, at the top on phones.
2. Fixed in #106: the identity catalog tests compared Postgres order with JavaScript order; they now sort with `COLLATE "C"`.
3. Tech debt: `v_public_receivable` (reporting) covers statements only; `/billing/clients/[id]` doesn't list receivables added by hand; the Add receivable client picker stops at the register cap (5,000).
4. Accepted: an explicit allocation list ignores Against; bank matching also pays receivables added by hand, oldest first; queries show at most 200 pending suggestions (the page says so).
5. Max's own check of the screens on crm.lift.md is welcome but is not a listed criterion.
