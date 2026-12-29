# Zoho mailboxes in CRM Mail: ECC compliance audit

| | |
|---|---|
| **Audited** | branch `claude/project-thread-uvyb7t` (PR #200), 2026-12-29 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | [ADR-112](../DECISIONS.md#adr-112), plan [zoho-mail.plan.md](../../.claude/plans/zoho-mail.plan.md) phases Z1 to Z3, migration `0127` |
| **ECC** | skill `verification-loop`; agents `architect` (plan), `typescript-reviewer` (twice), `database-reviewer`, `security-reviewer` |
| **Result** | **in progress**: the connector is ready but has not met a real Zoho mailbox |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 1,158 warnings in the whole repository)
Format, i18n, SQL boundaries: PASS
Tests:     PASS unit 2,886, component 609; integration 1,049 of 1,052 run (10 skipped): 3 fail in the
           sandbox only (backup.test.ts twice, pg_dump 16 against Postgres 17; app-login.test.ts, the
           local database accepts any password); CI decides
Coverage:  sync-imap 96 %, mail-client 95 %, send 98 %, zoho adapter 95 % of lines; 75 to 91 % of branches
Security:  PASS no secrets; pnpm audit: 4 moderate, none high
Overall:   READY for review
Target:    NOT PERFORMED on a real Zoho mailbox (needs MAIL_GATEWAY on Railway and an app password)
Next permitted step: one test mailbox connected on crm.lift.md
```

## 2. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| Plan first, confirmed | PASS | Max, 2026-12-27, `imapflow` included; differences in the plan's section 12 |
| Test first | PARTIAL | review findings of the first round were written as failing tests first; the two tests of the second round came with the fixes |
| Code, security and database review | PASS | first round: 1 critical, 2 high; second round: 1 high; all fixed with integration tests |
| Module boundaries, authorize first | PASS | `sql:check`, lint, `permission-coverage.test.ts` |
| No outside call in a request | PASS | the password is only sealed in the request; the worker tries it |
| Audit row per change | PASS | connect, disconnect, pause and send keep their rows; no address or password in them |
| UI, docs, help, status | PASS | `@/ui` only, three languages, two help articles with pictures, CRM update 2026.12.29.7, owning docs |

## 3. Open items

1. The points of the plan's section 12 that only a real mailbox answers, signing in with an alias first of all.
2. The known limits in [PROGRESS.md](../PROGRESS.md) (Zoho mailboxes in CRM Mail).
3. ROADMAP criteria 1 and 5 to 11.
