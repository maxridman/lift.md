# Elevator map: quality gates and ECC compliance audit

| | |
|---|---|
| **Audited branch** | `claude/project-thread-tho0ob` (PR #85), 2026-12-14 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Decision** | [ADR-071](../DECISIONS.md#adr-071), plan confirmed by Max 2026-12-14 09:12 Chisinau |
| **ECC** | agents `planner` (plan review), `code-reviewer`, `security-reviewer`, `database-reviewer` used; checks run by hand in the verification-loop order |
| **Result** | **`in review`**: every check that can run here passes; open criteria need dev data, a phone or Max |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md).

## 1. Verification loop

```
Build:     PASS (pnpm build, ENABLE_UI_PREVIEW=0)
Types:     PASS (tsc --noEmit, 0 errors)
Lint:      PASS (0 errors; no new warnings)
Format:    PASS (prettier; vendored map icon JSON ignored)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 1694/1694; integration 567 passed, 10 skipped, 1 failed (app-login password rotation: this sandbox's Postgres trusts local logins, so an old password still connects; the branch doesn't touch it, CI checks it); e2e map.spec, register.spec (axe light/dark), map.mobile.spec, qr.mobile.spec pass locally
Self-hosted map: PASS local run with the real Moldova file in RustFS: 16 tile ranges (206), 0 requests to other hosts
Overall:   READY for review
```

`servicing.mobile.spec` fails locally only because this sandbox runs no worker and no object storage for photo uploads (the spec says so); CI runs it with both.

## 2. Requirements

| Requirement | Result | Evidence |
|---|---|---|
| Plan first, confirmed | PASS | `.claude/plans/elevator-map.plan.md`, Max's answers 2026-12-14 |
| Search first for dependencies | PASS | `maplibre-gl`, `pmtiles`, `@protomaps/basemaps` (BSD-3), approved by Max ("You choose"); no other new dependency |
| Authorize first in services | PASS | `service/locations.ts`, `service/map-tiles.ts`; permission coverage test |
| Audit row per mutation, same transaction | PASS | `tests/integration/register-map.test.ts` |
| No external call in a request | PASS | geocoding only in the worker job `register.location.lookup`; tiles from our own bucket |
| Zod at every boundary | PASS | `schemas.ts`, import fields, env (`MAP_TILES_KEY`, `GEOCODER_URL`), Range parser |
| UI from `@/ui`, tokens, i18n | PASS | `MapView`, `LocationPicker` in `@/ui/map`; strings in `messages/*` |
| Docs move with code | PASS | DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, DEPLOYMENT, DECISIONS, ROADMAP, PROGRESS |
| Code review | PASS | no critical or high; medium items fixed (theme switch, re-centring, lookup filter, Telegram timeout) |
| Security review | PASS | no critical or high; workflow made manual-only, image pinned by digest, sha256 check, redirects refused |
| Database review | PASS | lock-through-elevator race and clear constraint fixed; unused index dropped |
| Acceptance criteria | PARTIAL | ROADMAP "Elevator map": 2, 4, 6 ticked; others need dev data, a phone, two more filters or Max |

## 3. Open items

Listed in [PROGRESS.md, known issues](../PROGRESS.md#known-issues) and next task 9.
