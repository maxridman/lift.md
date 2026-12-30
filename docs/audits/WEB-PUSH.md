# Push notifications: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-29scfa` (PR #218) before its merge into `main` |
| **Date** | 2026-12-30 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Push notifications on computers and phones. Plan [web-push.plan.md](../../.claude/plans/web-push.plan.md), confirmed 2026-12-30, [ADR-119](../DECISIONS.md#adr-119). Migration `0130`, dependency `web-push` 4.0.0 (approved by Max), no new permission |
| **ECC** | plugin `ecc` 2.2.3; skill `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 10 verified; criterion 11 (Max's check on a computer and a phone) waits for the merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS Unit 3,077 of 3,077, component 711 of 711
           Integration: push-notices 36 of 36, and the files the change touches; the whole
           integration suite runs in CI. e2e: push.spec.ts 3 of 3 against a production build,
           with the real service worker; axe clean
Outside:   the gateway reached Google's push service with a made-up device: answered "gone",
           as it should. A delivery to a real device: NOT VERIFIED here (criterion 11)
Coverage:  floors enforced by CI; not measured by hand
Security:  PASS no secrets in the change
Overall:   READY for merge once CI is green
```

## 2. Acceptance criteria

Listed with their tests in [ROADMAP.md](../ROADMAP.md#push-notifications-on-computers-and-phones-adr-119).

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, Max's confirmation | PASS | mock-ups, plan, then the card "Да, оба канала" |
| Search first | PASS | `web-push` compared with own encryption, Firebase and paid services (ADR-119) |
| Measurable acceptance criteria | PASS | ROADMAP section, 11 criteria |
| Tests | PASS | engine, gateway, component, integration, e2e |
| Code review | PASS | `ecc:typescript-reviewer`: 0 critical, 0 high; 3 medium and 3 low, fixed or recorded in the plan |
| Security review | PASS | `ecc:security-reviewer`: 0 critical, high or medium; 4 low, all fixed |
| Database review | PASS | `ecc:database-reviewer`: 0 critical, 0 high; 1 medium (two tabs could turn push off) and 2 low, all fixed |
| Review of the fixes | PARTIAL | the fixes came after the reviews; covered by new tests, not by a second agent review |
| Architecture compliance | PASS | cross-module only through `@/modules/<m>`; `authorize` first (permission-coverage test); outbox and worker for every external call; UI from `@/ui` |
| Docs and status | PASS | ADR-119 and the owning docs; Help (Profile) in ro, ru, en; CRM update 2026.12.30.4 |
| Tech debt recorded | PASS | PROGRESS, "Push notifications on computers and phones" |

## 4. Findings left open

- **LOW** A browser that changes its push address by itself gets nothing until the next visit.
- **LOW** An expired session keeps its device for up to 60 days unseen; signing out removes it at once.
