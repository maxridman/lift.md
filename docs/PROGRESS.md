# Progress

*Owner of: current status, completed milestones, pending tasks, blockers, known issues and the delete-zone. Update it in the same change that moves a milestone, closes a blocker or removes something. Milestone definitions are in [ROADMAP.md](ROADMAP.md); decisions in [DECISIONS.md](DECISIONS.md). This file is the single owner of milestone status (the PRD's status column points here).*

**Last updated:** 2026-12-11 · **Phase:** M0 done (Max approved the screens 2026-12-11); M1 plan next, needs Max's approval before code

## Milestone status

| Milestone | Status | Plan | Notes |
|---|---|---|---|
| Docs and project structure | in review | — | This documentation set, updated for Max's final development instructions; awaiting approval |
| M0 Foundation and UI (Phases 1 to 3) | done | [m0-foundation-ui.plan.md](../.claude/plans/m0-foundation-ui.plan.md), approved by Max 2026-12-11 | Built on branch `claude/project-thread-uvz78f`; brand colours changed to yellow and black, then to the stronger brand-book look (v2: black chrome, solid yellow, Space Grotesk headings) (ADR-035, PR #1 merged); Max approved the nine screens in writing on 2026-12-11 |
| M1 Access, register, QR | planning | [m1-access-register-qr.plan.md](../.claude/plans/m1-access-register-qr.plan.md), rebased onto M0, awaiting Max's confirmation | Needs Max's explicit approval of the plan before code |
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

- 2026-12-11: **M0 built** (awaiting Max's screen approval). Foundation: Next.js 16 standalone, TypeScript strict, lint with the token rule and module boundaries, Vitest, Playwright, Docker Compose PostgreSQL, Drizzle migration runner, health route, static security headers. Platform: money (bigint bani), dates (Europe/Chisinau), preferences, actor and permissions stub, keyset pagination. UI kit (`@/ui`): primitives, app shell, field layout, DataTable with URL state, FilterBar, forms with Zod, charts on Recharts, status badges, states. Dev-only `/ui-preview`: component showcase plus nine screens with seeded sample data and a role switcher (accountant, admin, project manager, head of servicing, management), in ro, ru and en, light and dark.

- 2026-12-11: **Brand colours changed** to Lift Yellow `#FFC20E`, Lift Black `#0B0B0C` and warm greys, with a branded dark theme (ADR-035, superseding the blue of ADR-031). Tokens only; checkboxes, radios, switches and links adjusted for contrast. The M0 screenshots in `docs/screens/m0/` were regenerated.
- 2026-12-11: **Brand colours v2, strong contrast** (ADR-035 v2, plan `m0-brand-colours-v2.plan.md`, confirmed by Max with the Space Grotesk dependency): black sidebar, top bar and phone navigation in both themes; solid yellow active nav item, avatar, `primary` badge and tab bar; warm grey page with white cards; darker borders and control outlines (3.4:1); neutral `info`; brand-only chart palette with a black outline; Space Grotesk 700 headings (Inter for Russian). Screenshots regenerated.
- 2026-12-11: **Max approved the M0 screens** (v2 brand colours) in writing; PR #1 merged into `claude/project-thread-uvz78f`. M0 is done.
- 2026-12-11: **No 2FA in the first version** (Max; ADR-036): M1 ships email and password login only; TOTP returns before hosting. The MVP is tested first on Max's Windows PC; the UI preview runs there now through the `preview` Compose profile ([LOCAL-DEMO.md](LOCAL-DEMO.md)).
- 2026-12-11: **Max answered the open questions** (ADR-037): email or phone login, Excel + Word source data, QR domain `qr.lift.md`, e-Factura via API with a settings form, one invoice per client per month and one statement per elevator, fixed fee unless servicing records a stationary period, salaries in the platform, 1C later, MSign possible, no data-residency constraint, maintained by Claude and a developer. Open: OQ-03, 04, 08, 13, 15, 16, 22, 23.

### M0 verification (2026-12-11)

| Check | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm i18n:check` | pass |
| `pnpm test` (unit, component, lint rules, scripts) | 207 passed; coverage 74% lines overall; M0 gates (money, dates, prefs, actor, table state at 90%) pass |
| `pnpm test:integration` (PostgreSQL 16 locally, 17 in CI) | 2 passed |
| `pnpm build:preview` + `pnpm test:e2e` | 24 passed: language switch keeps page and table state, theme and sidebar survive reload, role switcher, DataTable URL round-trip, drawer unsaved-changes warning, axe WCAG 2.2 AA on all nine screens in light and dark, phone field view in ru |
| `pnpm build` + `pnpm assert-no-preview` + production 404 e2e | pass; the new message check caught and fixed a real leak of preview strings into the server bundle |
| Reviews | ECC code-reviewer and security-reviewer: no critical or high findings; medium findings fixed (security headers, bulk selection cleared on paging, preview strings out of production) |

## Next tasks

1. Max reviews the nine M0 screens (screenshots in the project files under `m0-screens/`, or `pnpm dev:preview` and open `/ro/ui-preview`). Collect his changes, then mark M0 done.
2. The final logo replaces the text logo when Max sends it (ADR-031).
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

M0 tech debt (from the reviews and the verification run; none blocks M0):
- Visual regression baselines (36) are not recorded yet; they need the pinned Playwright container in CI. Until they exist, `pnpm test:visual` runs with `--pass-with-no-tests` (remove the flag with the first baseline).
- Overall line coverage is 74%; the 80% target is met by the gated platform folders, not yet by `src/ui` (charts and some form widgets are covered only by e2e).
- The i18n check does not yet flag unused keys (FRONTEND-ARCHITECTURE section 5 promises it).
- Nonce-based script CSP, rate limiting and the cached health probe come with M1 authentication.
- DataTable card mode (below `md`) has no row selection, so bulk actions are desktop-only.
- Column visibility does nothing when `localStorage` is unavailable; add an in-memory fallback.
- `formatNumber` can print "−0" for tiny negatives (not used for money); `DateText` relative labels can differ by a minute between server and client; the `/` search shortcut does not check for an open dialog; the search hint says "Ctrl K" on macOS too.
- Docker base images are pinned by tag, not digest.
- The brand chart palette (v2) passes colour-blind separation and the normal-vision floor in both themes; it fails the validator's lightness-band and chroma checks by design (achromatic brand series), with the black outline, legends with values and table views as relief (DESIGN-SYSTEM 2.1).
- Open for Max (ADR-035 defaults in use): dark `warning` `#FBBF24` is close to Lift Yellow (v2 makes the `primary` badge solid, so the two badges no longer look alike); default theme stays `light`.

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
