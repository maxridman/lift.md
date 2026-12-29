# Start page per role with Customize

Status: confirmed by Max 2026-12-29 (mockups approved), built. ADR-117.

**Ask (Max, 2026-12-29).** The start page is dull; can it be configured? Mockups agreed: compact news, a page per kind of work, My Tasks for everyone, a Customize button.

**Scope**

1. One start screen for `/` and `/overview` (addresses and redirects stay). Common blocks for everyone: news in one line, up to four main figures, Needs Attention, My Tasks (close, add), Today (meetings and timed tasks).
2. Blocks by audience, worked out from permissions, never from role codes: management, accounting, servicing, installation, sales, projects, general.
3. Customize: drag (mouse, touch, keyboard) or buttons to move, hide, bring back, reset; stored per person as a UI preference (`ui` / `home`), not audited.
4. Every card of the old Overview stays available, hidden at first where the mockups leave it out.

**Not in scope.** The phone home (`/m`); an administrator setting the page for a role; new kinds of data (exchange rates, expiring contracts, map on the start page).

**Steps**

1. Pure layout engine in `reporting/engine` (defaults, stored layout, rows) and the `homeLayout` preference schema, test first.
2. Services: `getStartFigures` (each card behind its source permission; forecast and creditors only with `reporting.overview.read`), `countActEdits` (billing), `getHomeLayout` and `setHomeLayout` (identity).
3. `ArrangeGrid` in `@/ui` on dnd-kit (ADR-032); block components in the modules that own the data; the app layer composes them.
4. Tests, help in three languages with new screenshots, a CRM update, docs, audit.

**Risks.** A block showing data its reader may not open (tests per permission); a saved layout naming a block that no longer exists or missing a new one (the engine ignores the first and places the second by default).

**No** migration, dependency or new permission.
