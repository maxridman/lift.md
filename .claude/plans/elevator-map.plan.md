# Elevator map · a pin for every lift, one map for all of them

Status: **confirmed by Max 2026-12-14 09:12 Chisinau (revision 2), building.** Reviewed by the ECC `planner` agent on 2026-12-14; its 15 findings are folded in (notably: browser location is blocked today by `Permissions-Policy: geolocation=()` in `next.config.ts`; the Nominatim adapter belongs in `src/integrations/`; tiles must be readable by technicians; self-hosted tiles moved to a later phase so they don't block the rest).

**Revision 2 (Max's answers, 2026-12-14 09:12 Chisinau):** "2. Both can see; 3. No; 4. No, but can modify it later if needed to move pin around; 5. Preferably, but not mandatory; 6. Yes; 7. You choose; 8. Yes, and each elevator page shall have a small map with its location; 9. Grey for not checked / unknown; 10. Yep". Question 1 unanswered, so its default (one pin per building) stands. Read as: technicians and installers see the full map too; there is **no approval step** (no proposals, no review queue): a pin set from the office or sent from a phone applies at once, and anyone allowed can move it later; a pin from the address lookup is grey ("not checked") until someone moves it or marks it checked; self-hosted tiles are the target but OpenFreeMap may stay if the extract causes trouble; the three map libraries are approved by delegation ("You choose").

Max, 2026-12-14 08:45 Chisinau: "We spoke before that each elevator shall have assigned pin location on the map and we can browse the map and see all elevators on it. Plan it give me for confirmation." He also asked: "Telegram webapp can use location?" (yes, see Field use below).

- **Branch:** plan and build on `claude/project-thread-tho0ob` (PR #85).
- **Sources read:** PRD (no map requirement written down; this plan adds it), `docs/ARCHITECTURE.md`, `docs/SECURITY.md` (row-level note for technicians, OQ-26), ADR-018 (scan log on, location off), ADR-066 (Mini App), ADR-067 (menu), `docs/FRONTEND-ARCHITECTURE.md` (field pages), `src/modules/register/db/schema.ts`, `src/modules/servicing/db/schema.ts`, `src/platform/http/csp.ts`.
- **Earlier map work found in the repo:** none in docs, plans or ADRs. The only trace is in the schema: `register.building` already has `lat` and `lon` (`numeric(9,6)`, nullable) from M1 phase 8, never filled and never read. TailAdmin's map demo was removed in M0 (DESIGN-SYSTEM.md, M0 plan).
- **Gates:** [.claude/rules/quality-gates.md](../rules/quality-gates.md). ECC 2.2.3 active: `search-first`, `planner`, `architect`, `tdd-workflow`, `database-reviewer`, `security-reviewer`, `typescript-reviewer`, `verification-loop`. Nothing missing.

## What it adds

1. **Every lift gets a location.** The pin sits on the lift's building (all lifts in one building share it). Each pin records where it came from (address lookup, manual, field, import) and whether someone has checked it.
2. **Map** at Register > Map, for everyone (office and field): all lifts on a map of Moldova, grouped into numbered clusters when zoomed out. Red with a stop icon = at least one lift there is stopped now; grey = location not checked yet; blue = checked and working. Filters: state, client, technician, building type (residential or commercial), locality, "not checked", and "only my lifts" for technicians. Clicking a pin shows the address, client and each lift with its code, status badge and a link to its page, plus "Directions" (opens the phone's or browser's map app), "Move pin" and "Mark as checked".
3. **Pins for 600+ lifts without manual work.** A "Find missing pins" button looks up every building without a pin from its address, in the background. Results appear as grey pins; anyone allowed moves the wrong ones or marks them checked. The register import also takes optional Latitude and Longitude columns, in case Max's real Excel has them.
4. **Every elevator page** gets a small map with its location, and "Set location" / "Move pin" (drag or click on the map), or "No location yet".
5. **Field use (phone, Telegram Mini App and installed web app):** "Lifts near me" at `/m/map` shows lifts and the technician's own position, sorted by distance (own assigned lifts first). On a lift's phone page, "I'm here: set location" puts the building's pin at the phone's position straight away (checked, source field).

## Search-first findings (2026-12-14)

| Question | Finding | Choice |
|---|---|---|
| Map library | **MapLibre GL JS** 6.22.0 (BSD-3, vector maps, built-in clustering of GeoJSON points, light and dark styles, ships a CSP-safe build). **Leaflet** 1.9.4 (BSD-2, small, raster tiles only; clustering needs the `leaflet.markercluster` plugin; no dark map without a second tile source). Google Maps, Mapbox GL v2+: keys, billing and licence terms. | **MapLibre GL JS.** Clustering comes built in, so no `supercluster` dependency. Loaded only on map pages (dynamic import), never in the shared bundle. |
| Map tiles (the background map) | Options: (a) **self-hosted Protomaps extract of Moldova** as one `.pmtiles` file in our own bucket, read with HTTP range requests; (b) OpenFreeMap public tiles (free, no key, no service guarantee, staff browsers call a third party); (c) the OpenStreetMap standard tile server (its policy discourages app use, raster only, no dark style); (d) MapTiler, Mapbox, Google (accounts, keys, per-view pricing). | **(a) Self-hosted Moldova extract.** $0 per view, no API key, no third party sees who looks at what, works identically on Railway and any Docker host (ADR-028 portability). It is a single file of tens of megabytes (measured in phase 1; limit 150 MB) in the existing bucket, served through an authenticated app route. Fonts and icons for map labels are self-hosted in `public/map/`. Refreshed by a documented script when streets change (twice a year is plenty). The map style URL is config: phases 1 to 5 run on OpenFreeMap's public tiles so nothing waits on the extract, and the self-hosted file switches on in phase 6 before Gate C. OpenFreeMap stays the one-line fallback. |
| Tile libraries | `pmtiles` 4.5.0 (BSD-3) lets MapLibre read the single file; `@protomaps/basemaps` 5.7.2 (BSD-3) builds the light and dark map styles, which we recolour with our design tokens. | Both, see ADR-071. |
| Address lookup (geocoding) | **Nominatim** (OpenStreetMap's geocoder): free, no key; public server policy is at most 1 request a second, a real User-Agent, attribution, and one-off bulk jobs are fine at that pace. Moldovan house numbers are mapped well in Chișinău and Bălți, less well in villages, so some results will be street-level only. Google's geocoder is paid and its terms forbid showing its results on a non-Google map. | **Nominatim through a `Geocoder` port**, called only from the worker (CLAUDE.md: no external calls inside a request), throttled to 1 request a second. About 600 lifts in perhaps 400 buildings take roughly 7 minutes once. The adapter's URL is configurable, so a self-hosted Nominatim or Photon can replace it later without code changes. Every result is "not checked" (grey) and records its precision (house, street, locality). |
| Phone location in the Telegram Mini App | Yes. Since Bot API 8.0 (November 2024) Mini Apps have `Telegram.WebApp.LocationManager`: `init()`, then `getLocation()` returns latitude, longitude and horizontal accuracy after Telegram asks the user once for permission; `openSettings()` lets them grant it later if they said no. Outside Telegram (installed web app, browser) the standard `navigator.geolocation` does the same over HTTPS. | **LocationManager inside Telegram, `navigator.geolocation` elsewhere**, behind one small `getPhoneLocation()` helper in `m/_field/`. No new dependency. Two things in the code change: the `TelegramWebApp` type in `m/_field/telegram.ts` gains a typed `LocationManager` (checked with `isVersionAtLeast("8.0")` and `isLocationAvailable`), and the security header in `next.config.ts`, which today sends `Permissions-Policy: geolocation=()` and blocks browser location on every page, becomes `geolocation=(self)` (SECURITY.md updated, header test). |
| Tracking | Not wanted and not built. | We store only the **pin itself** (coordinates, accuracy, who, when) when a technician presses "I'm here: set location"; the audit row keeps the old and new position. No background location, no movement history. ADR-018's "scan log on, location off" stays as it is. |

**Cost:** $0. No accounts, no keys, no paid service. Storage of the map file in the Railway bucket costs cents a month.

## Scope

In: pins on buildings; office map with clusters, filters and pin details; bulk address lookup (grey until checked); manual set, move and mark checked; field "Lifts near me" and "I'm here: set location" from the Mini App and the installed app; optional latitude and longitude in the register import; demo seed pins for the demo lifts around Chișinău; ro, ru and en; light and dark map.

Out: route planning or optimisation for technicians' days; live technician positions or tracking; per-entrance or per-lift pins (question 1); maps for projects, installations or sales leads (easy to add on the same component later); offline maps on the phone; a map on the client page (small follow-up once the component exists); location shared as a Telegram message to the bot (M5 bot could accept it later).

## Data model (register schema, one migration)

- `register.building` keeps `lat` and `lon` and gains `location_source` (`geocoded`, `manual`, `field`, `import`), `location_precision` (`house`, `street`, `locality`, `exact`), `location_accuracy_m` (phone accuracy, field only), `location_set_at`, `location_set_by`, `location_checked_at`, `location_checked_by`. Checks: `lat` and `lon` are both set or both null; `lat` within -90..90 and `lon` within -180..180; source and `location_set_at` are set when coordinates are. The service also refuses points outside Moldova's bounding box (with a margin).
- Checked: a manual set or move, a field set and "Mark as checked" set `location_checked_*`; an address lookup or import leaves it null (grey pin). Changing a building's address clears `location_checked_*` (pin turns grey). Archived buildings and lifts that aren't `active` stay off the map.
- No new table: there are no proposals. History is the audit trail: every change records the old and new position.
- Index: partial index on buildings with a pin (`lat IS NOT NULL AND archived_at IS NULL`).
- Every set, move, mark-checked, clear and bulk run writes an audit row in the same transaction (`register.location.set|check|clear`, `register.geocode.run`). "Find missing pins" enqueues its jobs and writes `register.geocode.run` in one transaction; each job runs as the existing worker actor and writes `register.location.set` with source `geocoded`, only if the building still has no pin.

## Permissions (SECURITY.md)

| Code | Allows | Default roles |
|---|---|---|
| `register.map.read` | the map with all lifts (`/register/map`, `/m/map`), the elevator page map | every role (Max: "Both can see") |
| `register.location.write` | set, move, mark checked or clear a pin; "I'm here: set location"; run "Find missing pins" | admin, servicing, technician, installation |

Max's earlier rule "technicians see only assigned lifts" (OQ-26, lists) stays for lists; for the map Max decided on 2026-12-14 that technicians see every lift ("Both can see"), with "only my lifts" as a filter that is on by default on the phone. Global Admin holds both. Every service function takes `ActorContext` and calls `authorize` first; filters by technician read assignments through `@/modules/servicing`, never a cross-schema join.

## Architecture

- **Register module:** `service/locations.ts` (set, mark checked, clear; pure distance and bounds helpers with unit tests), `db/locations.ts`, `queries/map.ts`: `listMapBuildings(ctx, filters)` (needs `register.map.read`; buildings with pins, their lifts, client, type, locality, checked state). Exported through `@/modules/register`.
- **Servicing module** exports two read functions for the page to combine: open stops for a set of lifts and live assignments (technician filter, field map), both behind `authorize(servicing.read)` and listed in `permission-coverage.test.ts`. "Stopped now" means an open, non-rejected idle period (reported or confirmed). A building's pin is red if any of its lifts is stopped. The page composes them; no module reads another's tables.
- **Geocoder port** (`register/ports.ts`, fake beside it) with a Nominatim adapter in `src/integrations/nominatim/`, wired only by `src/composition/` (module-boundaries rule; ARCHITECTURE 4.2 updated) (`fetch`, User-Agent and contact from env, 1 request a second through a pg-boss singleton queue, 10 s timeout, retries with backoff) and a fake adapter for tests. Job `register.geocode.building` per building; "Find missing pins" enqueues one per building without a pin and shows progress.
- **Tiles route** `GET /api/v1/map/tiles` (phase 6; needs `register.map.read`): streams byte ranges of the `.pmtiles` file from the bucket with `Cache-Control: private, max-age=86400`. The browser never needs a bucket URL or a third-party host.
- **UI:** a new `MapView` in `@/ui` (client-only, dynamic import): takes GeoJSON points and a colour per state from design tokens, clusters them, switches light and dark with the theme, shows a pin popup slot, keyboard-reachable zoom controls, and a list alternative for screen readers (the same lifts as a table under the map). A `LocationPicker` variant for drag-to-set, which says "applies to all N lifts at this address" before saving. Both appear in `/ui-preview`. Pin state is shown by colour **and** shape (red with a stop icon = a lift there is stopped now; grey with a question mark = not checked; blue = checked and working), so colour is never the only signal.
- **States:** map loading (skeleton); no pins at all yet (first run, with "Find missing pins" for those allowed); a lift with no location; filters that match nothing; tiles failing to load (message, the list below stays usable); a lookup run with failures (count and "Retry failed"); location denied or unavailable on the phone ("Lifts near me" sorts by code instead of distance and explains how to allow it). Each gets a component test.
- **CSP:** MapLibre runs a web worker; we serve its CSP build's worker file from `'self'` and add `worker-src 'self' blob:` (nonce and `'strict-dynamic'` ignore `'self'` for workers otherwise). `connect-src` and `img-src` don't change because tiles come from our own origin. Covered by `csp.test.ts`.
- **Routes:** `/[locale]/(app)/register/map` ("not checked" is a filter there, not a separate page); map card on `/register/elevators/[id]` and on the phone lift page; `/[locale]/m/map` ("Lifts near me"); "I'm here: set location" on the phone lift page.
- **Menu:** Register section, item "Map" right after "Elevators" (Lucide `MapPinned`), shown to holders of `register.map.read` (every role). Field home gets a "Lifts near me" tile.

## Phases

| # | Phase | Done when |
|---|---|---|
| 0 | Gate S: confirm ECC, Max's answers to the questions below, acceptance criteria into ROADMAP | this plan confirmed |
| 1 | Map foundation: `MapView` and `LocationPicker` in `@/ui` with tokens, dark mode and the configurable style URL (OpenFreeMap for now), CSP worker change, `/ui-preview` entry | preview shows Chișinău in light and dark |
| 2 | Data and rules: migration, permissions and role defaults, location services (set, check, clear), address-change rule, audit, Zod schemas, the two servicing read exports; integration tests on real Postgres for every RBAC path, permission-coverage entries | `database-reviewer` clean; tests green |
| 3 | Address lookup: `Geocoder` port, Nominatim and fake adapters, throttled worker job, "Find missing pins" with progress, import columns, demo seed pins | 1 request a second proven by test; demo buildings get pins |
| 4 | Office map: `/register/map` with clusters, colours, filters, pin popup with move and mark checked, elevator page map card, menu item, ro/ru/en | e2e for filters, move and mark checked passes |
| 5 | Field: `/m/map` with lifts (mine first) and own position, phone lift page map card, "I'm here: set location" with Telegram LocationManager and browser geolocation, the `Permissions-Policy` change, accuracy shown, permission-denied and no-signal states | e2e with mocked geolocation passes; Max tries it in Telegram |
| 6 | Self-hosted map: Moldova extract script, file in the bucket, tiles route with range support, style switched to it; OpenFreeMap kept as config fallback (Max: self-hosted preferred, not mandatory; if it causes trouble, OpenFreeMap stays and this is reported) | the office map makes no request outside the app and storage origins |
| 7 | Gate C: `verification-loop`, code, security (auth, location data, external integration) and database reviews, all checks, docs, PROGRESS, ECC audit | all mandatory checks pass |

Docs updated in the build PRs: DATABASE (columns, table), SECURITY (permissions, CSP, location data), API (tiles route), ARCHITECTURE (Geocoder port, tiles), UI-COMPONENTS (`MapView`, `LocationPicker`), FRONTEND-ARCHITECTURE (routes, field map), DEPLOYMENT (`GEOCODER_URL`, `GEOCODER_CONTACT`, map file key, refresh script), TESTING, PROGRESS, ROADMAP.

## Risks

- **Address quality.** Lookups of "str. X 12, Chișinău" will often be close but not on the entrance, and villages may only resolve to the village centre. Mitigation: precision is stored and shown, lookup pins stay grey until someone moves them or marks them checked, and the "not checked" filter lists them.
- **Public Nominatim limits.** The public server may block clients that break its policy. Mitigation: one request a second, proper User-Agent, results cached in our own tables so each building is looked up once; the URL can point to a self-hosted geocoder.
- **Phone accuracy indoors.** GPS inside a building or machine room can be off by 50 m or more. Mitigation: the accuracy is shown before sending; above 50 m the app asks to step outside or confirm anyway; anyone can move the pin later and the audit trail keeps the old position.
- **Bundle size.** MapLibre is about 250 KB gzipped. Mitigation: loaded only on the three map pages.
- **No approval step (Max's choice).** A wrong press moves a pin for everyone. Mitigation: the confirm dialog names the address and the number of lifts; the audit trail shows who moved it from where.
- **Telegram on old phones.** LocationManager needs a Telegram app from late 2024 or newer. Mitigation: check `isLocationAvailable` and fall back to browser geolocation, else explain.

## ADR-071

Elevator map (decided by Max 2026-12-14): coordinates live on `register.building` (lifts inherit their building's pin) with source, precision and a checked mark; no approval step; MapLibre GL JS with clustering, OpenFreeMap tiles during the build and a self-hosted Protomaps extract of Moldova as the target (preferred, not mandatory); new dependencies `maplibre-gl`, `pmtiles`, `@protomaps/basemaps` (BSD-3, Max: "You choose"); address lookup through a `Geocoder` port with a Nominatim adapter in the worker at 1 request a second (Max OK'd sending building addresses); phone location only on request (Telegram LocationManager or browser geolocation, `Permissions-Policy: geolocation=(self)`), no tracking; permissions `register.map.read` (every role) and `register.location.write`. Note: `docs/DECISIONS.md` has two headings numbered ADR-070; this one takes 071.

## Acceptance criteria (for ROADMAP)

1. `/register/map` shows every active lift whose building has a pin, and clusters split as you zoom in. With the demo seed raised to 600 lifts, the time from navigation until the map has finished drawing its pins is under 2 seconds on the dev environment (median of 5 runs, measured once with Playwright outside CI, recorded in PROGRESS).
2. On the office map and the elevator map card, the browser makes no request to any host other than the app's own origin and the configured storage origin (e2e network-log check, origins taken from config).
3. Each filter (state, client, technician, building type, locality, not checked, only my lifts) narrows the pins and the accessible list to exactly the matching lifts (component and e2e tests).
4. Every role sees the map; a user without `register.location.write` can't set, move, mark checked or clear a pin, nor run the lookup; a user without `register.map.read` (custom role) gets "not allowed" (integration tests on real Postgres, one per permission and role default).
5. "Find missing pins" never sends more than one request a second (unit test on the queue with the fake geocoder), stores precision, leaves every result not checked (grey) and never touches a building that already has a pin (integration test). A one-off run against real Nominatim on the dev environment gives a pin to at least 90% of the demo buildings (count recorded in PROGRESS).
6. Set, move, mark checked and clear each write exactly one audit row with the old and new position in the same transaction; changing a building's address clears its checked mark (integration tests).
7. "I'm here: set location" on the phone lift page moves the building's pin to the phone's position at once, marked checked with its accuracy (e2e with mocked browser geolocation). Separately, Max signs off that it works in the Telegram Mini App on his phone and in the installed web app.
8. Every elevator page (office and phone) shows a small map with its pin, or "No location yet" with "Set location"; dark and light map both match the design tokens; no axe violations on the three map pages.
9. All quality gates pass (lint, format, typecheck, i18n, SQL check, unit, component, integration, build, e2e), and Max signs off on screenshots.

## Max's answers (2026-12-14 09:12 Chisinau)

1. Pin per building or per lift: not answered; default **per building** used.
2. Who sees the full map: **"Both can see"**, office and technicians.
3. Field location always reviewed: **"No"**, applied at once.
4. Admin and Head of Servicing confirm pins: **"No, but can modify it later if needed to move pin around"**: no confirmation step; pins can be moved later.
5. Self-hosted map: **"Preferably, but not mandatory"**.
6. Sending building addresses to OpenStreetMap's lookup: **"Yes"**.
7. The three map libraries: **"You choose"**: `maplibre-gl`, `pmtiles`, `@protomaps/basemaps`.
8. Register > Map after Elevators: **"Yes, and each elevator page shall have a small map with its location"**.
9. Colours: **"Grey for not checked / unknown"**; red with a stop icon still wins when a lift is stopped, blue = checked and working.
10. Build right after confirming: **"Yep"**.
