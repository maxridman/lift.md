# Progress

*Owner of: current status, completed milestones, pending tasks, blockers, known issues and the delete-zone. Update it in the same change that moves a milestone, closes a blocker or removes something. Milestone definitions are in [ROADMAP.md](ROADMAP.md); decisions in [DECISIONS.md](DECISIONS.md). This file is the single owner of milestone status (the PRD's status column points here).*

**Last updated:** 2026-12-11 · **Phase:** documentation (no application code yet)

## Milestone status

| Milestone | Status | Plan | Notes |
|---|---|---|---|
| Docs and project structure | in review | — | This documentation set, updated for Max's final development instructions; awaiting approval |
| M0 Foundation and UI (Phases 1 to 3) | in progress | [m0-foundation-ui.plan.md](../.claude/plans/m0-foundation-ui.plan.md), approved by Max 2026-12-11 | Ends with Max's written approval of the nine screens |
| M1 Access, register, QR | planning | drafted before M0 existed; to be rebased onto M0 and committed as `.claude/plans/m1-access-register-qr.plan.md` | Starts after M0 approval |
| M2 Billing + field records | not started | — | |
| M3 Bank matching | not started | — | File import first |
| M4 Projects + procurement | not started | — | Sequencing OQ-16 |
| M5 Telegram intake | not started | — | |
| M6 Sales and contracts | not started | — | |
| M7 Management overview | not started | — | |
| M8 Extended accounting | not started | — | |
| Phase 5 Infrastructure and production | not started | — | No hosting selected or bought; provider chosen before the M2 parallel run (ADR-033) |

Status values: `not started`, `planning`, `in progress`, `in review`, `done`, `blocked`.

## Completed

- 2026-12-11: PRD drafted ([.claude/prds/lift-md-operations-platform.prd.md](../.claude/prds/lift-md-operations-platform.prd.md)).
- 2026-12-11: Stack research; Max chose the TypeScript stack (ADR-001).
- 2026-12-11: System architecture; QR stickers added to MVP by Max.
- 2026-12-11: Max chose TailAdmin free as the UI base (ADR-019).
- 2026-12-11: Documentation split into dedicated files and ECC structure set up (ADR-020); reviewed by the ECC architect and database-reviewer agents and corrected (ADR-021 to ADR-025, OQ-25 to OQ-27); pending approval.
- 2026-12-11: Max's final development instructions applied: M0 Foundation and UI before business modules (ADR-027), English UI (ADR-026), provider-neutral deployment (ADR-028), libraries around TailAdmin (ADR-029), dev-only `/ui-preview` (ADR-030); new docs UI-COMPONENTS, FRONTEND-ARCHITECTURE and DEPLOYMENT.
- 2026-12-11: Max approved M0 and answered OQ-28 to OQ-31: Recharts (ADR-029), branding with accent `#0466C8` and a temporary text logo (ADR-031), dnd-kit (ADR-032), hosting chosen before the M2 parallel run (ADR-033).
- 2026-12-11: Max approved the idle-fee default (pro-rata by calendar day, Head of Servicing confirms; ADR-006) and the QR details (ADR-018).

## Next tasks

1. M0 implementation is under way in the M1 thread (Max approved the M0 plan on 2026-12-11); the final logo will replace the text logo when Max sends it.
2. Present the nine M0 screens for Max's visual approval before any business module.
3. Rebase the M1 plan onto M0 and commit it; Max answers the M1 blockers while M0 runs.
4. Ask the accountant for: a sample statement of works (OQ-22), VAT treatment and codes (OQ-03), fisc.md vs e-Factura (OQ-01).
5. Ask FinComBank for sample statement exports in every format they offer (M3).
6. Collect the existing register data for the import template (OQ-07).

## Blockers

The per-milestone list is in [ROADMAP.md, blocking questions](ROADMAP.md#blocking-questions-per-milestone); each question is defined in [DECISIONS.md](DECISIONS.md#open-decisions). Nothing blocks M0. The ones that block M1:

| Question | Needed before | Waiting on |
|---|---|---|
| OQ-25 field staff accounts (count, email or not) | M1 identity | Max + Head of Servicing |
| OQ-20 email provider | M1 invites | Max |
| OQ-21 production domain | printing QR stickers | Max |
| OQ-07 existing register data | M1 real import | Max |

## Known issues

- PRD success-metric targets are still TBD (OQ-23).
- The 80% coverage gates for `src/platform/` and module services were added in this doc set and need Max's agreement.
- The architecture pushes e-Factura drafts over SOAP, while the PRD says statements are prepared for entry in fisc.md; Max to confirm (OQ-01).
- ExcelJS has had no release since Dec 2024; it sits behind a `SpreadsheetReader` interface.

## Delete-zone

Things intentionally removed. Do not recreate them without a new ADR.

| Path or concept | Why removed | Replacement | Revisit when |
|---|---|---|---|
| Single 1,700-line `docs/ARCHITECTURE.md` with DB, API, security, testing, i18n, ADRs and open questions inside | Duplicated and hard to maintain | Split into `docs/*.md` per ADR-020 | never |
| `docs/adr/` folder | Not used; ADRs live in [DECISIONS.md](DECISIONS.md) | `docs/DECISIONS.md` | if ADRs exceed ~40 |
| ~~Separate "M0 Foundation" milestone~~ | Removed earlier on 2026-12-11 because the PRD has no such milestone. **Reinstated** by ADR-027 on Max's final instructions | M0 Foundation and UI | done |
| Preview screens under `/ui-preview/screens/*` (once each real page exists) | Mock data must not outlive the real page | the module's real page | when the M1 or M2 page that replaces it is built |
| TailAdmin demo pages, SVG icons, Outfit font and unused dependencies (list in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#7-tailadmin-adoption-plan), step 3; removed in M0) | Not needed; Lucide and Inter replace icons and font | ADR-029 | only with a new ADR |
