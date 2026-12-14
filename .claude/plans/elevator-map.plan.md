# Elevator map · a pin for every lift, one map for all of them

Status: **proposed 2026-12-14, awaiting Max's confirmation.** No code until Max confirms (CLAUDE.md workflow step 1). Reviewed by the ECC `planner` agent on 2026-12-14; its 15 findings are folded in (notably: browser location is blocked today by `Permissions-Policy: geolocation=()` in `next.config.ts`; the Nominatim adapter belongs in `src/integrations/`; tiles must be readable by technicians; self-hosted tiles moved to a later phase so they don't block the rest).

Max, 2026-12-14 08:45 Chisinau: "We spoke before that each elevator shall have assigned pin location on the map and we can browse the map and see all elevators on it. Plan it give me for confirmation." He also asked: "Telegram webapp can use location?" (yes, see Field use below).

- **Branch:** plan on `claude/project-thread-tho0ob`. The build gets its own branch off `main`.
- **Sources read:** PRD (no map requirement written down; this plan adds it), `docs/ARCHITECTURE.md`, `docs/SECURITY.md` (row-level note for technicians, OQ-26), ADR-018 (scan log on, location off), ADR-066 (Mini App), ADR-067 (menu), `docs/FRONTEND-ARCHITECTURE.md` (field pages), `src/modules/register/db/schema.ts`, `src/modules/servicing/db/schema.ts`, `src/platform/http/csp.ts`.
- **Earlier map work found in the repo:** none in docs, plans or ADRs. The only trace is in the schema: `register.building` already has `lat` and `lon` (`numeric(9,6)`, nullable) from M1 phase 8, never filled and never read. TailAdmin's map demo was removed in M0 (DESIGN-SYSTEM.md, M0 plan).
- **Gates:** [.claude/rules/quality-gates.md](../rules/quality-gates.md). ECC 2.2.3 active: `search-first`, `planner`, `architect`, `tdd-workflow`, `database-reviewer`, `security-reviewer`, `typescript-reviewer`, `verification-loop`. Nothing missing.

## What it adds

1. **Every lift gets a location.** The pin sits on the lift's building (all lifts in one building share it; see question 1). Each pin records where it came from (address lookup, manual, field, import) and whether someone in the office has confirmed it.
2. **Office map** at Register > Map: all lifts on a map of Moldova, grouped into numbered clusters when zoomed out, coloured by state (working, stopped now, pin not confirmed). Filters: state, client, technician, building type (residential or commercial), locality, "pin needs check". Clicking a pin shows the address, client and each lift with its code, status badge and a link to its page, plus "Directions" (opens the phone's or browser's map app).
3. **Pins for 600+ lifts without manual work.** A "Find missing pins" button looks up every building without a pin from its address, in the background. Results land as unconfirmed pins, and the office checks them in the "Needs check" view on the same map: confirm, drag to the right spot, or reject. The register import also takes optional Latitude and Longitude columns, in case Max's real Excel has them.
4. **Elevator page** gets a small map card with its pin and "Set location" (drag or click on the map), or "No location yet".
5. **Field use (phone, Telegram Mini App and installed web app):** "Lifts near me" at `/m/map` shows the technician's own assigned lifts and their own position, sorted by distance. On a lift's phone page, "I'm here: send location" sends the phone's position as a proposal for that building's pin, which the office accepts or rejects.

## Search-first findings (2026-12-14)

