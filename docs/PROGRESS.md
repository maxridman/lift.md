# Progress

*Owner of: current status, completed milestones, pending tasks, blockers, known issues and the delete-zone. Update it in the same change that moves a milestone, closes a blocker or removes something. Milestone definitions are in [ROADMAP.md](ROADMAP.md); decisions in [DECISIONS.md](DECISIONS.md).*

**Last updated:** 2026-12-11 · **Phase:** documentation (no application code yet)

## Milestone status

| Milestone | Status | Plan | Notes |
|---|---|---|---|
| Docs and project structure | in review | — | This documentation set, awaiting Max's approval |
| M0 Foundation | not started | — | Needs OQ-19, OQ-21 |
| M1 Access, register, QR | not started | — | Needs OQ-07, OQ-18, OQ-20 |
| M2 Billing | not started | — | Needs OQ-02, OQ-03, OQ-01/04, OQ-22 |
| M3 Bank matching | not started | — | File import first |
| M4 Projects | not started | — | Sequencing OQ-16 |
| M5 Telegram intake | not started | — | |
| M6 Sales and contracts | not started | — | |
| M7 Management overview | not started | — | |
| M8 Extended accounting | not started | — | |

Status values: `not started`, `planning`, `in progress`, `in review`, `done`, `blocked`.

## Completed

- 2026-12-11: PRD drafted ([.claude/prds/lift-md-operations-platform.prd.md](../.claude/prds/lift-md-operations-platform.prd.md)).
- 2026-12-11: Stack research; Max chose the TypeScript stack (ADR-001).
- 2026-12-11: System architecture; QR stickers added to MVP by Max.
- 2026-12-11: Documentation split into dedicated files and ECC structure set up (ADR-020); pending approval.

## Next tasks

1. Max approves this documentation set and answers the blocking questions below.
2. Plan M0 with `/plan` into `.claude/plans/m0-foundation.plan.md`.
3. Ask the accountant for: a sample statement of works (OQ-22), VAT treatment and codes (OQ-03), confirmation of fisc.md vs e-Factura (OQ-01).
4. Ask FinComBank for sample statement exports in every format they offer (M3).
5. Collect existing register data for the import template (OQ-07).

## Blockers

| Blocks | Open question | Waiting on |
|---|---|---|
| M0 UI scaffold | OQ-19 UI component base (TailAdmin recommended) | Max |
| M0 staging | OQ-21 hosting provider and domain | Max |
| M1 invites | OQ-20 email provider | Max |
| M2 billing rules | OQ-02 idle-fee rule; OQ-03 net fees and VAT codes | Max + accountant |
| M2 e-Factura | OQ-01 fisc.md vs e-Factura; OQ-04 API details | accountant; API spike |

## Known issues

- PRD success-metric targets are still TBD (OQ-23).
- QR design choices are unconfirmed guesses (OQ-18), including the 30-day session for technicians in [SECURITY.md](SECURITY.md) section 1.
- Test coverage gates for `src/platform/` and module services (80%) were added in this doc set and need Max's agreement.

## Delete-zone

Things intentionally removed. Do not recreate them without a new ADR.

| Path or concept | Why removed | Replacement | Revisit when |
|---|---|---|---|
| Single 1,700-line `docs/ARCHITECTURE.md` with DB, API, security, testing, i18n, ADRs and open questions inside | Duplicated and hard to maintain | Split into `docs/*.md` per ADR-020 | never |
| `docs/adr/` folder | Not used; ADRs live in [DECISIONS.md](DECISIONS.md) | `docs/DECISIONS.md` | if ADRs exceed ~40 |
