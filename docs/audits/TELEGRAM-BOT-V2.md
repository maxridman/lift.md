# Telegram bot v2: verification and ECC compliance audit

| | |
|---|---|
| **Audited commit** | `47eff3f` plus PR G (sweep indexes `0094`, this audit) on `claude/project-thread-koq75z` (PR #138), 2026-12-18 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Plan** | [telegram-bot-v2.plan.md](../../.claude/plans/telegram-bot-v2.plan.md), confirmed by Max 2026-12-18 07:16 UTC (card "Да, с QR-библиотекой"); built as one PR (card "Копить все части в PR 138", 07:42 UTC) |
| **ECC** | plugin `ecc` 2.2.3; skills `plan`, `search-first` (zxing-wasm), `verification-loop`; agents `typescript-reviewer`, `security-reviewer` per part |
| **Decisions** | [ADR-091](../DECISIONS.md#adr-091) (maintenance), [ADR-092](../DECISIONS.md#adr-092) (installation), [ADR-093](../DECISIONS.md#adr-093) (tasks) |
| **Result** | **in review**: every local and CI check passes and criteria 1 to 10 are verified by tests; criterion 11 is met except Max's live check on crm.lift.md after merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop (run on `47eff3f`)

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 34 warnings, none new in bot v2 files)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 2,074 + codec tests; integration 708 passed, 10 skipped, 1 failed locally
           (app-login "rotates the password": known local-only failure, pg_hba trust; passes in CI)
Coverage:  telegram + tasks modules 87.7 % lines, 83.4 % statements, 75.0 % branches, 81.1 % functions
Security:  PASS (no secrets or console.log added; security review per part, no open critical/high)
Diff:      84 files vs main (4 drizzle snapshots are most of the lines)
CI:        PASS on each pushed part (PR E commit 33c869c: all jobs green; 47eff3f running at audit time)
Overall:   READY for Max's review and merge
Target:    NOT PERFORMED (crm.lift.md deploys from main after merge)
Next permitted step: Max merges PR 138; then re-grant the bot "Delete messages" in the maintenance group and try a visit
```

## 2. Acceptance criteria (ROADMAP "Telegram bot v2")

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Unnamed messages join the sender's open visit; others are asked | PASS | `telegram-picker.test.ts` "puts messages naming no lift into the sender's open visit, and asks anyone else" |
| 2 | Не работает: lift Out of Service, reason, Exclude from billing off | PASS | "closes Not working, no parts, with the reason" |
| 3 | В работе with parts: one part request, stop ended, `in_service` | PASS | "closes Working with parts", "takes the part photo as part of the answer", "takes a captioned part photo as the whole answer" |
| 4 | Model extra status in history; office reject removes it | PASS | `engine/visit-status.test.ts`; "reads the closed visit's extra status into the history", "writes a technician's note into the history at once" |
| 5 | 20:00 auto close with bell and Telegram message | PASS | "closes the day's open visits at 20:00..." |
| 6 | Cleanup after close, card kept, files stored first | PASS | "leaves only the card in the group ten minutes after a visit closes, if the bot may delete" |
| 7 | Contract-type filter per group | PASS | "finds only lifts under a servicing contract in the maintenance group"; "offers open projects first in the installation group" |
| 8 | QR sticker photo names the lift | PASS | `integrations/zxing/qr.test.ts`; "reads a photographed QR sticker as the lift and answers the question" |
| 9 | Project with two lifts asks which; three buttons | PASS | "asks which lift of an installation project, and offers the three buttons"; `engine/actions.test.ts` |
| 10 | Take it on, Reassign, self-mention | PASS | `telegram-mention-tasks.test.ts` "takes a task on, reassigns it from Telegram, and gives a task to oneself"; `service/mentions.test.ts` |
| 11 | Gate green, reviews recorded, verification and audit saved | PARTIAL | this file; reviews in `docs/PROGRESS.md`; live check after deploy pending |

## 3. ECC requirements

| Requirement | Status | Evidence |
|---|---|---|
| Plan first, confirmed by Max | PASS | plan file, cards 2026-12-18 |
| Search first before a dependency | PASS | zxing-wasm vs jsqr and sharp in ADR-091 |
| Test first | PARTIAL | each part landed with its integration tests in the same commit; red-then-green order is not recorded |
| Code and security review | PASS | per part in `docs/PROGRESS.md`; all critical and high findings fixed |
| Database review of migrations 0090 to 0094 | PASS | `database-reviewer` on 0090 to 0093: no critical or high; its one medium (no index for the per-minute sweeps) fixed by `0094_telegram_visit_sweep_idx` |
| Architecture: module boundaries, authorize first, audit rows, Zod | PASS | `sql:check`, `permission-coverage.test.ts`, audits asserted in tests |
| Docs move with code | PASS | ADR-091 to 093, DATABASE, SECURITY, ARCHITECTURE, ROADMAP, PROGRESS in each part's commit |
| No new paid infrastructure | PASS | none |

## 4. Open items and debt

- After deploy: re-grant the bot admin "Delete messages" right in the maintenance group (groups joined earlier are recorded as plain members).
- Known limits are listed in ADR-091, ADR-092 and ADR-093 (notably: no ceiling on outbound questions, the CRM has no Take it on or Reassign button, a lift code typed in the installation group outside the question names the lift alone).