| Question | Finding | Choice |
|---|---|---|
| Map library | **MapLibre GL JS** 6.22.0 (BSD-3, vector maps, built-in clustering of GeoJSON points, light and dark styles, ships a CSP-safe build). **Leaflet** 1.9.4 (BSD-2, small, raster tiles only; clustering needs the `leaflet.markercluster` plugin; no dark map without a second tile source). Google Maps, Mapbox GL v2+: keys, billing and licence terms. | **MapLibre GL JS.** Clustering comes built in, so no `supercluster` dependency. Loaded only on map pages (dynamic import), never in the shared bundle. |
| Map tiles (the background map) | Options: (a) **self-hosted Protomaps extract of Moldova** as one `.pmtiles` file in our own bucket, read with HTTP range requests; (b) OpenFreeMap public tiles (free, no key, no service guarantee, staff browsers call a third party); (c) the OpenStreetMap standard tile server (its policy discourages app use, raster only, no dark style); (d) MapTiler, Mapbox, Google (accounts, keys, per-view pricing). | **(a) Self-hosted Moldova extract.** $0 per view, no API key, no third party sees who looks at what, works identically on Railway and any Docker host (ADR-028 portability). It is a single file of tens of megabytes (measured in phase 1; limit 150 MB) in the existing bucket, served through an authenticated app route. Fonts and icons for map labels are self-hosted in `public/map/`. Refreshed by a documented script when streets change (twice a year is plenty). The map style URL is config: phases 1 to 5 run on OpenFreeMap's public tiles so nothing waits on the extract, and the self-hosted file switches on in phase 6 before Gate C. OpenFreeMap stays the one-line fallback. |
| Tile libraries | `pmtiles` 4.5.0 (BSD-3) lets MapLibre read the single file; `@protomaps/basemaps` 5.7.2 (BSD-3) builds the light and dark map styles, which we recolour with our design tokens. | Both, see ADR-071. |
| Address lookup (geocoding) | **Nominatim** (OpenStreetMap's geocoder): free, no key; public server policy is at most 1 request a second, a real User-Agent, attribution, and one-off bulk jobs are fine at that pace. Moldovan house numbers are mapped well in Chișinău and Bălți, less well in villages, so some results will be street-level only. Google's geocoder is paid and its terms forbid showing its results on a non-Google map. | **Nominatim through a `Geocoder` port**, called only from the worker (CLAUDE.md: no external calls inside a request), throttled to 1 request a second. About 600 lifts in perhaps 400 buildings take roughly 7 minutes once. The adapter's URL is configurable, so a self-hosted Nominatim or Photon can replace it later without code changes. Every result is unconfirmed and records its precision (house, street, locality). |
| Phone location in the Telegram Mini App | Yes. Since Bot API 8.0 (November 2024) Mini Apps have `Telegram.WebApp.LocationManager`: `init()`, then `getLocation()` returns latitude, longitude and horizontal accuracy after Telegram asks the user once for permission; `openSettings()` lets them grant it later if they said no. Outside Telegram (installed web app, browser) the standard `navigator.geolocation` does the same over HTTPS. | **LocationManager inside Telegram, `navigator.geolocation` elsewhere**, behind one small `getPhoneLocation()` helper in `m/_field/`. No new dependency. Two things in the code change: the `TelegramWebApp` type in `m/_field/telegram.ts` gains a typed `LocationManager` (checked with `isVersionAtLeast("8.0")` and `isLocationAvailable`), and the security header in `next.config.ts`, which today sends `Permissions-Policy: geolocation=()` and blocks browser location on every page, becomes `geolocation=(self)` (SECURITY.md updated, header test). |
| Tracking | Not wanted and not built. | We store only a **proposed pin** (coordinates, accuracy, who, when) when a technician presses "send location". No background location, no movement history. ADR-018's "scan log on, location off" stays as it is. |

**Cost:** $0. No accounts, no keys, no paid service. Storage of the map file in the Railway bucket costs cents a month.

## Scope

In: pins on buildings; office map with clusters, filters and pin details; bulk address lookup with a review view; manual set and move; field "Lifts near me" and "send location" from the Mini App and the installed app; optional latitude and longitude in the register import; demo seed pins for the demo lifts around Chișinău; ro, ru and en; light and dark map.

Out: route planning or optimisation for technicians' days; live technician positions or tracking; per-entrance or per-lift pins (question 1); maps for projects, installations or sales leads (easy to add on the same component later); offline maps on the phone; a map on the client page (small follow-up once the component exists); location shared as a Telegram message to the bot (M5 bot could accept it later).

## Data model (register schema, one migration)

- `register.building` keeps `lat` and `lon` and gains `location_source` (`geocoded`, `manual`, `field`, `import`), `location_precision` (`house`, `street`, `locality`, `exact`), `location_confirmed_at`, `location_confirmed_by`. Checks: `lat` and `lon` are both set or both null; `lat` within -90..90 and `lon` within -180..180; source is set when coordinates are. The service also warns when a point falls outside Moldova's bounding box.
- New `register.location_proposal`: `building_id`, `elevator_id` (the lift it was sent from), `lat`, `lon`, `accuracy_m`, `source` (`telegram`, `browser`), `proposed_by`, `proposed_at`, `decision` (`accepted`, `rejected`, null while open), `decided_by`, `decided_at`, `note`. One open proposal per building per person. Proposals come only from the field; `proposed_by` is always a person. Address lookup only fills buildings that have no pin, so it never overwrites one.
- Changing a building's address clears its confirmation and marks the pin "needs check". Archived buildings and lifts that aren't `active` stay off the map.
- Indexes: buildings with a pin (partial index on `lat IS NOT NULL`), open proposals by building.
- Every set, move, confirm, accept, reject and bulk run writes an audit row in the same transaction (`register.location.set|confirm|propose|accept|reject`, `register.geocode.run`). "Find missing pins" enqueues its jobs and writes `register.geocode.run` in one transaction; each job runs as the existing worker actor (like `worker:telegram.reminders`) and writes `register.location.set` with source `geocoded`.

## Permissions (SECURITY.md)

| Code | Allows | Default roles |
|---|---|---|
| `register.map.read` | the office map with all lifts (`/register/map`) | admin, management, accounting, servicing, projects, sales, legal, procurement (every office role) |
| `register.location.write` | set, move and confirm pins, accept or reject proposals, run "Find missing pins" | admin, servicing |
| `register.location.propose` | send the phone's location as a proposal for a lift's building | technician, installation, servicing |

Technicians do **not** get `register.map.read`: their map (`/m/map`) shows only lifts assigned to them (`servicing.elevator_assignment`), following Max's rule that technicians see only their assigned lifts. Following OQ-26 (lists show only assigned lifts; scanning any sticker still works), "send location" is offered on any lift page a technician reached by scanning, assigned or not. Global Admin holds all three. Every service function takes `ActorContext` and calls `authorize` first; filters by technician read assignments through `@/modules/servicing`, never a cross-schema join.

## Architecture

- **Register module:** `service/locations.ts` (set, confirm, propose, accept, reject; pure distance and bounds helpers with unit tests), `db/locations.ts`, `queries/map.ts`: `listMapBuildings(ctx, filters)` (needs `register.map.read`; buildings with pins, their lifts, client, type, locality) and `listAssignedMapBuildings(ctx, elevatorIds)` (needs `register.read`; for `/m/map`, fed with the ids the servicing module returns for the signed-in technician). Exported through `@/modules/register`.
- **Servicing module** exports two read functions for the page to combine: open stops for a set of lifts and live assignments (technician filter, field map), both behind `authorize(servicing.read)` and listed in `permission-coverage.test.ts`. "Stopped now" means an open, non-rejected idle period (reported or confirmed). A building's pin is red if any of its lifts is stopped. The page composes them; no module reads another's tables.
- **Geocoder port** (`register/ports.ts`, fake beside it) with a Nominatim adapter in `src/integrations/nominatim/`, wired only by `src/composition/` (module-boundaries rule; ARCHITECTURE 4.2 updated) (`fetch`, User-Agent and contact from env, 1 request a second through a pg-boss singleton queue, 10 s timeout, retries with backoff) and a fake adapter for tests. Job `register.geocode.building` per building; "Find missing pins" enqueues one per building without a pin and shows progress.
- **Tiles route** `GET /api/v1/map/tiles` (phase 6; needs `register.read`, which every role keeps, so technicians' maps work): streams byte ranges of the `.pmtiles` file from the bucket with `Cache-Control: private, max-age=86400`. The browser never needs a bucket URL or a third-party host.
- **UI:** a new `MapView` in `@/ui` (client-only, dynamic import): takes GeoJSON points and a colour per state from design tokens, clusters them, switches light and dark with the theme, shows a pin popup slot, keyboard-reachable zoom controls, and a list alternative for screen readers (the same lifts as a table under the map). A `LocationPicker` variant for drag-to-set, which says "applies to all N lifts at this address" before saving. Both appear in `/ui-preview`. Pin state is shown by colour **and** shape (a stop sign icon for stopped, a dashed outline for an unconfirmed pin on top of the state colour), so colour is never the only signal.
- **States:** map loading (skeleton); no pins at all yet (first run, with "Find missing pins" for those allowed); filters that match nothing; tiles failing to load (message, the list below stays usable); a lookup run with failures (count and "Retry failed"); location denied or unavailable on the phone ("Lifts near me" sorts by code instead of distance and explains how to allow it). Each gets a component test.
- **CSP:** MapLibre runs a web worker; we serve its CSP build's worker file from `'self'` and add `worker-src 'self' blob:` (nonce and `'strict-dynamic'` ignore `'self'` for workers otherwise). `connect-src` and `img-src` don't change because tiles come from our own origin. Covered by `csp.test.ts`.
- **Routes:** `/[locale]/(app)/register/map` (office map, "Needs check" as a toggle there, not a separate menu item); map card on `/register/elevators/[id]`; `/[locale]/m/map` ("Lifts near me"); "I'm here: send location" on the phone lift page.
- **Menu:** Register section, item "Map" right after "Elevators" (Lucide `MapPinned`), shown to holders of `register.map.read`. Field home gets a "Lifts near me" tile.

## Phases

| # | Phase | Done when |
|---|---|---|
| 0 | Gate S: confirm ECC, Max's answers to the questions below, acceptance criteria into ROADMAP | this plan confirmed |
| 1 | Map foundation: `MapView` and `LocationPicker` in `@/ui` with tokens, dark mode and the configurable style URL (OpenFreeMap for now), CSP worker change, `/ui-preview` entry | preview shows Chișinău in light and dark |
| 2 | Data and rules: migration, permissions and role defaults, location services, proposals, address-change rule, audit, Zod schemas, the two servicing read exports; integration tests on real Postgres for every RBAC path, permission-coverage entries | `database-reviewer` clean; tests green |
| 3 | Address lookup: `Geocoder` port, Nominatim and fake adapters, throttled worker job, "Find missing pins" with progress, import columns, demo seed pins | 1 request a second proven by test; demo buildings get pins |
| 4 | Office map: `/register/map` with clusters, colours, filters, pin popup, "Needs check" review (confirm, drag, reject), elevator page map card, menu item, ro/ru/en | e2e for filters and review passes |
| 5 | Field: `/m/map` with assigned lifts and own position, "send location" with Telegram LocationManager and browser geolocation, the `Permissions-Policy` change, accuracy shown, permission-denied and no-signal states | e2e with mocked geolocation passes; Max tries it in Telegram |
| 6 | Self-hosted map: Moldova extract script, file in the bucket, tiles route with range support, style switched to it; OpenFreeMap kept as config fallback | the office map makes no request outside the app and storage origins |
| 7 | Gate C: `verification-loop`, code, security (auth, location data, external integration) and database reviews, all checks, docs, PROGRESS, ECC audit | all mandatory checks pass |

Docs updated in the build PRs: DATABASE (columns, table), SECURITY (permissions, CSP, location data), API (tiles route), ARCHITECTURE (Geocoder port, tiles), UI-COMPONENTS (`MapView`, `LocationPicker`), FRONTEND-ARCHITECTURE (routes, field map), DEPLOYMENT (`GEOCODER_URL`, `GEOCODER_CONTACT`, map file key, refresh script), TESTING, PROGRESS, ROADMAP.

## Risks

- **Address quality.** Lookups of "str. X 12, Chișinău" will often be close but not on the entrance, and villages may only resolve to the village centre. Mitigation: precision is stored and shown, nothing counts as confirmed until the office or a technician on site has checked it, and the "Needs check" view lists the doubtful ones first.
- **Public Nominatim limits.** The public server may block clients that break its policy. Mitigation: one request a second, proper User-Agent, results cached in our own tables so each building is looked up once; the URL can point to a self-hosted geocoder.
- **Phone accuracy indoors.** GPS inside a building or machine room can be off by 50 m or more. Mitigation: the accuracy is shown before sending; above 50 m the app suggests stepping outside; the office still reviews.
- **Bundle size.** MapLibre is about 250 KB gzipped. Mitigation: loaded only on the three map pages.
- **Telegram on old phones.** LocationManager needs a Telegram app from late 2024 or newer. Mitigation: check `isLocationAvailable` and fall back to browser geolocation, else explain.

## Proposed ADR-071

Elevator map: coordinates live on `register.building` (lifts inherit their building's pin) with source, precision and confirmation; MapLibre GL JS with a self-hosted Protomaps extract of Moldova served from our bucket through an authenticated route; new dependencies `maplibre-gl`, `pmtiles`, `@protomaps/basemaps` (all BSD-3); address lookup through a `Geocoder` port with a Nominatim adapter in the worker at 1 request a second; phone location only on request (Telegram LocationManager or browser geolocation) as a proposal the office reviews, with no tracking; new permissions `register.map.read`, `register.location.write`, `register.location.propose`. Note: `docs/DECISIONS.md` has two headings numbered ADR-070 (Files, and styling helpers); this plan takes ADR-071 and leaves the duplicate for the docs owner to renumber.

## Acceptance criteria (for ROADMAP)

1. `/register/map` shows every active lift whose building has a pin, and clusters split as you zoom in. With the demo seed raised to 600 lifts, the time from navigation until the map has finished drawing its pins is under 2 seconds on the dev environment (median of 5 runs, measured once with Playwright outside CI, recorded in PROGRESS).
2. On the office map and the elevator map card, the browser makes no request to any host other than the app's own origin and the configured storage origin (e2e network-log check, origins taken from config).
3. Each filter (state, client, technician, building type, locality, needs check) narrows the pins and the accessible list to exactly the matching lifts (component and e2e tests).
4. A technician sees only lifts assigned to them on `/m/map` and gets "not allowed" on `/register/map`; a user without `register.location.write` can't set, confirm, accept or reject a pin (integration tests on real Postgres, one per permission and role default).
5. "Find missing pins" never sends more than one request a second (unit test on the queue with the fake geocoder), stores precision, leaves every result unconfirmed and never touches a building that already has a pin (integration test). A one-off run against real Nominatim on the dev environment gives a pin to at least 90% of the demo buildings (count recorded in PROGRESS).
6. Set, move, confirm, propose, accept and reject each write exactly one audit row in the same transaction (integration tests).
7. "Send location" from the phone lift page creates a proposal with its accuracy in "Needs check", and accepting it moves the pin (e2e with mocked browser geolocation). Separately, Max signs off that it works in the Telegram Mini App on his phone and in the installed web app.
8. The elevator page shows its pin or "No location yet" with "Set location"; dark and light map both match the design tokens; no axe violations on the three map pages.
9. All quality gates pass (lint, format, typecheck, i18n, SQL check, unit, component, integration, build, e2e), and Max signs off on screenshots.

## Questions for Max (defaults used if not answered)

1. **Pin per building or per lift?** Default: **per building**; all lifts in it share the pin, and the entrance field already tells technicians which door. Alternative: an optional per-lift pin for long blocks with entrances far apart.
2. **Who sees the full map?** Default: **every office role**; technicians and installers see only their assigned lifts.
3. **Field "send location": always reviewed by the office, or applied straight away when the building has no pin yet?** Default: **always reviewed**.
4. **Who confirms pins?** Default: **Admin and the Head of Servicing** (`register.location.write`).
5. **Map tiles:** default **self-hosted map of Moldova** ($0, no third party). Alternative: OpenFreeMap's free public tiles (quicker to set up, no guarantee).
6. **Address lookup:** default **OpenStreetMap's free geocoder once in the background, then office checks**. OK to send building addresses (no client names) to it?
7. **New dependencies** `maplibre-gl`, `pmtiles`, `@protomaps/basemaps` (all free, BSD licence). Default: approve.
8. **Menu:** default **Register > Map**, right after Elevators.
9. **Pin look:** default blue = all lifts working, red with a stop icon = at least one lift stopped now, dashed outline = pin not confirmed yet.
10. **When to build:** default **right after you confirm**, on its own branch; it touches the register, servicing reads and field pages, not Phase 5 or M9 code. About 7 phases.
