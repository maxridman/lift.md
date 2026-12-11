# Progress

*Owner of: current status, completed milestones, pending tasks, blockers, known issues and the delete-zone. Update it in the same change that moves a milestone, closes a blocker or removes something. Milestone definitions are in [ROADMAP.md](ROADMAP.md); decisions in [DECISIONS.md](DECISIONS.md). This file is the single owner of milestone status (the PRD's status column points here).*

**Last updated:** 2026-12-11 · **Phase:** documentation (no application code yet)

## Milestone status

| Milestone | Status | Plan | Notes |
|---|---|---|---|
| Docs and project structure | in review | — | This documentation set, awaiting Max's approval |
| M1 Foundation, access, register, QR | planning | drafted, awaiting approval (to be committed as `.claude/plans/m1-access-register-qr.plan.md`) | No code until Max approves M1 |
| M2 Billing + field records | not started | — | |
| M3 Bank matching | not started | — | File import first |
| M4 Projects + procurement | not started | — | Sequencing OQ-16 |
| M5 Telegram intake | not started | — | |
| M6 Sales and contracts | not started | — | |
| M7 Management overview | not started | — | |
| M8 Extended accounting | not started | — | |

Status values: `not started`, `planning`, `in progress`, `in review`, `done`, `blocked`.

## Completed

- 2026-12-11: PRD drafted ([.claude/prds/lift-md-operations-platform.prd.md](../.claude/prds/lift-md-operations-platform.prd.md)).
- 2026-12-11: Stack research; Max chose the TypeScript stack (ADR-001).
- 2026-12-11: System architecture; QR stickers added to MVP by Max.
- 2026-12-11: Documentation split into dedicated files and ECC structure set up (ADR-020); reviewed by the ECC architect and database-reviewer agents and corrected (ADR-021 to ADR-025, OQ-25 to OQ-27); pending approval.

## Next tasks

1. Max approves this documentation set, the milestone breakdown and the M1 plan, and answers the M1 blockers.
2. Commit the M1 plan to `.claude/plans/` and start M1 phase 1 (scaffold) after approval.
3. Ask the accountant for: a sample statement of works (OQ-22), VAT treatment and codes (OQ-03), fisc.md vs e-Factura (OQ-01).
4. Ask FinComBank for sample statement exports in every format they offer (M3).
5. Collect the existing register data for the import template (OQ-07).

## Blockers

The per-milestone list is in [ROADMAP.md, blocking questions](ROADMAP.md#blocking-questions-per-milestone); each question is defined in [DECISIONS.md](DECISIONS.md#open-decisions). The ones that block M1 now:

| Question | Needed before | Waiting on |
|---|---|---|
| OQ-19 UI component base (TailAdmin recommended) | M1 admin and register UI phases | Max |
| OQ-25 field staff accounts (count, email or not) | M1 identity | Max + Head of Servicing |
| OQ-20 email provider | M1 invites | Max |
| OQ-21 production domain | printing QR stickers | Max |
| OQ-07 existing register data | M1 real import | Max |
| OQ-27 does M1 include a hosted environment | M1 sign-off | Max |

## Known issues

- PRD success-metric targets are still TBD (OQ-23).
- QR design choices are unconfirmed guesses (OQ-18), including the 30-day session for field roles in [SECURITY.md](SECURITY.md) section 1.
- The 80% coverage gates for `src/platform/` and module services were added in this doc set and need Max's agreement.
- The architecture pushes e-Factura drafts over SOAP, while the PRD says statements are prepared for entry in fisc.md; Max to confirm (OQ-01).
- ExcelJS has had no release since Dec 2024; it sits behind a `SpreadsheetReader` interface.

## Delete-zone

Things intentionally removed. Do not recreate them without a new ADR.

| Path or concept | Why removed | Replacement | Revisit when |
|---|---|---|---|
| Single 1,700-line `docs/ARCHITECTURE.md` with DB, API, security, testing, i18n, ADRs and open questions inside | Duplicated and hard to maintain | Split into `docs/*.md` per ADR-020 | never |
| `docs/adr/` folder | Not used; ADRs live in [DECISIONS.md](DECISIONS.md) | `docs/DECISIONS.md` | if ADRs exceed ~40 |
| Separate "M0 Foundation" milestone | The PRD has no such milestone; foundation work is the first part of M1 | ROADMAP M1 scope | never |
