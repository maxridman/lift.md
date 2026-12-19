# Telegram notices: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-ijwypb` (PR #147) before merge to `main`, 2026-12-19 |
| **Date** | 2026-12-19 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's request (2026-12-19): write to Telegram when a user gets a new task or notification; each person chooses per kind, quiet hours and burst limit in Profile. Plan [telegram-bell-notices.plan.md](../../.claude/plans/telegram-bell-notices.plan.md) ("Build it", 18:22 UTC), [ADR-097](../DECISIONS.md#adr-097), migration `0099` |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `plan`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 6 verified; criterion 7 (Max gets a task and a tender notice on crm.lift.md) waits for the merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; 36 warnings, none in new files)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 2,250; integration 743 passed, 3 fail only in this sandbox
           (app-login: local Postgres trusts every login; backup: pg_dump 16 vs server 17); CI runs both
Coverage:  new notice code (describe, categories, settings, preferences, telegram notices, quiet):
           93.9% statements, 97.3% lines, 81.8% branches, 96.6% functions
Security:  PASS no secrets, no console.log in the change; no new dependency
Diff:      48 files against main
Overall:   READY for PR
Target:    NOT PERFORMED (crm.lift.md deploys from main after the joint merge of PRs 140, 146, 147)
Next permitted step: after Max's merge go, Max checks a task and a tender notice in Telegram
```

## 2. Acceptance criteria

Criteria 1 to 6 are ticked in [ROADMAP.md, Telegram notices](../ROADMAP.md#telegram-notices-crm-bell-and-tasks-in-telegram-adr-097), each with its test. Criterion 7 is Max's live check.

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PASS | plugin 2.2.3, skills and agents listed above available in the session |
| PRD, architecture and ADRs read | PASS | plan cites ADR-063, ADR-076, ADR-089, ADR-093; the `notifications` and `telegram` module boundaries kept |
| Search first, plan first, Max's confirmation | PASS | no library needed (existing outbox, pg-boss, Telegram gateway); plan PR #147, "Build it" 2026-12-19 |
| Measurable acceptance criteria | PASS | ROADMAP section, 7 criteria |
| TDD | PASS | `describe.test.ts`, `quiet.test.ts`, `settings-card.test.tsx`, integration `telegram-bell-notices.test.ts` (16 cases, fixed clock) |
| Code review | PASS | `ecc:typescript-reviewer`: no critical; high items fixed (held notices re-check the kind, summary race) |
| Security review | PASS | `ecc:security-reviewer`: no critical or high left; links built only from ids, only https URL buttons, permission re-checked at send and release, values capped, no Telegram copy of the outbox alert (no loop) |
| Database review | PASS | `ecc:database-reviewer`: folded and retention indexes, batched delete, one-statement upsert in a transaction, `permission` NOT NULL, DELETE grant to `lift_app` tested in `roles.test.ts` |
| Architecture compliance | PASS | cross-module only through `@/modules/<m>`; `authorize` first in services (permission-coverage test); UI from `@/ui` with tokens; strings in next-intl; Docker unchanged |
| Docs and status | PASS | ADR-097; DATABASE, ARCHITECTURE, FRONTEND-ARCHITECTURE, TESTING, ROADMAP, PROGRESS, plan README |
| Tech debt recorded | PASS | PROGRESS known issues: no e2e for the card, stored keyboard not Zod-parsed, no category check on `telegram.notice`, no DST test, Telegram read does not mark the bell read |

## 4. Findings left open

- **LOW** No Playwright e2e for the Profile Notifications card (component and integration tests cover it).
- **LOW** Quiet hours across a daylight-saving change are untested (Chisinau minute-of-day is computed with the time zone, so the rule holds by construction).
