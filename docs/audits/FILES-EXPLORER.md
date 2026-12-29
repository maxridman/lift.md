# Files with a folder tree, rights, bin and external links: ECC compliance audit

| | |
|---|---|
| **Audited commit** | `main` `aa7a602`, 2026-12-27 |
| **Date** | 2026-12-27 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's requests of 2026-12-27: sections on the left as in Windows, read, edit and delete rights per person, the Global Admin sees everything, external links with a password and an end date. Plan [files-explorer.plan.md](../../.claude/plans/files-explorer.plan.md), [ADR-111](../DECISIONS.md#adr-111), PRs #196 to #199 and #201, migrations `0119` to `0122` |
| **ECC** | plugin `ecc`; skill `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: the plan's ten criteria are verified; Max's live check of a link and the first real purge are open |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (CI on #201, the same tree as aa7a602)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; warnings in other files)
Format:    PASS
i18n, SQL: PASS
Tests:     PASS all CI jobs of #201: unit, component, integration on Postgres 17, auth e2e, guides, visual
Coverage:  files module 94.9% of lines (116 tests); engine 100%, service 98.6%, db 94.1%, ui 89.7%
Security:  PASS no secrets, no console.log, no new dependency
Overall:   READY
Target:    NOT PERFORMED in a browser (crm.lift.md is not reachable from the build sandbox)
Next permitted step: Max makes a link to a real file on crm.lift.md and downloads it
```

## 2. Acceptance criteria

The plan's section 6 names the test of each of its ten criteria. The two that need the server are in [ROADMAP.md](../ROADMAP.md).

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| PRD and architecture reviewed, plan first | PASS | plan and mockups confirmed by Max on a card before code (#196) |
| Measurable acceptance criteria | PASS | plan section 6, ROADMAP |
| verification-loop | PASS | section 1 |
| Code, security and database review | PASS | every step (PROGRESS row). High findings, all fixed before merge: an Administrator could grant `files.private.read_all`; tree folders could stay on "Loading" or go stale; the `files` notice category was missing in the database check |
| Architectural compliance | PASS | module behind its `index.ts`; authorize first (permission coverage test; the visitor's three functions are listed there with the reason); audit row per change; Zod at every boundary; `@/ui` only; ro, ru, en |
| Portability | PASS | no provider feature, no new dependency |
| Docs, help and CRM updates | PASS | owning docs, ADR-111, one help article with retaken pictures, updates 2026.12.27.1 to .5 |
| Release approval | PASS | Max approved each release on a card |
| Whole-feature final review | PARTIAL | reviews were done per step, not once more over all steps together |

## 4. Open items and tech debt

1. A download through a link was tested up to the redirect to the storage, not with a real file; Max's live check covers it.
2. ClamAV is off on the current server (Max's choice), so links serve unscanned files there; production requires a clean scan.
3. The public page of a link has no request limit of its own; the password and download addresses do.
4. Someone who knows a link's address can close it with 20 wrong passwords (accepted, ADR-111).
5. A link stopped by a deleted file works again when the file is restored before the end date (ADR-111, in the help).
6. Railway's HTTP log holds link addresses, for project members only.
7. A file whose object can't be deleted for two days needs a manual retry (dead letter).
8. `files.private.download` rows show on the Audit page only to the person who downloaded.
9. Offered to Max, not picked: upload by link, versions, viewing Office files, a folder per client or elevator, folder templates, moving by drag.
