# Plan: Elevator Board for the Head of Servicing

Status: confirmed by Max 2026-12-14 ("Confirm, build it"). ADR-077.
Mockup: project files `lift-board/` (README.md + screenshots); dev-only mock code on branch
`claude/project-thread-jbdczt` (`/ui-preview/screens/lift-board`).

## Ask and decisions (Max, 2026-12-14)

- "head of service need to see all elevators that are on maintenance contract, with indication of
  its status ... need to group all of them, address, client ... each elevator can indicate
  stationary periods (to exclude from billing)".
- **Three states**: In Service (green); Out of Service, broken (red); Out of Service, no
  electricity or other problem (orange).
- **Billing default**: a red stop is excluded from billing by default (as today); an orange stop
  stays billed "unless we switch it".
- **Layout**: both, list by default (decision card "Both, list by default").
- **Wording**: never "lift" in the UI: EN "Elevator", RO "Ascensor", RU "Лифт".

## Today

- `servicing.idle_period` holds stops with `reason` in breakdown, awaiting_parts, client_request,
  power_outage, modernisation, inspection, other; `affects_fee` (= Exclude from billing) defaults
  to true for every stop. Nothing says which reasons are a breakdown.
- Servicing > Stops To Confirm lists reported and ongoing stops (two columns) with the Exclude
  switch; PR 114 adds Back in Service there. Register > Elevators can filter maintained elevators;
  Register > Map paints a building red when any elevator is stopped.
- No page shows every maintained elevator with its status and its month of stops.

## Scope

### 1. Servicing: stop kind and billing default (small first PR, unblocks the Telegram bot)
- Pure `idleReasonKind(reason): "broken" | "other"` exported from `@/modules/servicing`:
  breakdown, awaiting_parts = broken; client_request, power_outage, modernisation, inspection,
  other = other. Unit-tested over every reason.
- `recordIdlePeriodSchema.affectsFee` becomes optional; when omitted the service sets it from the
  kind (broken = excluded, other = billed). Applies to web, QR and Telegram. Explicit values are
  kept. Existing rows are not changed (no backfill).
- Reason pickers show the kind (red or orange dot).
- No migration: the kind is fixed per reason in code. Telegram uses the same API (agreed with the
  bot thread).

### 2. UI kit
- Design token pair `--stationary` / `--stationary-subtle` (orange, about light #d9690b / dark
  #ff9f45, contrast-checked) and a `stationary` Badge tone; `warning` stays for warnings.
- `STATUS_MAP.elevatorService`: in_service (success), out_broken (danger), out_other (stationary),
  each with icon and text, so colour is never the only signal.
- New `MonthStrip` in `src/ui/data` (one cell per day; solid = excluded from billing, striped =
  stopped but billed; text summary for screen readers; since 2026-12-20 red = excluded, yellow =
  stopped but billed, ADR-077 amendment) and `StatusTile` (board tile). Each gets a
  registry row, a `/ui-preview` section and a component test.

### 3. Servicing > Elevator Board (new page, first item under Servicing)
- Route `/[locale]/servicing/board`; `servicing.read` to view. Actions use existing permissions:
  Set Out of Service / Back in Service / Add Period need `servicing.idle.write`; Confirm, Reject
  and the Exclude switch need `servicing.idle.confirm`; Management stays view-only.
- Data (server component, no cross-schema joins): a register query for elevators under a
  servicing contract on the chosen day (same contract rule as `selectElevatorPage`, unpaged, capped
  at 2,000) and a servicing query for stops overlapping the chosen month, composed in the page and
  grouped Client > Address (or Address only).
- URL state: `view=list|board`, `state=all|in_service|broken|other|to_confirm`, `q`, `group`,
  `city`, `month`.
- **List (default)**: one collapsible card per client, address sub-rows, one row per elevator:
  status, reason and days, month strip, "N d stopped / N d excluded", main action, Periods.
- **Board**: client cards with address rows of status tiles (code, entrance, days stopped, "?" when
  unconfirmed).
- **Elevator drawer** (both views): status, month strip, every stop of the month with its Exclude
  switch and Confirm/Reject, Add Period (from, until, reason, note, Exclude prefilled from the
  kind), Set Out of Service / Back in Service. Bottom sheet on phones.
- Loading, empty, error and no-match states; ro/ru/en strings (Elevator / Ascensor / Лифт).

### 4. Docs
ADR-077, DATABASE (affects_fee default rule), API, SECURITY (no new permissions), DESIGN-SYSTEM,
UI-COMPONENTS, FRONTEND-ARCHITECTURE (route), navigation, PROGRESS.

## Not in scope (follow-ups)
- Map pins and the Elevators list in red/orange (the map is red for any stop today).
- New reasons such as "building works" or "suspended for unpaid bills": `other` + a note covers
  them until Max asks.
- Wall-screen auto-refresh.

## Acceptance criteria

Status 2026-12-14: 1 and 3 pass (unit, component, integration); 2 is covered by the register's `agreement: "maintenance"` integration test, which the page uses; 4 is `tests/e2e/elevator-board.spec.ts` (runs in CI); 5 is checked on the dev environment after deploy; 6 in the PR.
1. Unit: `idleReasonKind` covers all 7 reasons. Integration (real Postgres): recording without
   `affectsFee` stores true for breakdown and false for power_outage.
2. Integration: the board lists exactly the elevators with a servicing contract on the day (a
   terminated contract and an installation-only client are left out).
3. Component tests for MonthStrip and StatusTile; axe clean in light and dark.
4. E2E: Head of Servicing opens the board, filters Broken, opens an elevator, switches Exclude off
   and the strip shows those days striped (yellow since 2026-12-20); Management sees no action buttons.
5. 612 seeded elevators render with the page's server work under 1 s on dev data.
6. Gates: lint, format, typecheck, i18n:check, sql:check, unit, integration, build, e2e; code and
   security review recorded in each PR.

## Delivery
PR 1 servicing kind + billing default (bot thread informed), PR 2 tokens and components, PR 3 the
page and docs. Each PR green in CI before the next.
