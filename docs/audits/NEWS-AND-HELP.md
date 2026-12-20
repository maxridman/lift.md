# News, in-app Help and improvement requests: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-nfs7k2` on `main` `b9ee858` plus the step 8 fixes, 2026-12-20 |
| **Date** | 2026-12-20 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's request (2026-12-20): News in Overview (one item per CRM version plus company news), a Help tab in every CRM window, improvement requests from any staff member planned by the Global Admin. Plan [news-and-help.plan.md](../../.claude/plans/news-and-help.plan.md) (plan PR #159, "Строй" 2026-12-20), [ADR-100](../DECISIONS.md#adr-100), PRs #161, #162, #164, #165, #166, #167, #168, #169, #172, #173, migrations `0102` to `0104` |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `plan`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 4 and 6 to 11 verified; criterion 5 (Max reads three articles) and 12 (Max's live check on crm.lift.md) wait for Max |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings pre-existing)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit + component + integration 3,279 passed, 8 skipped (Postgres 17);
           backup.test.ts (2 tests) fails locally only: the container's pg_dump is 16, the server 17 (CI has 17)
Coverage:  help, news, suggestions modules: 76.1% lines overall; 96.5% lines and 86.5% branches
           outside ui/ (services, engine, db, schemas); the ui/ screens are covered by e2e
E2E:       PASS help.spec.ts (2), news.spec.ts, suggestions.spec.ts locally (auth environment, axe checks)
Security:  PASS no secrets, no console.log in the new code; no new dependency
Overall:   READY for PR
Target:    NOT PERFORMED (Max's live check on crm.lift.md, criterion 12)
Next permitted step: Max opens Help on three windows, sends a request and posts a test news item
```

## 2. Acceptance criteria

Criteria 1 to 4 and 6 to 11 are ticked in [ROADMAP.md, News, in-app Help and improvement requests](../ROADMAP.md#news-in-app-help-and-improvement-requests-adr-100), each with its test. Criterion 5 waits for Max to read three articles; criterion 12 is his live check.

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PASS | ECC 2.2.3 agents and skills used at every step (PROGRESS row) |
| PRD and architecture reviewed, search-first, plan-first | PASS | docs-only plan PR #159 merged after Max's "Строй"; no new dependency (articles are typed TS blocks, screenshots use the existing Playwright) |
| Measurable acceptance criteria | PASS | ROADMAP criteria 1 to 12 |
| verification-loop | PASS | section 1 |
| Code and security review | PASS | per step: typescript, security and database reviewers (PROGRESS row); final whole-feature pass 2026-12-20: no CRITICAL or HIGH. MEDIUM fixed in step 8: the news edit action requires an id and version and the create action refuses one; "Got it" on a version key changed by a deploy is skipped, not refused; stale `next` comment and ADR-100 step 4 text marked as replaced; a post's picture is described with `news.read`, not `news.propose` |
| Architectural compliance | PASS | modules `help`, `news`, `suggestions` behind their `index.ts`; authorize first in every service (permission coverage test); audit row in the same transaction for each change; Zod at every action; UI from `@/ui`; strings in ro, ru, en |
| Docs and status | PASS | DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, TESTING, DECISIONS (ADR-100 and its amendment), ROADMAP, PROGRESS, `.claude/rules/documentation.md` (help moves with the window, one release file per update) |
| Unresolved issues recorded | PASS | section 4 and PROGRESS known issues |

## 4. Open items and tech debt

1. Screenshots are retaken by hand with `pnpm help:screens` (needs demo data and a running app), so a changed window shows an old picture until someone reruns it.
2. The Map shots show "the map could not load" (the build sandbox can't reach tiles.openfreemap.org); retake on a machine that reaches it.
3. The three Payroll articles have no screenshots (payroll rights go to named people only, ADR-061).
4. News and note pictures are readable by any `news.read` or `help.read` holder who knows the random file id, also for drafts; replaced pictures stay in storage.
5. Every `suggestions.submit` holder can read every request and its attachments (intended: requests are shared so colleagues can support them).
6. Final review LOW items not fixed: the edit audit of a news post keeps the title but not the body; `suggestions.comment` and `news.read` keep the default UPDATE grant; note links accept `http:`; one picture id can be attached to several posts or notes by its uploader.
7. `/news/version/next` still opens the newest version for old links (delete-zone).
8. App bugs found while writing articles, not fixed (await Max): the e-Factura settings link 404s for the Administrator (needs `billing.read` too); the Tenders search placeholder promises locality; the backups service comment about `backups.download` is stale.
