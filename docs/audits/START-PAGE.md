# Start page for each person: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-8gc2nv` before its PR to `main`, 2026-12-29 |
| **Date** | 2026-12-29 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's request (2026-12-29) for a livelier, configurable start page with My Tasks. Plan [start-page.plan.md](../../.claude/plans/start-page.plan.md), mockups approved 2026-12-29, [ADR-117](../DECISIONS.md#adr-117). No migration, dependency or permission |
| **ECC** | plugin `ecc` 2.2.3; skill `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 7 verified; criterion 8 (Max's check on crm.lift.md) waits for the merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings already on main)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit and component 3,702 of 3,703 in the full run; the one failure (two help
           markers without a picture) fixed and the help tests rerun: 332 passed.
           Integration 1,098 passed, 2 fail only in this sandbox (backup: pg_dump 16 vs
           server 17), CI runs them. e2e: overview, news and admin-users passed; axe clean.
           After the last fixes (drop target, unanswered meetings) only the affected tests
           were rerun: 220 unit and component tests and the overview e2e, all passed
Coverage:  NOT MEASURED for this change
Security:  PASS no secrets in the change
Overall:   READY for PR
Target:    NOT PERFORMED (crm.lift.md deploys from main after the merge)
Next permitted step: after Max's merge go, Max opens the page and tries Customize
```

## 2. Acceptance criteria

Listed with their tests in [ROADMAP.md, Start page for each person](../ROADMAP.md#start-page-for-each-person-adr-117). Criterion 7 is this audit. Criterion 8 is Max's live check.

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, Max's confirmation | PASS | Max approved the mockups, then the plan was written from them |
| Search first | PASS | no new dependency; drag and drop uses the approved dnd-kit (ADR-032) |
| Measurable acceptance criteria | PASS | ROADMAP section, 8 criteria |
| Tests | PASS | engine, service, component, integration and e2e tests, including a real mouse drag |
| 80% coverage | NOT VERIFIED | not measured for this change |
| Code review | PASS | `ecc:typescript-reviewer`: 2 high fixed (month closing said ready too early; returned edits counted wrongly), with its medium findings |
| Security review | PASS | `ecc:security-reviewer`: no findings |
| Database review | PASS | `ecc:database-reviewer`: 1 high fixed (the same returned edits), duplicate queries removed |
| Review of the last fixes | PARTIAL | drop target under the pointer and the unanswered-meeting hint came after the reviews; covered by tests, not by a second agent review |
| Architecture compliance | PASS | cross-module only through `@/modules/<m>`; `authorize` first (permission-coverage test); UI from `@/ui`; next-intl strings |
| Docs and status | PASS | ADR-117 and the owning docs; help articles Home and Overview in ro, ru, en; News 2026.12.29.15 |
| Tech debt recorded | PASS | PROGRESS, "Start page for each person" |

## 4. Findings left open

- **LOW** The month link on the statements line can point to an older month.
- **LOW** The roster block reads technicians one by one; a full page makes about 70 queries.
- **LOW** The stopped-lifts block reads at most 200 stops.
- **LOW** The What's New dialog compares release days in UTC.
