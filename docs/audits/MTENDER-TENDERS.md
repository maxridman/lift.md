# MTender tenders: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-95k4gh` before its PR to `main`, 2026-12-19 |
| **Date** | 2026-12-19 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's request (2026-12-19): CRM shows public tenders on elevators, travelators, platforms, escalators and related work as suggestions; procurement approves which ones the company joins and fills in the participation; rights in roles. Plan [mtender-tenders.plan.md](../../.claude/plans/mtender-tenders.plan.md) (plan PR #141; Max's answers 13:34 UTC, go 13:38 UTC), [ADR-095](../DECISIONS.md#adr-095), migrations `0097` and `0098` |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `plan`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 6 and 8 verified; criterion 7 (live list on crm.lift.md, Max's check) waits for the feed to be switched on after merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build; routes /procurement/tenders, /[id], /settings)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings pre-existing, none in tenders files)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 2,192; tenders integration 19 (Postgres 17); whole integration
           suite 724 passed earlier on this branch, 2 backup tests fail locally only (pg_dump 16 vs server 17)
Coverage:  tenders module, MTender adapter, worker handler: 91.5% statements, 94.9% lines, 74.7% branches
E2E:       PASS tests/e2e/tenders.spec.ts locally (auth environment, axe checks); CI auth e2e runs it on the PR
Security:  PASS no secrets, no console.log in the new code; no new dependency
Overall:   READY for PR
Target:    NOT PERFORMED (crm.lift.md live list needs TENDER_FEED=mtender on the worker after merge)
Next permitted step: after merge, set TENDER_FEED=mtender on the Railway dev worker; Max checks the list
```

## 2. Acceptance criteria

Criteria 1 to 6 and 8 are ticked in [ROADMAP.md, MTender tenders](../ROADMAP.md#mtender-tenders-public-procurement-adr-095), each with its test. Criterion 7 is Max's live check.

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PASS | ECC 2.2.3 agents and skills listed in the plan's status line and used throughout |
| PRD and architecture reviewed, search-first, plan-first | PASS | docs-only plan PR #141 merged; live MTender API spike with recorded fixtures (step 1); no new dependency (fetch, Zod, pg-boss already in the stack) |
| Measurable acceptance criteria | PASS | ROADMAP criteria 1 to 8 |
| verification-loop | PASS | section 1 |
| Code and security review | PASS | typescript, security and database reviewers; no critical. Highs fixed: participation form crashed with saved amounts, the cursor skipped reads that failed, an older run could overwrite a newer run's state. Mediums fixed: streamed byte cap, field length caps, document links only https on mtender.gov.md, calendar-day deadlines in Chisinau, lock order, NULL-safe Participating tab, rule re-add, worker permissions, missing user FKs |
| Architectural compliance | PASS | adapter in `src/integrations/mtender` behind the `TenderFeed` port with its own structural types (eslint boundaries); external reads only in the worker; authorize first in every service (permission coverage test includes `tenders`); audit row in the same transaction for each change; money in bani; UI from `@/ui` with status map domains `tender`, `tenderBid` |
| Docs and status | PASS | DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, TESTING, DEPLOYMENT, `.env.example`, DECISIONS (ADR-095 accepted), ROADMAP, PROGRESS, plan |
| Unresolved issues recorded | PASS | section 4 and PROGRESS known issues |

## 4. Open items and tech debt

1. Participation files (documents prepared, in the CRM's own storage) are not built; in the plan, a follow-up.
2. Decline-reason counts on the settings page are not built; a follow-up.
3. The plan described a side drawer; the tender opens on its own page because the form, lots, documents and history did not fit (ADR-095, "As built").
4. Bid prices and guarantees are visible to every `tenders.read` holder (SECURITY.md).
5. Only MTender is read; e-Achiziții (launch proposed 2028-01-01) needs its own adapter.
6. Live check on crm.lift.md (criterion 7) after `TENDER_FEED=mtender` is set on the worker.
