# CRM revision 2: ECC compliance audit

| | |
|---|---|
| **Audited commit** | `main` after PR #136 (CRM revision 2 T3b), 2026-12-15 |
| **Date** | 2026-12-15 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | The project manager's remarks and Max's `revise_2.docx`, `revise_3.docx`, `revise_telegram1.docx`; plan [crm-revision-2.plan.md](../../.claude/plans/crm-revision-2.plan.md) (approved by Max 2026-12-15 14:23 UTC, "ok proceed"); web PRs #123 (D), #124 (A), #125 (B), #126 (C), #127 (E), #128 (F), #129 (G), #130 and #131 (H); Telegram PRs #132, #133 (T1), #134 (T2), #135, #136 (T3); ADR-079 to ADR-090; migrations `0078` to `0089` |
| **ECC** | plugin `ecc` 2.2.3; skills `plan`, `search-first`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **done**: all 21 ROADMAP criteria verified, every mandatory check green on each PR before merge; one gate PARTIAL (ECC check not written into the plan), documentation only |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (CI "Production build without preview code" on every PR)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings pre-existing)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 2,062 (T3b head); integration whole suite green in CI (Postgres 17) on each PR;
           local Postgres 16: telegram-picker 76, tasks, mention tasks, project tasks, task reminders, billing statements
E2E:       PASS preview e2e, accessibility and visual; auth e2e where the path filter runs it (ADR-073)
Security:  PASS secrets and dependency audit on each PR
Overall:   READY
```

## 2. Acceptance criteria

All 21 criteria are ticked in [ROADMAP.md, CRM revision 2](../ROADMAP.md#crm-revision-2-leads-offers-project-stages-permits-rosters-fixes), each with its test. Criterion 11 (Broken leaves the days out, Out of Service is billed) had no billing-level test when PR D merged; this audit's PR adds `billing-statements.test.ts` "bills an Out of Service stop and leaves Broken days out".

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PARTIAL | ECC 2.2.3 agents and skills were available and used throughout, but the plan does not record the check as quality-gates.md asks (same finding as CRM revision 1) |
| PRD and architecture reviewed, search-first, plan-first | PASS | one plan for web and Telegram, approved by Max 14:23 UTC; Max's answers on Buyer, M2M relay (skipped), 08:00 to 20:00 reminders, sms.md; no new dependency |
| Measurable acceptance criteria | PASS | ROADMAP criteria 1 to 21 |
| verification-loop | PASS | section 1 |
| Code and security review | PASS | reviews recorded in each PR body and PROGRESS entry; no critical or high left open. Highs fixed on the way: T3b blocker CHECK passed on NULL (`IS TRUE` now) |
| Architectural compliance | PASS | `@/modules/<m>` imports, `sql:check`, authorize-first (permission coverage test lists every new export), audit rows in the same transaction, outbox for every Telegram, SMS and email send, money in bani, UI from `@/ui` |
| Docs and status | PASS | DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, DECISIONS (ADR-079 to ADR-090), ROADMAP, PROGRESS |
| Unresolved issues recorded | PASS | section 4 and PROGRESS known issues |

## 4. Open items and tech debt

1. Telegram T3b: an answer to Ask must be a Telegram reply to the question; the sender is not told when a card is archived.
2. Telegram T3a: a task reassigned later reaches only the bell; no digest when many tasks reach one person at once.
3. Roster (PR C): no overlap check between an installer's stretches; the phone field view has no roster.
4. PR D: the phone field view's Back in service lists only open-ended stops.
5. The M2M SIM relay was skipped by Max; not built.
6. Max's own check of the screens on crm.lift.md and of the bot in the real groups is welcome but is not a listed criterion.
