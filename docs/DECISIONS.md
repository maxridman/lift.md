# Decisions

*Owner of: why the system is built the way it is (ADRs), what was rejected, and every decision still open. Other documents link here instead of repeating rationale. Append-oriented: to change a decision, add a new ADR that supersedes the old one and mark the old one `Superseded by ADR-0NN`; never rewrite history silently.*

Status values: **Accepted** (decided by Max), **Proposed** (designed, awaiting Max's approval of this documentation set), **Pending** (blocked on an open question below), **Superseded**.

## ADR index

| ADR | Decision | Status |
|---|---|---|
| [001](#adr-001) | Custom TypeScript modular monolith (Next.js 16 + PostgreSQL 17) | Accepted (Max, 2026-12-11) |
| [002](#adr-002) | One Postgres schema per module; access only through public module APIs | Proposed |
| [003](#adr-003) | Money as `bigint` bani, rates in basis points, per-line rounding | Proposed |
| [004](#adr-004) | VAT treatment as dated data keyed by building type and line kind | Proposed |
| [005](#adr-005) | Pure, versioned billing engine; immutable statement versions | Proposed |
| [006](#adr-006) | Idle-fee policy per contract, default pro-rata by calendar day | Accepted (Max, 2026-12-11; was OQ-02) |
| [007](#adr-007) | Payments allocated to the logical statement; payment status separate from fiscal status | Proposed |
| [008](#adr-008) | Transactional outbox relayed into pg-boss; no Redis or broker | Proposed |
| [009](#adr-009) | e-Factura via SOAP as unsigned drafts; reconcile before retry | Proposed (details OQ-01, OQ-04) |
| [010](#adr-010) | BankFeed port; statement-file import is the default adapter | Proposed |
| [011](#adr-011) | Better Auth + own role/override tables + one `can()`; TOTP for privileged roles (deferred by ADR-036) | Proposed |
| [012](#adr-012) | No Postgres RLS; authorization in the service layer | Proposed |
| [013](#adr-013) | Gotenberg (HTML to PDF) for statements | Proposed |
| [014](#adr-014) | Docker Compose on one EU VPS, pgBackRest off-site, staging VPS | Superseded in part by ADR-028 (provider and location) |
| [015](#adr-015) | Telegram intake via webhook + inbox; STT and LLM behind ports; human confirmation | Proposed (M5) |
| [016](#adr-016) | RSC for reads, server actions for mutations, `/api/v1` for paging/files/webhooks; RFC 9457 errors | Proposed |
| [017](#adr-017) | Fees and part prices stored net of VAT | Pending (OQ-03) |
| [018](#adr-018) | Per-elevator QR stickers with opaque rotatable tokens; staff login required | Accepted (Max, 2026-12-11; details were OQ-18) |
| [019](#adr-019) | UI component base: TailAdmin free (MIT) | Accepted (Max, 2026-12-11) |
| [020](#adr-020) | Documentation roles and ECC working-file layout | Proposed |
| [021](#adr-021) | Money is `bigint` in TypeScript; `number` only at the JSON edge | Proposed |
| [022](#adr-022) | Browser uploads go straight to object storage with presigned PUT | Proposed (M2) |
| [023](#adr-023) | File verification before download; virus scanning from M5 | Proposed |
| [024](#adr-024) | Auth emails through the outbox; offline breached-password list | Proposed (M1) |
| [025](#adr-025) | Billing period locks at close, not at approval | Proposed |
| [026](#adr-026) | Interface languages `ro` (default), `ru`, `en`; Moldovan formats in all three | Accepted (Max, 2026-12-11) |
| [027](#adr-027) | M0 Foundation and UI (Phases 1 to 3, ending with Max's visual approval) before any business milestone | Accepted (Max, 2026-12-11) |
| [028](#adr-028) | Provider-neutral Docker deployment; hosting chosen in Phase 5 after the data-residency check | Accepted (Max, 2026-12-11); amended by ADR-051 (Railway dev environment) |
| [029](#adr-029) | Libraries around TailAdmin: Lucide, self-hosted Inter Variable, next-themes, flatpickr, Recharts behind one chart wrapper | Accepted (Max, 2026-12-11; charts were OQ-31) |
| [030](#adr-030) | Dev-only `/ui-preview` with mock data, kept out of production builds | Proposed |
| [031](#adr-031) | Branding: neutral palette, accent `#0466C8`, temporary text logo, all identity settings centralized | Accepted (Max, 2026-12-11; was OQ-30); colours superseded by ADR-035 |
| [032](#adr-032) | dnd-kit for every drag-and-drop and sortable interface | Accepted (Max, 2026-12-11; was OQ-28) |
| [033](#adr-033) | Hosting is selected before the M2 parallel run; development stays local until then | Accepted (Max, 2026-12-11; was OQ-29); amended by ADR-051 |
| [034](#adr-034) | M0 implementation choices: TanStack Table v9 API, Base UI primitives, preview-only message files, static security headers before the nonce CSP | Proposed (M0 build, 2026-12-11) |
| [035](#adr-035) | Brand colours: Lift Yellow `#FFC20E`, Lift Black `#0B0B0C`, warm greys; branded dark theme | Accepted (Max, 2026-12-11); colours superseded by ADR-050, Space Grotesk headings kept |
| [036](#adr-036) | No 2FA in the first version; TOTP deferred | Accepted (Max, 2026-12-11); amends ADR-011 |
| [037](#adr-037) | Max's answers to the open questions (logins, data, QR domain, billing, bank, salaries, MSign, maintenance) | Accepted (Max, 2026-12-11) |
| [038](#adr-038) | RustFS replaces MinIO for local object storage; production storage chosen in Phase 5 | Accepted (developer, 2026-12-11, OQ-13 default) |
| [039](#adr-039) | Outbox jobs get deterministic ids; auth email is at least once | Accepted (M1 phase 4, 2026-12-12) |
| [040](#adr-040) | Own session policy (role lifetimes, idle limit, sliding) on top of Better Auth; per-account login limit | Accepted (M1 phase 5, 2026-12-12) |
| [046](#adr-046) | Company directory from the ASP state register, its own milestone after Phase 5; search in Postgres | Accepted (Max, 2026-12-12); moved out of M1 the same day; amended by ADR-062 (built now) |
| [047](#adr-047) | Register import: upload by server action, dry run and commit in the worker, in-memory XLSX read behind a zip pre-check | Accepted (M1 phase 10, within the confirmed M1 plan) |
| [048](#adr-048) | QR stickers: route handler for `/e/{token}`, scan log in servicing, label sheet 24 per A4 (70 x 37 mm) rendered by Gotenberg in the request | Accepted (M1 phase 11; sticker size open for Max) |
| [049](#adr-049) | One e-Factura invoice per client and month over its contracts' statements (`billing.invoice`); M2 plan defaults confirmed | Accepted (Max, 2026-12-12) |
| [050](#adr-050) | Brand colours v3: Grey & Blue (Lift Blue `#1F4FB8`, steel and concrete greys, industrial-grey dark theme); supersedes ADR-035's colours | Accepted (Max, 2026-12-12) |
| [051](#adr-051) | Railway hosts the dev/demo environment at `crm.lift.md` (EU West, Amsterdam), demo data only; production hosting still follows the data-residency check | Accepted (Max, 2026-12-12); amends ADR-028 and ADR-033 |
| [052](#adr-052) | Statement approval, gapless numbering, invoice rebuild and Forma 2 PDFs; company details in the database | Accepted (within the M2 plan, Max 2026-12-12) |
| [053](#adr-053) | Closing, reopening and correcting a month; in-app notifications by template and permission | Accepted (within the M2 plan, Max 2026-12-12) |
| [054](#adr-054) | Issuing invoices and sending them to e-Factura (own SOAP client, one upload per invoice version, search before any retry) or exporting XML | Accepted (within the M2 plan, Max 2026-12-12); SFS details still verified at the spike (OQ-04) |
| [062](#adr-062) | Company directory built now on the platform (amends ADR-046's "after Phase 5"); search by index-bounded prefix and GiST KNN scans, ranked in TypeScript | Accepted (Max, 2026-12-13, "Company directory finalize") |

---

### ADR-001
**Custom TypeScript modular monolith.** Next.js 16 App Router, PostgreSQL 17, Drizzle, Better Auth, pg-boss, one repository, one deployable plus a worker.
- **Why:** the hard parts (elevator register, idle-period billing, Moldovan e-Factura, Telegram intake) are custom in any option; one language for UI, services, jobs and bot; small team.
- **Rejected:** Odoo (no Moldovan localization or e-Factura connector, Enterprise licence for field service, upgrades break custom modules); ERPNext/Frappe (no Moldova localization, would duplicate 1C, generic UI); 1C extension (not a web platform for 8 departments); SaaS field-service tools (US billing, no RO/RU, no e-Factura); Python/Django (credible, but Max chose TypeScript); microservices (overhead at up to ~50 users).
- **Source:** [stack research](../.claude/prds/lift-md-stack-research.md) sections 2, 3, 6.

### ADR-002
**Schema per module, public APIs only.** Each module owns a Postgres schema; other modules import only `@/modules/<m>` (its `index.ts`). Cross-schema foreign keys are allowed, cross-schema joins are not, except `v_public_*` views for reporting. Enforced by `eslint-plugin-boundaries` and a CI check.
- **Why:** lets milestones 3 to 8 be added without touching billing internals; keeps a later split possible.
- **Rejected:** one shared schema (boundaries erode); separate databases (no transactions across modules).

### ADR-003
**Integer money.** `bigint` bani, `_bani` suffix, rates as basis points, half-away-from-zero rounding per line with `bigint` arithmetic, totals are sums of lines and never re-rounded.
- **Why:** a statement must be reproducible to the ban.
- **Rejected:** decimals in JS (float conversion risk); floats; per-rate subtotal rounding (kept as a future engine version if SFS validation requires it, OQ-04).

### ADR-004
**VAT as dated data.** `billing.vat_rule` keyed by building type and line kind with an effective date range, edited by accounting.
- **Why:** residential is VAT-exempt and commercial is not; a law change must not need a deploy (PRD risk).
- **Rejected:** VAT rates in code; automatic tracking of legislation (OQ-08).

### ADR-005
**Pure billing engine, immutable versions.** `computeStatement(input)` has no I/O, carries an `engineVersion`, and each persisted version stores a snapshot, input hash and per-line calculation. Approved versions never change; corrections are new versions.
- **Why:** auditability, golden tests, safe regeneration of drafts.
- **Rejected:** editing statements in place; computing at read time.

### ADR-006
**Idle-fee policy per contract.** Enum `pro_rata_calendar_days` (default), `fixed_per_idle_day`, `waive_if_idle_at_least`, `no_adjustment`. The idle adjustment is folded into the fee line (no negative lines); the breakdown is printed on the PDF.
- **Accepted by Max on 2026-12-11 (was OQ-02):** the default is `pro_rata_calendar_days`, configurable per contract; the Head of Servicing confirms idle periods before they affect a fee, and accounting sees the adjustment in the billing review.

### ADR-007
**Payments against the logical statement.** Allocations point to `billing.statement`, not a version, so corrections don't orphan payments. Payment status (`unpaid`, `partial`, `paid`, derived `overdue`) is separate from the fiscal lifecycle.

### ADR-008
**Outbox into pg-boss.** Services write an outbox row in the same transaction; the worker relays to pg-boss queues. Consumers are idempotent via `processed_event`.
- **Why:** no external call inside a user request; no duplicate fiscal invoices; no Redis to run.
- **Rejected:** BullMQ + Redis; calling integrations directly from server actions.

### ADR-009
**e-Factura as unsigned drafts over SOAP.** The worker posts drafts (`PostInvoicesWithAttachment`), the accountant signs in the e-Factura web UI. Before retrying an unknown outcome, the adapter searches by supplier reference.
- **Why:** e-Factura is mandatory for B2B since 1 Oct 2026; Max decided invoices stay there; signing stays with the accountant.
- **Open:** whether "fisc.md" is the same system (OQ-01); test environment, numbering, correction procedure, rate limits (OQ-04). Fallback: XLSX/XML export for manual upload.

### ADR-010
**BankFeed port, file import first.** Matching works only on normalized `bank.bank_transaction` rows. The default adapter imports FinComBank statement files (XLS/CSV/1C exchange); a Berlin Group adapter (Salt Edge Priora or a licensed aggregator) is optional.
- **Why:** FinComBank's PSD2 API via Salt Edge is for licensed TPPs and lists retail accounts only (`fincombank_retail`), so lift.md likely can't call it directly.
- **Rejected:** building M3 on the API before access is confirmed (OQ-05).

### ADR-011
**Better Auth with own permission tables.** Email + password, no public sign-up, TOTP required for `admin`, `accounting`, `management`. Role = department; per-user grants and revokes with reason and expiry; revoke wins.
- **Rejected:** Auth.js (weak RBAC), Keycloak (overkill), Clerk (SaaS, data abroad), CASL (not needed yet).

### ADR-012
**No Postgres RLS.** One application role; authorization in services with scoped query helpers (technician-only views from M4/M5).
- **Why:** simpler to reason about and test for an organisation of up to ~50 users.

### ADR-013
**Gotenberg for PDFs.** HTML/CSS templates rendered by a Chromium container, Noto Sans for Romanian diacritics and Cyrillic.
- **Why:** reproduces accountants' existing statement layout.
- **Rejected:** @react-pdf/renderer (layout fidelity), Typst (extra template language).

### ADR-014
**One EU VPS with Docker Compose.** Caddy, app, worker, migrate, Postgres, pgBackRest, MinIO, Gotenberg; staging on a second small VPS; RPO 5 minutes, RTO 4 hours.
- **Rejected:** Kubernetes; Vercel + Neon (data and ops spread across vendors, harder SFS IP whitelisting).
- **Open:** provider and domain (OQ-21); Moldovan hosting only if legal review requires it (OQ-10).
- **Superseded in part by [ADR-028](#adr-028) (2026-12-11):** the provider, the "EU" location and the Caddy-only edge are no longer fixed. Compose, the service split, pgBackRest and the RPO/RTO targets stand.

### ADR-015
**Telegram intake (M5).** The webhook stores updates in an inbox table and returns immediately; media, STT (ElevenLabs Scribe first) and LLM structuring (Claude, Zod-validated) run in the worker; every suggestion needs a human click.

### ADR-016
**Request mechanisms.** Server components read through module queries; server actions mutate; `/api/v1` route handlers serve client paging, files, exports, webhooks and future integrations; errors are RFC 9457 problem+json with stable `code` values. A few `POST` routes also mutate (uploads, the mobile offline retry queue, imports, payments for future integration clients); they call the same service functions as the actions ([API.md](API.md)).

### ADR-017
**Net prices.** Monthly fees and spare-part prices are stored net of VAT. **Pending** confirmation from the accountant (OQ-03).

### ADR-018
**QR stickers.** URL `https://qr.lift.md/e/{token}` (domain amended by [ADR-037](#adr-037); was `ops.lift.md`) with an 80-bit opaque token per elevator, rotatable; a scan needs a staff session; records from a scan pass the same confirmation steps as office entries; uploads go straight to object storage with presigned URLs. Design: [ARCHITECTURE.md](ARCHITECTURE.md) section 6.
- **Details accepted by Max on 2026-12-11 (was OQ-18):** staff-only scanning (an unauthenticated scan sees only lift.md's phone number); technicians and installers get accounts from M1, with a 30-day sliding session for field roles; uploads capped at 20 MB for photos and PDFs and 200 MB for video; the scan log is on and location is off; stickers go in the cabin or machine room. Sticker material and who prints them are settled at print time; the login identifier for field staff stays OQ-25.

### ADR-019
**UI component base: TailAdmin free (MIT). Accepted by Max on 2026-12-11 (was OQ-19).** Both options considered sit on the same base (Tailwind CSS 4, TanStack Table v9, react-hook-form + Zod, next-intl), so the rest of the architecture does not change.
- **Option A, TailAdmin free for Next.js** (v2.5.2 of 17 Nov 2026, MIT, Next 16, React 19, primitives from `@base-ui/react`). Ready admin shell: sidebar, header, auth pages, tables, forms, dark mode, i18n. Costs: it is a template copied once, not a library you upgrade; it pulls in packages lift.md doesn't need (ApexCharts, FullCalendar, Swiper, vector maps) that must be pruned; the larger component set is in the paid Pro version.
- **Option B, shadcn/ui** (what the architecture first assumed). Components added one at a time by CLI; larger ecosystem; no ready dashboard look, so the shell is built by hand.
- **Recommendation:** TailAdmin free as the visual base and layout shell, vendored into `src/ui/` and pruned, without Pro. Either way, feature code imports only from `src/ui/`, so the choice stays reversible. [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) holds for both.
- **Amended by [ADR-029](#adr-029) (2026-12-11):** icons, font, theme, date-picker and chart libraries around the template.

### ADR-020
**Documentation roles.** Each fact has one owner: `CLAUDE.md` and `.claude/rules/` (rules); `docs/ARCHITECTURE.md` (map); `docs/ROADMAP.md` and `docs/PROGRESS.md` (plan and status); this file (history and open decisions); DATABASE, API, SECURITY, DESIGN-SYSTEM and TESTING own their detail. ECC working files live in `.claude/prds/` (requirements and research), `.claude/plans/` (one plan per milestone from `/plan`) and `.claude/rules/` (path-scoped rules Claude Code loads automatically).
- **Rejected:** one large architecture file (the previous 1,700-line version, now split); a `docs/adr/` folder with one file per ADR (too much ceremony for this team size).
- **Amended 2026-12-11 (Max's final development instructions):** three owners added: `docs/UI-COMPONENTS.md` (component registry), `docs/FRONTEND-ARCHITECTURE.md` (frontend layers, routes, forms, i18n, preferences, dev-only surfaces) and `docs/DEPLOYMENT.md` (environments, services, secrets, backups, CI/CD, hosting selection). They take over DESIGN-SYSTEM's component catalogue and frontend standards and ARCHITECTURE's deployment section. SECURITY, TESTING and PROGRESS stay although Max's list omits them, because he asked to preserve existing docs.


### ADR-021
**Money typing in TypeScript.** Money is `bigint` everywhere in the domain, services and engine (Drizzle `bigint({ mode: 'bigint' })`, SQL aggregates cast to `bigint`). It becomes a JSON `number` only at the HTTP/action edge, through `platform/money`, which throws if the value isn't a safe integer.
- **Why:** one type end to end removes a whole class of conversion bugs; amounts here are far below 2^53 bani, so JSON numbers are safe.
- **Rejected:** `number` in storage and `bigint` in the engine (two types for one concept); strings in JSON (awkward for the UI).

### ADR-022
**Direct-to-storage uploads.** The browser asks the app for a presigned PUT URL (15 minutes, fixed size and content type), uploads to `files.ops.lift.md`, then calls `complete`. Caddy passes only GET and PUT requests that carry a presigned signature; MinIO CORS allows PUT from the app origin; the CSP allows `connect-src` and `media-src` for the files host.
- **Why:** 200 MB videos must not pass through the Next.js process.
- **Rejected:** proxying uploads through the app (memory and timeouts on a small VPS).
- **Amended 2026-12-12 (M2 phase 3, built):** no separate files host yet: the browser reaches the storage at `S3_PUBLIC_ENDPOINT` (locally `http://localhost:9000`); the production host is chosen in Phase 5 and must be a different registrable domain from the app, so cookies are never shared. The bucket's CORS rules (set by the app on first use) allow PUT and GET from `APP_URL` only. The browser writes under `incoming/…`; the worker copies the object to its final key, which no presigned URL can write, and checks that copy (size, SHA-256 the browser declared, magic bytes), so the bytes can't be swapped after the check. A file's check is queued once; at most 30 files wait per user; a pending file older than an hour is rejected and its bytes deleted. The storage's own checksum enforcement was tried on RustFS 1.0.7 and does not hold for presigned PUTs, so the app checks the hash itself. Downloads are a 302 from `GET /api/v1/files/{id}` to a 10-minute presigned GET.

### ADR-023
**File verification and scanning.** Every file has `upload_status` (`pending`, `verified`, `rejected`) and `scan_status`. A file is downloadable when it is verified (size, SHA-256, magic bytes) and its scan status is `clean`, or `skipped` before ClamAV exists (M1 to M4). From M5, ClamAV scans every new file and existing ones are rescanned once.
- **Why:** QR uploads start in M2 but ClamAV is sized for M5 (about 1.5 GB RAM); staff-only uploads of photos and videos are low risk, and magic-byte checks block disguised executables.
- **Rejected:** blocking downloads until M5; adding ClamAV in M1 (cost and RAM for little gain). Max can move ClamAV earlier.

### ADR-024
**Auth emails without external calls in the request.** Set-password and reset emails are written to `notifications.delivery` with the token encrypted (AES-GCM, wiped after sending) and sent by the worker through the outbox. Password checks use an offline breached-password list in the image.
- **Why:** keeps the rule "no external calls inside a request" (ADR-008) for login and user creation.
- **Rejected:** Better Auth's direct `sendEmail` callback and the `haveIBeenPwned` plugin, both of which call out during the request.

### ADR-025
**Period lock at close.** Servicing records dated in month `M` can be edited until `M` is closed. If a record changes after its statement was approved, billing marks the statement `inputs_stale` and notifies accounting, who issues a correction. After close, edits are refused until someone with `billing.period.reopen` reopens the month.
- **Why:** servicing often learns about idle days late; locking at approval would force a reopen for every late report.
- **Rejected:** locking at first approval (blocks servicing during the review week).

### ADR-026
**Interface languages: `ro` (default), `ru` and `en`. Accepted by Max on 2026-12-11 (was OQ-09).** Every user-facing string lives in `messages/{ro,ru,en}.json`; CI fails on a missing key in any locale. All three use Moldovan conventions: `dd.MM.yyyy`, 24-hour time, `1 234,56 lei`, timezone `Europe/Chisinau`. Generated documents (statements, e-Factura) stay in `ro` or `ru` per client; there are no English statements. Details: [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#5-internationalization).
- **Why:** Max's final instructions list English; adding it from the first screen costs one message file, while retrofitting costs a sweep of every page.
- **Rejected:** US or UK formats in the English UI (two formats for one company's data).

### ADR-027
**Foundation and UI before business modules. Accepted by Max on 2026-12-11.** A milestone **M0 Foundation and UI** comes before M1 and holds Max's Phases 1 to 3: project foundation, UI foundation (tokens, typography, app shell, primitives, DataTable and CRUD patterns, i18n, `/ui-preview`) and visual approval of representative screens built with mock data. No business module starts until Max approves the UI foundation in writing. M1 to M8 keep their PRD meaning. Plan: [`.claude/plans/m0-foundation-ui.plan.md`](../.claude/plans/m0-foundation-ui.plan.md).
- **Why:** every module reuses the shell, tables and forms; approving the look once avoids reworking every screen later.
- **Supersedes:** the earlier choice to fold the foundation into M1 with no separate M0 (2026-12-11, delete-zone in [PROGRESS.md](PROGRESS.md)).

### ADR-028
**Provider-neutral deployment. Accepted by Max on 2026-12-11; supersedes [ADR-014](#adr-014) in part.** Docker images under Docker Compose on a standard Linux VPS; separate app, worker, migrate and database services; S3-compatible storage with presigned uploads; no Vercel or Cloudflare Workers runtime features and no provider-specific dependency without approval; compatible with GitHub Actions over SSH and with Coolify. Cloudflare may be added later for DNS, CDN, TLS, WAF and R2. The provider, location and deployment platform are chosen in Phase 5, after the data-residency check (OQ-10); nothing is bought before Max approves. Until then, CI builds the image and no environment is hosted, which answers OQ-27. Details: [DEPLOYMENT.md](DEPLOYMENT.md).
- **Why:** keeps hosting reversible and lets the legal answer decide between a Moldovan and an EU data centre.
- **Rejected:** fixing Hetzner EU now (ADR-014's default) before the legal check.

### ADR-029
**Libraries around TailAdmin.** Accepted by Max on 2026-12-11 (Lucide, Inter Variable, light and dark, TanStack Table, react-hook-form, Zod and Playwright are in his instructions; charts answered OQ-31).
- **Icons: Lucide** (`lucide-react`) through one `Icon` component; TailAdmin's SVG icons and its `@svgr/webpack` loader are removed (the loader does not fit Turbopack, Next 16's default bundler).
- **Font: Inter Variable** self-hosted from `@fontsource-variable/inter` (OFL 1.1, `opsz` and `wght` axes, Latin, Latin Extended, Cyrillic and Cyrillic Extended); Outfit is removed. Headings add Space Grotesk 700 from `@fontsource/space-grotesk` ([ADR-035](#adr-035) v2).
- **Theme: `next-themes`** for light, dark and system without a flash; replaces TailAdmin's theme context.
- **Date picker:** TailAdmin's flatpickr picker with `ro` and `ru` locales, because the native date input ignores `dd.MM.yyyy`; it must pass the keyboard and screen-reader checks in Phase 2, otherwise it is replaced through the same `DateInput` API.
- **Charts:** one `Chart` wrapper; only its adapter file imports the library. Max asked to reuse TailAdmin's chart components (ApexCharts), but ApexCharts is free only for organisations under USD 2 million in annual revenue or funding (licence of v8.10, checked 2026-12-11). **Decided by Max (2026-12-11, was OQ-31): Recharts (MIT) regardless of company revenue**, to avoid revenue-based licensing. TailAdmin's chart look is reproduced in the wrapper using the design tokens; ApexCharts is removed with the demo pages.
- **Rejected:** keeping TailAdmin's own icons (no consistent set, needs SVGR); `next/font/google` (fetches from Google at build time); ApexCharts (revenue-based licence).

### ADR-030
**Dev-only UI preview.** `/ui-preview` (component showcase) and `/ui-preview/screens/*` (Phase 3 screens) render real `@/ui` components with hand-written mock data from `src/dev/preview/`. They exist only when `ENABLE_UI_PREVIEW=1`: preview pages use the `page.preview.tsx` extension added to `pageExtensions` only then, the layout calls `notFound()` otherwise, lint forbids imports of `src/dev/` from real code, and CI fails if a production build contains preview routes or the mock-data marker. Details: [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#8-dev-only-surfaces).
- **Why:** Max wants a visual reference kept in sync with the real components and screens to approve before modules exist, but never mock data or preview pages in production.
- **Rejected:** Storybook (a second build and another tool to maintain for a small team); preview pages guarded only by an environment check at runtime.

### ADR-031
**Branding. Accepted by Max on 2026-12-11 (was OQ-30).** *The accent colour is superseded by [ADR-035](#adr-035); the centralized identity files and the temporary text logo still apply.* A premium neutral palette with one accent, `#0466C8`, and a temporary text logo "lift.md". Every identity setting (accent colour scale, logo component and assets, product name, favicon) lives in one place: brand tokens in `src/ui/theme/brand.css` and `src/ui/brand/` (`BrandLogo`, favicon, app name). Replacing the branding later changes only those files. Max will provide the final logo and identity later; this does not block development. Token values: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#21-colour).

### ADR-032
**Drag and drop: dnd-kit. Accepted by Max on 2026-12-11 (was OQ-28).** `@dnd-kit` is used for Kanban boards, project management and every other sortable interface, with mouse, touch and keyboard sensors and screen-reader announcements. TailAdmin's `react-dnd` is removed.
- **Rejected:** `react-dnd` (no keyboard support, so it fails WCAG 2.2 AA).

### ADR-033
**Hosting timing. Accepted by Max on 2026-12-11 (was OQ-29); extends [ADR-028](#adr-028).** Development continues locally with Docker Compose, and the application is prepared for automated deployment. The VPS provider is selected before the M2 parallel run, leaving time to deploy and verify staging; nothing is selected or bought before then, and nothing waits for it.
- **Amended by [ADR-051](#adr-051) (2026-12-12):** at Max's request a dev/demo environment runs on Railway at `crm.lift.md` before the VPS choice; production hosting is still chosen as described here.


### ADR-034
**M0 implementation choices.** Proposed during the M0 build (2026-12-11); none changes a requirement or adds a dependency beyond [ADR-029](#adr-029).
- **TanStack Table v9.** The current major has a new API (`useTable` with `tableFeatures({ columnVisibilityFeature, rowSelectionFeature })`); `DataTable` is written against it, so no v8 compatibility layer is kept. Only `src/ui/data/data-table/` imports it.
- **Base UI primitives.** TailAdmin's free React components are built on `@base-ui/react`; the copied primitives keep it rather than adding Radix.
- **Preview-only messages.** Strings used only by `/ui-preview` live in `messages/preview/*.json` and are merged by the preview layout, so the production message bundle carries none of them; `assert-no-preview` fails the build if one appears ([ADR-030](#adr-030)).
- **Security headers in two steps.** Static headers (`nosniff`, `Referrer-Policy`, `X-Frame-Options`, HSTS, `Permissions-Policy`, a CSP limited to `frame-ancestors`, `base-uri`, `form-action` and `object-src`) are sent from `next.config.ts` on every route since M0; the nonce-based script CSP joins with authentication in M1 ([SECURITY.md](SECURITY.md#7-security-controls)).
- **Rejected:** a nonce CSP in M0 (no user data or auth yet, and it forces dynamic rendering of every page before there is a reason); keeping preview strings in the main message files (shipped dev-only text to every client).


### ADR-035
*Colours superseded by [ADR-050](#adr-050) on 2026-12-12; the Space Grotesk headings, the `dark` chrome scope and the outlined chart fills stay.*

**Brand colours: yellow and black. Accepted by Max on 2026-12-11; supersedes the accent colour of [ADR-031](#adr-031).** The blue accent `#0466C8` and Tailwind's cool greys are replaced by **Lift Yellow `#FFC20E`**, **Lift Black `#0B0B0C`** and warm greys, in both themes. Light stays calm and mostly neutral: black is the accent for text, links and focus, yellow is the primary button fill and the selected-item highlight. Dark becomes the branded look: yellow accent on black and graphite. Nothing on yellow is white; yellow is never text on a light surface. All values, rules and contrast ratios: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#21-colour). The logo stays the temporary text logo until Max picks the final mark.
- **Why:** match the company's identity; yellow fails as text on white (1.6:1), so it is used as a fill, with black for text.
- **Chart series:** light starts with graphite `#2A2C31`, dark with Lift Yellow; the freed blue replaces amber, which sat too close to yellow. The palette validator flags graphite (reads as grey), a purple and blue pair for deuteranopia in light, and yellow's lightness in dark. A passing light order (`#0466C8`, `#C27C00`, `#0D9488`, `#7C3AED`, `#DB2777`) is proposed and waits for Max. *(Superseded by v2 below.)*
- **v2: strong contrast, dark chrome, display font (Max, 2026-12-11, plan `.claude/plans/m0-brand-colours-v2.plan.md`).** After the v1 screenshots read as "all white and black", the look follows the brand book's "In use" page: the sidebar, top bar and phone navigation are black in both themes (a `dark` scope on the chrome); the active nav item, avatar, `primary` badge and the active tab bar are solid yellow with black content; the light page is warm grey `#E9E7E0` with white cards; borders and control outlines are darker (`border` `#C9C5B9`, `border-strong` `#8A8B8D`, 3.4:1); `info` becomes neutral steel instead of blue; charts use only black, yellow, greys and brown with a 1 px black `chart-stroke` on every fill (no teal, blue, violet or pink). Headings and KPI values use **Space Grotesk 700** (`@fontsource/space-grotesk`, OFL 1.1, dependency approved by Max in the plan), with Inter 700 for Russian because Space Grotesk has no Cyrillic. Dark `chart-3` moved to `#77756F` and dark `chart-5` to `#66686E` after the palette check; the yellow tab bar gets a 2 px `primary` underline and lines a black casing to stay at 3:1. Values and contrast: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#21-colour).
- **Defaults kept while open:** the dark `warning` stays `#FBBF24`, almost the same as Lift Yellow; statuses keep their icon and label so they are not read by colour alone. The default theme stays `light`.
- **Rejected:** yellow text or links on white (fails WCAG); white labels on yellow buttons (1.6:1).

---

### ADR-036
**No 2FA in the first version. Accepted by Max on 2026-12-11 ("i dont need for first version 2FA"); amends [ADR-011](#adr-011).** M1 ships email and password login only: no TOTP, no backup codes, no forced 2FA setup and no "2FA within 15 minutes" step-up for sensitive grants. A sensitive grant still needs a reason, an optional expiry and an audit row. Everything else from ADR-011 stays: admin-created accounts, no public sign-up, per-role session lengths (including the 12-hour idle timeout for `admin`, `accounting` and `management`), login rate limiting and immediate deactivation.
- **Why:** the first version runs on Max's own computer for testing (local Docker, ADR-028), and 2FA adds setup steps that slow the first trials.
- **Later:** TOTP for `admin`, `accounting` and `management` is added before the platform is reachable from outside Max's computer (Phase 5 hosting), unless Max decides otherwise then. The `role.requires_2fa` column stays in the schema, set to `false`, so turning it on is a data change plus the Better Auth two-factor plugin.

### ADR-037
**Max's answers to the open questions, 2026-12-11** (verbatim answers in the M1 thread). Each item replaces the default of the open question named.
- **Field staff login (OQ-25):** staff log in with their corporate email **or** their phone number, plus a password. No SMS is sent in the first version; a set-password link goes by email or is handed over by the admin.
- **Today's data (OQ-07):** an Excel list of clients and elevators, plus one Word file per company with its statements of works. The register import reads the Excel list; the Word files are layout references for statements.
- **QR domain (OQ-21):** stickers print `https://qr.lift.md/e/{token}` (configured by env; the app domain is chosen separately at hosting). Supersedes `ops.lift.md` for QR URLs in ADR-018.
- **Email (OQ-20):** Gmail is used today; the sending service is recommended at hosting time. Mailpit locally until then.
- **e-Factura (OQ-01):** the platform sends drafts through the SFS e-Factura API; accounting connects its API account in a settings form (credentials stored encrypted, SECURITY section 4). Setup per SFS (notice of 2 Nov 2026, link from Max): old API accounts were deactivated on 30 Oct 2026; an e-Factura Administrator creates a new one in SIA e-Factura under Setări → Utilizatorii companiei → Creează un utilizator API, and those credentials go into the platform's settings form. The semi-automated integration guide (34 pages, from Max; kept in the private project files under `research/efactura/`) gives: a WCF **SOAP** service (`basicHttpBinding`, `TransportWithMessageCredential`, i.e. HTTPS with a WS-Security username and password on every call), **test endpoint `https://api-test.fisc.md/Service.svc`**, contract `E_FacturaService.IService`; the API user is created by a user with the Manager (Director) role; 15 methods, of which the platform needs `PostInvoices` (unsigned XML, `ActorRole` 1 = supplier, `InvoicesXmlStatus` 0 = unsigned, our own `RequestId` for idempotency), `PostInvoicesWithAttachment` (the same plus one PDF up to 10 MB, so the statement of works can travel with its invoice), `CheckInvoicesStatus` and `GetInvoicesBySeriaNumber` (series and number are assigned by e-Factura; statuses include signed by supplier, cancelled, signed by buyer), `GetRejectedInvoices` and `GetInvoicesQRcodes`; an invoice row carries code, name, unit, quantity, unit price without VAT, VAT rate and totals, and `AdditionalInformation/id` holds our own reference. Signing, cancelling and rejecting stay manual in the e-Factura web interface. The platform connects **directly to SFS**; the paid Intelectsoft ISEFacturaAPI gateway (REST, efactura.eservicii.md) was considered and not chosen, since lift.md does not use Intelectsoft products (Max, 2026-12-11); it could become a second `EFacturaGateway` adapter later. Remaining details stay in OQ-04.
- **VAT (narrows OQ-03):** monthly service fees for residential buildings are VAT-free; for commercial buildings VAT is added.
- **Mixed-use buildings (OQ-11):** one type per building; split into two records if ever needed (they practically do not exist).
- **Invoice and statements (OQ-12):** one invoice per client per month covering all its elevators, and one statement of works per contract per month with a row per elevator (Max: "One statement can contain several lifts"). New installations are separate contracts with their own invoices.
- **Idle and fees (OQ-17, ADR-006):** under an active annual maintenance contract every elevator is operational all month by default and the fee is fixed. The servicing department records a stationary period with its reason; only then is the fee reduced. Accounting sees the list and generates all statements of works for service fees automatically.
- **Bank (OQ-05):** build against the FinComBank / Salt Edge sandbox Max shared, plus manual bank statement import.
- **Project payments (context for OQ-16):** project payment milestones, amounts and frequency are decided by the administration manager.
- **Sequencing (OQ-16), 2026-12-12:** Max confirmed the roadmap order, M1 to M8 one at a time with billing (M2) before project management (M4), and Phase 5 infrastructure before go-live ("I confirm working until phase 5 covering m0 to m8").
- **VAT exemption wording (narrows OQ-03), 2026-12-12:** exempt residential lines carry the legal basis already printed on today's statements, "Fără TVA (conform p.16 art.103 din CF RM)". The exact e-Factura XML code for an exempt line is checked on the SFS test server in M2.
- **Technician lists (OQ-26):** lists show only assigned elevators; scanning any sticker still works.
- **Salaries and 1C (OQ-06):** salaries are calculated in the platform (official base salary, bonus per installation, paid leave and other parts); 1C integration comes in a later iteration.
- **MSign (OQ-14):** a private company can use MSign (procedure at msign.gov.md).
- **Data residency (OQ-10):** not a constraint for hosting choices (Max: "don't pay attention to that").
- **Maintenance (OQ-24):** after launch the platform is maintained by Claude sessions and a developer.
- **Real samples (October 2026, from Max; kept in the private project files, not in Git because they hold client data):** the legal entity is **SRL „Augustelift”** (brand lift.md, IDNO 1003600044662, VAT code 0301855). The statement of works is the "Act de recepție a lucrărilor îndeplinite" (Forma 2), unnumbered, one per contract and month: client, address, contract number and date, then one row per elevator (address, registration number, model, stops, year, service type `DTP`, repair category `RR-1`, monthly price), the total, then either "Fără TVA (conform p.16 art.103 din CF RM)" for residential or "TVA 20%" and the total with VAT; it is signed with MoldSign. Max wants the platform's statement redesigned in a modern layout following the brand book (ADR-035) while keeping the same content. The fiscal invoice (e-Factura, series `EBN`) has one line per distinct monthly price with a quantity (five elevators at the same price are one line, quantity 5), VAT 20% computed per line, and the issue and delivery dates.

### ADR-038
**RustFS for local object storage. Accepted 2026-12-11 under OQ-13's stated default ("pin a release; S3 port allows switching by config").** MinIO's community edition went into maintenance in late 2025, its repository was archived and `minio/minio` images are no longer pullable, so a pinned MinIO release can't be installed on a new machine. Local development and Max's local demo use **RustFS** (`rustfs/rustfs:1.0.7`, Apache-2.0, S3 API including presigned URLs and CORS) as the Compose service `object-storage`. Nothing in the code names the product: the `ObjectStorage` port talks S3 through `S3_ENDPOINT`.
- **Alternatives considered:** SeaweedFS (Apache-2.0, more moving parts), Garage (AGPL, needs a layout bootstrap step), Chainguard's MinIO build (registry not reachable from our CI network).
- **Production:** chosen in Phase 5 with hosting: a managed S3-compatible service (for example Cloudflare R2 or the VPS provider's object storage) or a self-hosted server. It is a configuration change.

### ADR-039
**Outbox jobs get deterministic ids; auth email is at least once. Accepted 2026-12-12 (M1 phase 4, within the approved plan).**
- The relay sends each job with `id = uuid(sha256(subscriber:event_id))`. pg-boss ignores a second insert with the same id in every queue policy, while `singletonKey` alone dedupes only in the `singleton`, `stately` and `exclusive` policies. The key is still set for visibility.
- Jobs are sent in the relay's transaction (pg-boss `fromDrizzle`), so `published_at` and the job commit together.
- `notifications.deliver` locks the delivery row and records `processed_event` in the transaction that sends the email. If that commit fails after the SMTP server accepted the message, the retry sends it again. A duplicate password email is harmless; a lost one is not.
- The sealed link is removed on send, on the final failure, or by a sweep after 6 hours, so a lost job can't leave a usable link in the database.
- `requestAuthEmail` doesn't call `authorize`, like `recordAudit`: identity calls it after its own check (inviting needs `identity.user.manage`; a reset request is anonymous and rate limited) and writes the business audit row. The worker audits `notifications.delivery.sent` and `.failed`.

### ADR-040
**Our own session policy on top of Better Auth. Accepted 2026-12-12 (M1 phase 5, within the approved plan and ADR-036).**
- Better Auth stores sessions and checks passwords; its session refresh and cookie cache are off. Lifetime per role is set when the session is created (30 days for `technician` and `installation`, 7 days for others). On each request `actorForSession` applies `checkSession`: past expiry or, for `admin`, `accounting` and `management`, 12 hours without a request, the session is deleted; otherwise, if the last recorded request is more than 5 minutes old, expiry slides and activity is written. Reason: Better Auth has no idle timeout per role, and one place deciding keeps deactivation and expiry immediate.
- Better Auth sees `identity."user"` through a narrower Drizzle table (`authUser`), so it can't read or write `role_code`, and its user-create hook refuses: users come only from our service.
- Login limits are per IP (Better Auth) and per account (our `hooks.before`, keys hashed), because `X-Forwarded-For` is only as trustworthy as the edge proxy.
- **Alternatives considered:** Better Auth's `updateAge` refresh (no idle limit, refresh on its own schedule); its admin plugin for roles (a second role system next to ours).

### ADR-041
**Password rules: 8 characters with a capital, a lowercase letter and a digit, Latin only. Decided by Max 2026-12-12.**
- 8 to 128 characters, at least one capital (A-Z), one lowercase letter (a-z) and one digit; only printable Latin ASCII (letters, digits, space, punctuation). Replaces the 12-character minimum of phase 5.
- One pure rule set (`identity/engine/password-policy.ts`) serves the set-password form (live checklist) and the Better Auth `hooks.before` on `/reset-password`, which refuses anything else with 400 `PASSWORD_POLICY`. Both password fields on the auth pages drop non-Latin characters as they are typed (e.g. a Cyrillic keyboard layout) and say so.
- **Alternatives considered:** keep 12 characters without composition rules (NIST SP 800-63B's advice; Max chose the shorter composed rule); reject rather than drop non-Latin characters.

### ADR-042
**A permission grant, revoke or removal takes an optional reason. Decided by Max 2026-12-12.**
- The reason field stays in the dialog, marked optional; an empty reason is stored as NULL on `identity.user_permission_override` (migration `0013`) and in the audit row. The audit row still records who, when, which permission, the effect, the last day and whether it is sensitive. Deactivating a user and other register actions keep their required reasons.
- Changes ADR-036's "reason + audit only" for sensitive grants to "audit only" until 2FA returns.
- **Alternatives considered:** keep a reason required for sensitive permissions only.

### ADR-043
**A `global_admin` role with every right of every role. Decided by Max 2026-12-12.** (Amended by [ADR-045](#adr-045): it now holds every permission, not the union of role defaults, because role permissions became editable.)
- Its defaults are the union of all other roles' defaults, computed in `identity/catalog.ts` (`roleDefaults`), so a permission added to any role reaches it without a separate list. It has the 12-hour idle limit of the office roles and, once 2FA returns, needs 2FA.
- `pnpm admin:create` now creates the first admin as `global_admin`; `admin` and `global_admin` both count as an existing administrator for that command.
- This role deliberately has no separation of duties (it can manage users and approve money documents). `admin` keeps its narrow defaults; the audit log records every action either way.
- **Alternatives considered:** grant every permission to an `admin` user one by one (long, and misses permissions added later); give the role all permission codes rather than the union (would include codes no role uses yet).

### ADR-044
**Capitalised names and alphabetical choice lists for roles, types and statuses. Decided by Max 2026-12-12.**
- Every word of a role, type, kind, status or permission-group name starts with a capital letter, in ro, ru and en; their selects and filters are sorted by the translated label. Rule and scope: [DESIGN-SYSTEM.md section 2.7](DESIGN-SYSTEM.md#27-names-of-roles-types-and-statuses). The global admin's English name is "Global Admin".
- **Alternatives considered:** title case in English only (Romanian and Russian normally use sentence case; Max asked for every label).

### ADR-045
**Roles are data: the Global Admin creates roles and edits every role's permissions. Decided by Max 2026-12-12 (option "new roles and built-in roles").** (Amended by [ADR-061](#adr-061): the Global Admin's automatic set leaves out explicit-only permissions, payroll.)
- `identity.role` gains `is_builtin`, `session_class` and ro/ru/en names; the app role may write `identity.role` and `identity.role_permission` (migration `0014`). Code still defines the permissions and the built-in roles with their starting permissions; `syncCatalog` no longer resets role permissions, it only seeds a built-in role once and adds permissions that are new in code.
- New sensitive permission `identity.role.manage`, held by `global_admin`, which always has every permission and can't be edited. Session lifetime and idle limit follow the role's sign-in class (`office_idle`, `office`, `field`), so `RoleCode` is now any role code and `checkSession` takes the class.
- Rules, audit and screens: [SECURITY.md section 2](SECURITY.md#2-authorization-model), `/admin/roles`.
- **Alternatives considered:** custom roles only, built-in roles fixed in code (Max chose editable built-in roles); per-user grants only (no reusable role).

### ADR-046
**Company directory from the ASP state register. Max first chose to build it in M1 as phase 9b (2026-12-12, 09:44 UTC), then the same day (11:39 Chisinau) moved it to a separate milestone after Phase 5. The work done so far stays on branch `claude/m1-company-directory` (draft PR #5).** (Amended by [ADR-062](#adr-062): Max decided on 2026-12-13 to build it now rather than after Phase 5; the search design changed too.)
- New module `companydir` with its own schema. It holds a read-only copy of the weekly open-data file from ASP (about 305k companies). A worker job downloads, checks, compares and applies the file, and an admin can also upload it by hand.
- Search runs in Postgres (`pg_trgm` plus `unaccent`, with Latin and Cyrillic name forms), not in a separate search service. The register uses it through a `CompanyLookup` port to fill in a new client, warn about duplicates and liquidated firms, and list status changes for lift.md's own clients.
- New permissions `companydir.read` (office roles) and `companydir.sync` (admin). Leader and founder names are public register data but still personal data, so only staff see them and nothing is matched across people.
- Plan and integration review: [m1-company-directory.plan.md](../.claude/plans/m1-company-directory.plan.md).
- **Alternatives considered:** build it after QR at the end of M1, or as a milestone after M8 (Max chose now); an external search engine (not needed at this size); live lookups against ASP (it has no API, and that would be an external call inside a request).

### ADR-047
**Register import runs as upload (server action), dry run and commit (worker jobs), with the workbook read in memory after a zip pre-check. M1 phase 10, 2026-12-12, within the M1 plan Max confirmed.**
- The upload is `uploadImportAction`, not `POST /api/v1/imports/register`: the UI mutates through server actions (ADR-016) and no plain-HTTP client needs it yet. To reach the storage adapter the app may import `@/composition` (eslint updated); modules still can't.
- One batch is always a dry run first; `commitImportAction` asks the worker to commit it. The commit runs on the user's behalf with their permissions as they are at commit time (`actorOnBehalfOf`), re-plans under an advisory lock in one transaction, and writes nothing if the register changed (`changed_since_validation`) or a row needs a permission the user lacks.
- ExcelJS's streaming reader can't open files ExcelJS itself writes, so `readWorkbook` loads the workbook in memory. That is safe only because files are capped at 10 MB and `checkZipArchive` first refuses archives that would inflate past 150 MB or a ratio of 300.
- **Alternatives considered:** a `POST` route with multipart (kept for a later integration client if one appears); the ExcelJS streaming reader (fails on our own template); a separate zip-bomb library (none maintained for in-memory buffers; the check is about 100 lines on `node:zlib`).

### ADR-048
**QR stickers as built in M1 phase 11 (2026-12-12), within the M1 plan Max confirmed.**
- `/e/{token}` is a route handler outside `[locale]` and outside `proxy.ts`: it rate-limits by IP, then checks the session, resolves the token in `register`, logs the scan through `servicing.recordQrScan` and redirects. Register does not depend on servicing; the app composes the two calls.
- Every new elevator gets a tag in the same transaction (`createElevator`, including the import); `issueQrTags` covers elevators from before. Rotation takes the tag id the user saw, so two rotations at once give one new sticker and a `qr_tag_changed` conflict.
- The label sheet is A4 with 24 labels of 70 x 37 mm (QR about 32 mm, error correction M), rendered by Gotenberg during the request because it is a synchronous download that changes nothing outside; tags are marked printed only after the PDF exists. Max may still pick 12 or 8 per page (decision card of 2026-12-12); the size is one constant (`LABEL_SHEET`).
- New settings `SERVICE_PHONE` and `GOTENBERG_URL`; `QR_BASE_URL` must be the final domain before the first real print (OQ-21).
- **Alternatives considered:** a localized page for `/e/{token}` (the sticker URL has no locale, and the proxy would add one); rendering labels in the worker (slower for a single sticker, no benefit at 600 labels); client-side QR rendering (needs scripts in the PDF page).

### ADR-049
**One invoice per client and month, and the M2 plan's defaults (Max confirmed the M2 plan on 2026-12-12).**
- Statements stay one per contract and month, with a row per elevator; they are the receivable (payments allocate to statements, ADR-007). e-Factura gets **one invoice per client and month** covering all that client's maintenance contracts (ADR-037): new tables `billing.invoice` (client, month, version, status, totals, supplier reference) and `billing.invoice_statement` (the statement versions it covers). `efactura_submission` points to the invoice version, not to a statement version (DATABASE section 5 changes in M2 phase 6). Invoice lines group statement lines by unit price and VAT rule into a quantity; the invoice total is the sum of its statements by construction. Installation contracts get their own invoices later.
- Defaults Max accepted with the plan: the statement prints an internal number `SW-YYYY-NNNNN`, small, in the footer (closes OQ-22's numbering part); issue date the last day of the month, due date issue + the contract's `payment_terms_days` (default 15); an elevator stopped all month stays on the statement at 0 lei with the reason and is left off the e-Factura invoice; HEIC photos and videos are stored as uploaded with no conversion; servicing confirms stopped periods by the 2nd working day of the next month (shown on the checklist); the statement PDF travels with its invoice (`PostInvoicesWithAttachment`); the e-Factura part is built against a fake and the official XSD until the accountant creates the API user.
- New dependencies approved with the plan: `@aws-sdk/s3-request-presigner` (direct uploads of large files, ADR-022) and `fast-xml-parser` (e-Factura XML; no node-soap). No `react-dropzone`: the uploader uses a native file input.
- **Built in M2 phase 6 (2026-12-12):** generation (`billing.generatePeriod`) runs in one transaction under the exclusive period lock, creates or replaces each contract's draft and writes nothing for an unchanged inputs hash; an approved statement is never recomputed, a changed hash only sets `inputs_stale`. Servicing and register events (`billing.inputs.refresh` job) flag affected drafts `needs_regeneration` and live statements `inputs_stale` without recomputing them. A part on an elevator that moved between contracts in the month bills on the contract covering its install day. A contract the engine refuses is skipped and its draft flagged, not the whole run. A unit with no fee bills 0 with `ZERO_FEE`. Draft lines are deleted on regeneration (the one hard delete on billing rows, drafts only).
- **Alternatives considered:** one e-Factura invoice per statement (ADR-037 says one per client and month); one statement per client (contracts differ in terms and validity).

### ADR-050
**Brand colours v3: Grey & Blue. Chosen by Max on 2026-12-12 ([COLOUR-SCHEME-GREY-BLUE.md](COLOUR-SCHEME-GREY-BLUE.md), "update color scheme"); supersedes the colours of [ADR-035](#adr-035).** An industrial steel-grey frame (`#2B2F36`), a concrete-grey page (`#ECECEA`) with white cards, and one **Lift Blue `#1F4FB8`** for everything you can act on, with white on every blue fill. The dark theme is industrial grey (`#1E2125` page, `#272A2F` cards), not black; only the left navigation bar and the phone's bottom navigation are black. In dark, links and focus use `#8EB0FF` and filled buttons `#3A68D8`. Info is teal so it never looks like a button; idle is neutral grey. Values, rules and contrast: [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#21-colour).
- **How:** token values only (`brand.css`, `tokens.css`), plus two new tokens `chrome-sidebar` and `chrome-topbar` set only on `:root` and `:root.dark`, so the chrome's nested `dark` scope keeps its content dark while its background follows the page theme. The tab indicator becomes a 2 px `primary` line, the chart separator (`chart-stroke`) becomes the card colour, and the favicon a blue square with a white mark. No component API, layout or dependency changes.
- **Kept from ADR-035:** Space Grotesk 700 headings (Inter 700 in Russian), the `dark` chrome scope, solid fills (not tints) for the active nav item, avatar and `primary` badge.
- **Inside the chrome** the active nav item uses the dark button blue `#3A68D8` in both themes, because the chrome takes dark tokens (needed so focus rings and links stay readable on steel); white on it is 5.1:1.
- **Checked by** `tests/tokens/brand-contrast.test.ts` (spec values and every text, control and series pair in both themes, chrome included) and the axe e2e suite in both themes.
- **Rejected:** keeping yellow as a second accent (the spec has one accent); a black dark theme (Max wants dark industrial grey).

### ADR-051
**Railway for the dev/demo environment. Chosen by Max on 2026-12-12 ("I got railway account … u can deploy on crm.lift.md"); amends [ADR-028](#adr-028) and [ADR-033](#adr-033).** A hosted **dev** environment runs on Railway (Pro plan, Max's workspace, project `lift-md-platform`, environment `dev`) at `https://crm.lift.md`, so Max can follow development in a browser. It holds **demo data only** until 2FA returns ([ADR-036](#adr-036)) and the data-residency question (OQ-10) is answered. Details: [DEPLOYMENT.md](DEPLOYMENT.md#11-railway-dev-environment).
- **Region:** every service and the database volume in `europe-west4` (Amsterdam); the bucket in `ams`. Railway has no Moldovan region, so production with real client and staff data still needs the OQ-10 legal answer (EU transfer allowed or not) before it moves here.
- **Services:** `app` and `worker` built by Railway from `docker/Dockerfile` (same image stages as Compose; the new `FINAL_STAGE` build argument picks `runtime` or `tools`, because Railway cannot pass `--target`); migrations run as the worker's pre-deploy command; `Postgres` from Railway's `postgres-ssl:17` image with a volume (private network only); a Railway Storage Bucket for objects (S3 API, private); `gotenberg` (private); `mailpit` as a catch-all test mailbox whose web inbox is behind basic auth, so no email leaves the environment.
- **Secrets** (`BETTER_AUTH_SECRET`, `CREDENTIALS_MASTER_KEY`, the Mailpit password) are generated by Railway as shared variables and referenced by the services; database and bucket credentials are Railway references. Nothing is in Git.
- **Still portable:** no Railway runtime feature is used in code; the same images run under Compose. Leaving Railway means rebuilding the variables on another host and restoring a `pg_dump`.
- **Not decided here:** production hosting, the production domain, off-site backups (pgBackRest), uptime monitoring and the SMTP provider; those stay in Phase 5.
- **Rejected for this step:** waiting for the VPS choice (Max wants to see progress now); deploying the `/ui-preview` build (production images never contain it, ADR-030).

### ADR-052
**Statement approval, numbering, invoices and Forma 2 PDFs (M2 phase 8, within the M2 plan Max confirmed on 2026-12-12).**
- **Company details live in the database:** one row `billing.company_profile` (legal name, IDNO, VAT code, addresses, phone, email, website, IBAN, bank, signer) edited at `/billing/settings/company` by users with `billing.vat_rule.write` (the billing settings permission), audited. Not env vars: the accountant changes them without a deploy, and every approved statement copies them into its snapshot so later edits never change issued documents. Approval is refused (`409 company_profile_missing`) until the row exists.
- **Approval** (`billing.approveStatements`) needs both `billing.statement.approve` and `billing.statement.generate`, because it recomputes each draft before approving it. It runs in one transaction under the exclusive period lock and refuses the whole run with `period_not_ready` while idle periods or part requests of the month are still open, or `period_locked` for a closed month. Each draft is recomputed; it is skipped with a reason, not approved, when its contract is gone, the engine refuses it, its inputs hash changed (`inputs_changed`, the draft is flagged for regeneration), it is flagged, a blocking warning remains (`NO_VAT_RULE`, `ZERO_FEE`), or it does not correct the current live version (`correction_required`). The rest are approved.
- **Numbers** `SW-YYYY-NNNNN` are gapless per year of the issue date: one `doc_sequence` row is reserved for the whole batch with `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`, whose row lock serializes concurrent approvals; numbers follow contract number order. Issue date defaults to the last day of the month (allowed from the month's first day to 60 days after its end); due date = issue date + the contract's `payment_terms_days`.
- **Snapshot:** the approved version keeps the engine input plus `document` (locale, supplier, client, contract, elevators) so the PDF and the e-Factura invoice are rebuilt from the version alone.
- **Invoice per client and month** (ADR-049) is rebuilt as a draft after each approval: an existing draft is cleared and refilled, a live invoice whose statements changed gets a new draft version that supersedes it, an unchanged live invoice is left alone. Zero-net groups are left off.
- **PDF:** approval emits `billing.statement.approved.v1`; the worker job `billing.statement.render-pdf` renders the Forma 2 act (ro or ru by the client's document language, Cyrillic via Gotenberg's fonts) from the snapshot, stores it in `documents` (owner `billing`, download needs `billing.read`) and sets `pdf_file_id` once. Retries 6 times with backoff; a lost race leaves an unused file that is only logged.
- **Rejected:** company details in env vars (needs a deploy to change, not snapshotted); a Postgres sequence for numbers (gaps on rollback); rendering the PDF inside the request (external call in a request, ADR-010).

### ADR-053
**Closing, reopening and correcting a month; in-app notifications (M2 phase 9, within the M2 plan Max confirmed on 2026-12-12; details of ADR-025).**
- **Close** (`billing.closePeriod`, `billing.period.close`) runs under the exclusive period lock and is refused with `period_not_closable` while any statement has a draft, a `needs_regeneration` or `inputs_stale` flag, a live version not yet `uploaded`, `exported`, `signed` or `delivered`, or a latest version e-Factura `rejected`, or while any invoice of the month is a draft or not yet sent. Until the e-Factura and export steps exist (phase 10) no month can close in the app. Closing emits `billing.period.closed.v1`.
- **Reopen** (`billing.reopenPeriod`, `billing.period.reopen`) needs a reason (5 to 500 characters), kept in the audit row with who closed it and when. A month can be reopened while later months stay closed: a correction of that month is then possible, while changes that run forward (fees, coverage) stay refused because a later month is closed (ADR-025 lock rule). Emits `billing.period.reopened.v1`.
- **Correction** (`billing.createCorrection`, needs `billing.statement.correct` and `billing.statement.generate`) adds draft version n+1 computed from today's inputs, with `corrects_version_id` and the reason. It is refused in a closed month (`period_locked`; reopen first, rather than the automatic reopen ARCHITECTURE 5.6 first described), without a live version (`not_approved`), with an open draft (`draft_exists`), or when the contract no longer bills the month (`contract_not_billed`). Generation refreshes the draft but keeps it a correction; approving it keeps the statement's number and payments, supersedes the old version and rebuilds the client's invoice as a new draft version.
- **Manual lines** are engine inputs, not edits of draft lines: `billing.manual_charge` (contract, month, one of the contract's elevators, description, quantity, unit price, reason) added or removed with a reason by holders of `billing.statement.manual_line` and generate, in an open month. The engine prices them like parts (kind `manual`, VAT by the `manual` rule of the building; no such rule is seeded, so `NO_VAT_RULE` blocks approval until the accountant adds one). Statements without manual lines leave the field out and get no manual VAT rules, so their inputs hash never changes. A draft is regenerated at once; an approved statement turns stale and takes the change through a correction.
- **Notifications** live in `notifications.notification`, written in the same transaction as the change that causes them. A template fixes who receives it (the holders of one permission, by the same rule as the session's permissions) and the exact data it may carry; the caller must hold that permission. Built templates: `billing.statements.stale` (approved statements whose inputs changed, to `billing.statement.generate` holders, from the input refresh job) and `platform.outbox.gave_up` (an outbox event that reached its last attempt, to `admin.jobs.read` holders, from the relay). Inserting a notification is not audited (the audited change that caused it is); reading and marking read are the user's own state.
- **Rejected:** closing at approval (servicing still needs the review week, ADR-025); reopening automatically from a correction (a closed month should change only by a deliberate, reasoned reopen); free-form notification payloads (risk of personal data or secrets in the bell).

### ADR-054
**Issuing invoices and sending them to e-Factura or exporting them (M2 phase 10, within the M2 plan Max confirmed on 2026-12-12; details of ADR-009 and ADR-037).**
- **Lifecycle:** the accountant issues the month's draft invoices (`billing.issueInvoices`, `billing.statement.approve`, exclusive period lock): draft to `approved`, superseding the previous version of the same client-month. Then each invoice is either **sent** (`billing.requestEFacturaUpload`, `billing.efactura.upload`) or **exported** as XML (`GET /api/v1/billing/periods/{month}/efactura.xml`, `billing.export`) and marked exported (`billing.markInvoicesExported`). Its statement versions follow the invoice status (`uploaded`, `exported`, `signed`, `delivered`, `rejected`). An invoice without lines (all its lifts idle) goes straight to `exported`. Issuing is refused with `efactura_upload_pending` while the previous version's upload is still busy; superseding an invoice that already has a draft in e-Factura lists that draft (series and number) to be cancelled by hand in e-Factura.
- **XML:** built with `fast-xml-parser` (dependency approved in the M2 plan) from the SFS guide's layout. No public XSD exists, so `modules/billing/efactura/invoice.xsd` is our stand-in, and tests validate every built document against it with `xmllint`. Our invoice id goes in `AdditionalInformation/id`. The VAT code for exempt residential lines defaults to `-` until the spike confirms it (OQ-04). Up to 20 invoices per call.
- **Transport:** our own small SOAP client (`integrations/efactura/soap.ts`: WS-Security UsernameToken over HTTPS, 30 s timeout, no redirects, 5 MB response cap) instead of `node-soap`, which would pull a large dependency tree for three calls. The endpoint must be HTTPS on `fisc.md` or `sfs.md` with no port or user info (checked in the settings form and again in the adapter). The SOAP namespace (`http://tempuri.org/`), method names and response shapes follow the guide and are verified against `api-test.fisc.md` with the accountant's API user before production (OQ-04).
- **Credentials:** username and password entered in Settings, e-Factura (`admin.integrations.manage`), password sealed with the app secret box (SECURITY section 4), never shown again or written to the audit row (only `passwordChanged`).
- **No duplicate drafts:** one `billing.efactura_submission` row per invoice version (unique). The worker (pg-boss job on request plus a 2-minute tick, one run at a time per process) claims due rows with `SKIP LOCKED`, fences every write on its claim time, stamps `last_post_at` and `posted_unconfirmed` before the call, and searches e-Factura by our id before any re-post; within 30 minutes of a post it only searches. A call without an answer leaves the row `unknown` with a growing delay; after 8 attempts it `failed` and the requesters get the `billing.efactura.problem` notification. A refused batch is retried one invoice at a time, so one bad invoice fails alone. A failed upload can be sent again; it can be exported only if no post is unconfirmed (the draft may exist in e-Factura).
- **Status sync:** drafts are polled (first after 10 minutes, then hourly); signed by the buyer moves the invoice to `signed`, refused to `rejected` with a notification.
- **Fake gateway:** `EFACTURA_GATEWAY=fake` runs an in-memory e-Factura for demos and tests; it is refused in production unless `EFACTURA_ALLOW_FAKE=1` (the Railway demo sets both).
- **Deferred:** the statement-of-works PDF attachment (`PostInvoicesWithAttachment`, plan question 8) and the XLSX export (XML export covers manual upload); both are in PROGRESS known gaps.
- **Rejected:** `node-soap` (size, WSDL fetch at runtime); the Intelectsoft gateway (ADR-037); calling e-Factura inside the request (ADR-010); retrying without a search first (duplicate drafts).

### ADR-055
**Payments, allocations and receivables (M2 phase 11, within the M2 plan Max confirmed on 2026-12-12).**
- **Model:** `billing.payment` is money received from a client (date, amount in bani, method `bank_transfer`/`cash`/`offset`/`other`, reference, source `manual` or `bank_feed` for M3). `billing.payment_allocation` applies part of a payment to one statement; `statement.paid_bani` is the sum of active allocations, kept by a trigger, and `statement.payment_status` (`unpaid`, `partial`, `paid`) is a generated column. What a payment has not allocated is the client's credit; there is no separate credit table.
- **Allocation:** by default a new payment goes to the client's approved statements oldest due first (`planOldestFirst`, pure); the accountant can instead pick statements and amounts, or leave it unallocated. Refused: another client's statement, more than a statement still owes, more than the payment has left, a voided or unidentified payment.
- **Corrections, not edits:** a payment is never edited or removed. A wrong allocation is reversed (optional reason), a wrong payment is voided with a reason, which reverses its allocations. Triggers refuse any other update, any row removal, an allocation beyond the payment at commit, and a voided payment with active allocations. A payment without a client (an unrecognised bank line in M3) gets its client once.
- **Concurrency:** writers lock the payment first, then its statements in id order; the triggers lock the same rows in the same order, so two accountants allocating the same money never both succeed. Statement corrections lock statements, never payments.
- **Duplicates:** "Record payment" and "Allocate" are idempotent actions (a double submit records one payment); bank-feed payments are unique by bank transaction id.
- **Receivables:** per client: outstanding, overdue (due date before today in Chisinau), oldest overdue date and credit, with XLSX export (`billing.export`). Servicing sees it through `billing.receivables.read` (who owes, not statement lines or payments); accounting through `billing.read`. A nightly worker check (from 02:00 Chisinau, once a day) compares `paid_bani` with the allocations and notifies `admin.jobs.read` holders of any drift.
- **Deferred:** payments for clients with no statement yet (not pickable in the form until their first statement), overdue reminders to clients, bank import and matching (M3).

### ADR-056
**Hardening at the M2 gate (M2 phase 12, within the M2 plan Max confirmed on 2026-12-12).**
- **Download is not filing:** `billing.export` only downloads (XML, XLSX). Marking invoices as exported says they were filed in e-Factura, which lets the month close, so it now needs `billing.efactura.upload`, like issuing and sending (security review finding: `management` holds `billing.export`). Amends ADR-054.
- **Line limit:** one priced line (quantity times unit price: manual lines, spare parts) is at most 10,000,000 lei (`MAX_LINE_BANI` in `platform/money`), so a typo can't overflow a statement or block a month's generation.
- **Client address:** rate limits and session records read the client address only from the header named by `CLIENT_IP_HEADER` (`x-forwarded-for` behind Caddy, `x-real-ip` behind Railway's edge, which does not set X-Forwarded-For; found on crm.lift.md, where every login shared one Better Auth bucket).
- **Action budget:** every server action spends a token of a per-user bucket (120 a minute, `actionLimiter`) before parsing; a spent budget gives 429 `rate_limited`. In memory, like the other limits (one app instance).
- **Database guards (migration `0029`):** a statement's `paid_bani` equals its active allocations and its `total_bani` its live version's total (checked at commit); a live version is never removed; document sequences only move forward; a closed month opens only through a reopen (which counts it); a VAT rule only gets its end date. The nightly paid check (ADR-055) stays as a second line.
- **Lock order:** generation now locks a month's statements in id order, the same order as payments, so the two can't deadlock.
- **Reproducibility and the parallel run:** `pnpm billing:reproduce [--month]` recomputes every stored statement version from the input it saved and compares hash, totals and lines (exit 1 on a difference); the month page offers the month's lines as XLSX (`billing.export`) for comparing with the hand-made statements. `pnpm db:seed` also gives last month confirmed stops, approved parts and draft statements.
- **Kept, not deleted:** the M0 preview screens for clients and elevators stay as dev-only fixtures of the preview e2e and visual tests (DataTable, drawer, unsaved-changes guard); the business pages they previewed are real. They never reach a production build (ADR-030).

### ADR-057
**Bank payment matching design (M3, plan `.claude/plans/m3-bank-matching.plan.md`, built under Max's "Keep going including m4" of 2026-12-12; plan questions use their stated defaults until Max answers).**
- **FinComBank XML export first, behind a parser port:** on 2026-12-12 Max sent FinComBank's internet-banking exports for 7 to 11 December (XML, fixed-width TXT, XLS: the same lines) besides the daily PDF. The XML is read with `fast-xml-parser` (already approved for e-Factura, ADR-054), so M3 adds no dependency; the PDF text-extraction library proposed in the plan is dropped, and TXT/XLS are not parsed. Its rows carry our IBAN, the counterparty's IBAN, IDNO, name and BIC, direction (`OPERATIONTYPE` 0 debit, 1 credit), the amount in bani, dates, the purpose text and the bank's own line id (`DOCUMENTID`); checked against the PDF of 11 December (same debit and credit totals). Other formats (1C, MT940) plug in through `StatementFileParser`.
- **Strict import:** the XML has no balances, so a file is accepted only if every line belongs to one known, unarchived own account, falls inside the file's period, has a positive whole amount and a known direction; one bad line fails the whole file with a code. Values the bank sends in other shapes are normalized, not refused (an IDNO that is not 13 digits is kept only in `raw`). The preview shows totals per day and direction to compare with the bank. Reading a file is not retried: a failed import is final, and the file is uploaded again as a new import. Archiving an account is one-way.
- **Own accounts only:** statements import only for an account in `bank.bank_account` (the IBAN never changes).
- **Bank lines are facts:** `bank.bank_transaction` rows never change except their matching `status`, and no row in the `bank` schema is ever removed (triggers, and no removal grant). A decision (`transaction_match`: client payment or category) is one per line and only reversed once with a reason; suggestions are decided once or superseded.
- **Dedup:** the bank's line id is the line's `external_id` (`UNIQUE (bank_account_id, external_id)`); `dedup_hash` is sha256 of the account IBAN and that id, or, for a format without ids, of booking date, direction, amount, document number, counterparty IBAN and normalized purpose. Re-imports and overlapping periods add nothing. Supersedes the key in DATABASE section 8's outline.
- **Billing bridge:** a billing payment is created only once a client is known (unmatched lines live only in `bank`), through a billing export for bank lines that is idempotent per line; a voided bank payment frees its line for a new match (partial unique index, phase 6; amends ADR-055).
- **Import pipeline (built M3 phase 4):** upload by server action (XML only, sniffed, 5 MB), the same bytes again are refused (`duplicate_file`, unless the earlier import failed); the worker parses (`bank.ingest-file`, no retry) and writes a preview without `raw`; the commit job runs on the user's behalf, parses the stored file again, takes a share lock on the account (an archive waits, and an archived account refuses the commit) and inserts with `ON CONFLICT DO NOTHING`, so overlapping statements and concurrent commits add each line once. The plan's advisory lock per account is not needed for that and was left out.
- **Lock order:** bank line, then payment, then statements in id order.
- **Matching service (built M3 phase 6):** suggestions are written by the worker; rule 1 runs on the committer's behalf only while they hold `bank.match` and `billing.payment.write` (otherwise, or when billing refuses the plan, it stays a suggestion). A rerun leaves unchanged suggestions as they are and never proposes again what a person rejected. Billing `recordBankPayment` is idempotent per line and backed by `0032` (`payment_bank_tx_active_uq`, amends ADR-055); a payment from a bank line is voided only by reversing the bank match (billing `voidPayment` answers `bank_payment`), so a line and its payment never disagree. Rejecting or confirming a category suggestion needs `bank.expense.assign`.
- **Permissions:** `bank.read` (sensitive: debits show salaries and personal accounts; accounting, management, admin), `bank.import` (accounting, admin), `bank.match`, `bank.expense.assign`, `bank.settings.write` (accounting). Servicing sees payments only through receivables.
- **Only rule 1 is automatic:** a credit quoting one invoice or statement of one client with exactly its outstanding amount, unless the payer is a different known client. Everything else is a suggestion or the unmatched queue; every decision is audited.

### ADR-058
**Projects and procurement design (M4, plan `.claude/plans/m4-projects-procurement.plan.md`, built under Max's "Keep going including m4" of 2026-12-12; plan questions use their stated defaults until Max answers).**
- **Fixed stages are the board:** a project moves through configuration, ordering, procurement and installation, one step at a time; every move names the stage the person saw (`stage_changed` otherwise), so a double click never skips a stage. Stepping back needs a reason; leaving installation completes the project. No `board_column` table.
- **Tasks:** one assignee and/or one department (a role code, built-in or custom) per task instead of `task_assignee`.
- **History:** `projects.project_event`, append only, written in the same transaction as the audit row and readable with `projects.read` (the audit log needs `audit.read`, which project staff don't have).
- **Names for pickers:** `identity.listStaff(permission)` returns active staff holding a permission the caller also holds.
- **`projects.read` to office roles:** given once by migration `0033` to built-in office roles (not technicians), since `syncCatalog` only adds new permissions.
- **Procurement (phases 5 and 6):** no `purchase_order` table and no approval step in M4; ordering is a status step on the request. Spare parts go to procurement through an explicit step and event.
- **Drag and drop:** `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` under ADR-032, with a "Move to…" menu on every card as well.

### ADR-059
**Sales pipeline and contracts design (M6, plan `.claude/plans/m6-sales-contracts.plan.md`, built under Max's "Skip m5 and move up to m8 incl" of 2026-12-13; plan questions use their stated defaults until Max answers).**
- **One opportunity table:** a lead is an opportunity in the first board column (Lead, Qualified, Specification, Offer, Won, Lost); no separate `lead` table. From Qualified on it needs a client and one of that client's buildings. Won is reached only by an approved offer; Lost needs a reason and is left only by reopening (to Qualified with a client, else Lead).
- **One shared board:** positions are dense per column under one advisory lock (`sales.board`). Any holder of `sales.write` works on any opportunity (a small team shares leads); every change is audited and lands in `sales.opportunity_event`, readable with `sales.read`.
- **Vendor specifications:** sales asks the vendor outside the platform; the platform records the request and, on arrival, its files (upload purpose `sales.files`); received and cancelled are final. The owner gets a bell when someone else records the arrival.
- **Sales adds buildings:** the built-in Sales role gets `register.building.write` (given once by `0035` to existing databases) so a lead can be qualified with the prospect's building.
- **Offers (phase 4):** an offer's versions share its number `OF-NNNN`; a draft's lines are editable JSON and become append-only `offer_line` rows on submission, when the offer is priced with billing's `project_work` VAT rule for the building's type that day (read through the `VatPolicy` port, which takes no actor and reveals only that rule) and frozen. Building type and document language are re-read from the register at submission. Submission needs at least one received vendor specification, at least one line and a total above 0, and moves the opportunity to Offer. The approver (`sales.offer.approve`) approves with payment milestones that add up to the total (one `sales_contract` per offer; the opportunity is won) or returns with a note; the next draft starts from the returned lines and supersedes it. The approver may approve their own submission (audited). Approvers hear about submissions through the worker job `sales.notify-offer-submitted`; owner and submitter get a bell on the decision. Default VAT for installation work (seeded by `0036`, accountant to confirm): residential exempt, commercial 20 %.
- **Offer document (phase 5):** the PDF is rendered once by the worker after submission (job `sales.offer.render-pdf`), in the offer's document language (ro or ru), with the supplier from billing's company details (without company details the job logs `no_supplier` and renders nothing). A first version is valid 30 days unless sales sets a date; later versions keep the previous date. Approval sets payment milestones in the same drawer; the default is one advance for the full total.
- **Hand-off to projects (phase 6):** the approved event only names the contract; the job reads site, title and approver from sales and makes the project and a Legal task ("Înregistrați contractul (OF-NNNN)", stored in Romanian, the default document language) in one transaction on the approver's behalf. An approver without the project rights gets an audited skip and a bell; the project is then made by hand and is not linked (a later phase may add linking by hand if it is needed).
- **Registration and milestones (phase 7):** Legal chooses Installation (default) or Supply; the register contract starts on the signing day, open-ended, with no idle-fee adjustment. Signing milestones become due on registration, stage milestones when the project completes that stage (even if before registration), date milestones on their date; accounting gets a bell and invoices by hand until M8. Changing milestones after approval (`sales.milestone.write`) is not built yet: deferred to M8 with the statements from milestones. The Legal task is found by its generated title.
- **Later phases (4 to 7):** no `offer_approval` table (the decision lives on the frozen offer version); milestones as table `contract_milestone` with an M8 statement hook; registration writes `register.contract` through register's public API in the same transaction; a `VatPolicy` port and VAT line kind `project_work`; `sales.contract.registered.v1` replaces `sales.contract.signed.v1`; register refuses units on non-servicing contracts.

### ADR-060
**Management overview and reporting design (M7, plan `.claude/plans/m7-management-overview.plan.md`, built under Max's "Skip m5 and move up to m8 incl" of 2026-12-13; plan questions use their stated defaults until Max answers).**
- **Published views:** each module publishes read-only `v_public_*` views in its own migration (a column contract, no personal or bank data, `SELECT` only for `lift_app` and `lift_readonly`). `reporting` reads nothing else; `pnpm sql:check` in CI enforces it for every new migration.
- **Materialized views and refresh:** schema `reporting` holds materialized views over those views, refreshed as a whole through the `SECURITY DEFINER` function `reporting.refresh_all()` (the migrating role owns the views; `lift_app` can't refresh them itself). One refresh at a time (advisory lock, a second call is skipped); concurrent after the first fill so readers never wait; each run logged in `reporting.refresh_run`. Triggers: a month closed or reopened, nightly, and on request.
- **Freshness:** queue counts (problems) are read live from the plain views; trends, debtors and the forecast come from the materialized views and show "as of" the last successful refresh. Overdue is always judged on today's date at read time, never stored.
- **Permissions:** `reporting.overview.read` (sensitive) opens the page and `reporting.refresh` refreshes on request (management by default); each card also needs its source module's read permission.
- **Who reads the views (phase 2 reviews):** `lift_readonly` only the views of counts (no per-client rows: it has no permission model); in code only `reporting/db` reads published and reporting views (`pnpm sql:check`). Changing a published view that a reporting view depends on drops and recreates the dependent reporting views in the same migration (and re-applies the grants).
- **Definitions (defaults until Max answers):** creditors = credits owed to clients, open supplier orders (counts; no amounts before M8) and last month's outgoing payments by bank category; budget forecast = contracted net servicing fees + receivables not yet overdue + sales milestones − the 3-month average of categorized spending, for the current month and the next two, with overdue shown apart as "at risk". OQ-08 stays on its default (no legislation tracking; the brief shows the next dated VAT rule change).

### ADR-061
**Extended accounting design (M8, plan `.claude/plans/m8-extended-accounting.plan.md`, built under Max's "Skip m5 and move up to m8 incl" of 2026-12-13; plan questions use their stated defaults until Max answers; this ADR grows with the phases).**
- **Milestone documents (phases 1-2):** a due milestone of a registered installation or supply contract becomes one approved statement (`source = 'milestone'`, one `project_work` line, shared `SW-YYYY-NNNNN` numbering) and its own approved invoice, issued once by accounting (`billing.statement.approve` + `billing.statement.generate` + `sales.contract.read`). Milestone documents never enter the monthly client invoice (ADR-037 still holds for servicing) and every month query of billing filters `source = 'period'`; month close still counts them (an issued milestone invoice must be uploaded or exported before the month closes).
- **Amounts:** milestone amounts are gross; engine `billing-milestone@1` splits out VAT with the `project_work` rule for the building's type on the issue date. If that rule's treatment or rate differs from the one the offer was priced with, issuing is refused (`vat_changed_since_offer`): sales re-prices instead of billing silently changing the total.
- **Links and locks:** billing locks the period key, then the milestone row (through sales' public API), inserts the statement and invoice, and sales records the statement on the milestone in the same transaction (`linkMilestoneStatement`). Foreign keys run both ways; a deferred trigger checks they agree. The database fixes a milestone once due (amount, label, terms) and refuses a date moved to today or earlier.
- **Corrections:** a milestone statement is not recomputed or given extra charges (`milestone_statement`); the plan's correction branch is deferred until accounting needs one (a wrong amount is changed on the contract before the milestone is due). Reproduction (`pnpm billing:reproduce`) covers month statements; a milestone statement keeps its engine version and inputs hash.
- **Changing milestones:** `sales.milestone.write` (management) changes label, amount and a dated milestone's (future) date with a reason, while not due or invoiced; the amounts still add up to the contract total. The due kind and stage stay as offered, since a changed trigger could skip one already passed. Milestones are not added or removed after approval.
- **Document email (phase 3, OQ-20 default):** outgoing only, plain text, through `notifications.deliver` (at least once, 5 retries); each document template fixes who may send it, whose files it attaches (read in the worker under the template's read permission, hash-checked, at most 10 MB together, checked again before queueing), the data its text may show and what it may be about. Reply-To is the company email; replies land in the company mailbox, not the platform. Delivery rows are the sent-mail log; errors keep no address; a final failure rings `billing.email.failed`. No invoice PDF is attached (the fiscal invoice lives in e-Factura).
- **Sending (phase 4):** one email per live invoice (a client's month, or one milestone) to each address from register: active contacts marked "receives documents", else the client's email; in the client's document language (ro or ru). An invoice goes only once it is in e-Factura (uploaded, exported, signed or delivered) and every statement PDF exists; otherwise it is listed with the reason (`invoice_not_sent`, `pdf_pending`, `no_address`). Sending is a manual action after upload: the month's send skips invoices already emailed (`already_sent`, so a second tab or person doesn't mail the client twice), a statement's own send is a deliberate resend; every send is logged; at most 1000 emails per request; the confirm dialog lists the addresses; the audit row keeps counts only; readers without `billing.email.send` see addresses masked in the log. Invalid stored addresses are left out. Email stays at least once (ADR-039): a commit lost after SMTP accepted the mail sends it again.
- **Explicit-only permissions (phase 5, amends [ADR-045](#adr-045)):** `payroll.read`, `payroll.write` and `payroll.approve` are sensitive and explicit-only: never a role default, refused in role editing (`explicit_only_in_role`) and by a trigger on `identity.role_permission` (migration `0050`, `permission.explicit_only`), not in the Global Admin's automatic set, held only through an active grant. Only a holder of `identity.role.manage` grants them, never to themselves; they can't be revoked, only the grant removed (any user manager may remove it) (`explicit_only`). Grants of these codes apply to a Global Admin too (other overrides still don't). Permission-holder lists follow the same rule; audit history of `payroll_*` entities needs `payroll.read` besides `audit.read`. Why role managers only: an admin with `identity.user.manage` could otherwise hand salaries to a colleague. Who holds payroll access is not secret: the grant's audit row on the user is visible to `audit.read` holders (no amounts or names of employees are in it).
- **Payroll (phases 5-6, OQ-06 default):** schema `payroll` (`0051`). Engine `payroll-engine@1` (pure): base = each dated monthly salary × calendar days employed under it ÷ days in the month, rounded half up per salary period; bonus = credited installations × the bonus rate in force on the month's last day; gross = base + bonus + leave + additions − deductions; net = gross − withholdings; no tax rates in code. A negative net blocks approval (`negative_net`); a missing salary, bonus rate or IBAN is a warning. The inputs hash covers what the computed lines depend on (month, rate, employees, salaries, credits), not manual lines, so a month is stale (`payroll_stale`) only when those change; regeneration replaces computed lines and keeps manual ones. Installations are credited by the accountant from the projects whose installation stage was completed in the month (`projects.listCompletedInstallations`, needs `projects.read`), suggested from installation-task assignees linked to employees; once per project and employee. Salaries and the bonus rate are appended, never edited, and never start inside an approved or paid month (`payroll_month_frozen`). Approve, reopen (with a reason) and paid take the version the user saw. Approval freezes who is paid (name and IBAN per employee, `payroll_month.payees`, `0052`): pages and exports of an approved or paid month read that, so a later edit of an employee can't redirect it; approval also needs an IBAN for everyone with a positive net (`missing_iban`). Adding or voiding a line and adding or removing a credit bump the month's version, so an approval made against an older view is refused (`stale_payroll_month`); employee edits take the same advisory lock as generation and approval. Credits need the employee employed in the month (`employee_not_employed`). The XLSX export (approved or paid months only, `payroll.read`, read in one repeatable-read snapshot) has a 1C sheet and a bank sheet and is audited; strings are written as text cells, never formulas. Audit rows carry ids, kinds, dates and counts, never amounts, names or IBANs. The billing engine's canonical JSON and civil-day helpers moved to `platform/calc` so both engines share them.
- **MSign (OQ-14 default, phase 8):** deferred. No `SignatureGateway` adapter or MSign SOAP client is built in M8; acts and contracts are signed outside the platform (on paper or in MSign directly) as today. OQ-14 only said MSign is possible (ADR-037); it comes back as its own plan if Max asks for it.
- **Demo data (phase 8):** `db:seed` adds `Demo:` document contacts, a due milestone of the registered demo contract, five `Demo:` employees and a draft payroll month (`scripts/seed/demo-accounting.ts`). The seed's actor holds the payroll codes in code only; no user gets a payroll grant from it.
- **Documents:** the PDF is a Forma 2 act variant ("Lucrări de instalare a ascensoarelor" / "Монтаж лифтов") with the site address; the e-Factura row code for `project_work` is "LM" until the OQ-04 spike confirms it.

### ADR-062
**Company directory finalize: build it now. Decided by Max 2026-12-13 ("Company directory finalize").** Amends [ADR-046](#adr-046), whose "after Phase 5" it supersedes; the rest of ADR-046 stands.
- The parked work from branch `claude/m1-company-directory` (draft PR #5) is ported onto the platform, not merged (it forked from an old M1 base): module `companydir`, the ASP adapter and fake, the `companydir.sync` worker job and queue, env `ASP_REGISTER_PAGE_URL` and `COMPANYDIR_SYNC_CRON`. Its migration `0021` is regenerated as `0053_companydir_core.sql` with the same hand-written grants, cross-schema FK and fillfactor.
- Permissions: `companydir.read` (office roles, not technician or installation) and `companydir.sync` (admin) are new codes, so the catalogue sync adds them to the existing built-in roles once (ADR-045); the Global Admin gets both. Neither is sensitive or explicit-only.
- **Search (plan step 5).** The parked design (one GIN trigram index, `LIKE '%q%' OR name_norm % q` sorted by rank) had p95 188 ms on the real file, driven by short and common words, because every match was sorted. Now every query reads a bounded number of index rows: IDNO and legacy-code prefixes and name prefixes come from btree `text_pattern_ops` indexes in index order (`ORDER BY ... USING ~<~ LIMIT n`); when prefix hits don't fill the limit, a GiST trigram index (`gist_trgm_ops(siglen = 1024)`) gives the nearest names by word similarity (`ORDER BY q <<-> name_norm LIMIT n`), filtered to names that contain something like one of the two longest query words (`word <% name_norm`); the two scans run at the same time. Ranking is pure TypeScript (`companydir/engine/rank.ts`): same name, prefix, a word starting with the query, similar names (word similarity at least 0.4); then active, in liquidation or insolvent, liquidated, removed. Endpoint `GET /api/v1/companydir/search` (limit clamped to 20).
- Measured on 305,000 synthetic names (`tests/integration/companydir-search.test.ts`, opt-in with `COMPANYDIR_BENCH_ROWS`): p50 under 1 ms and p95 about 25 ms (names only about 26 ms) over a mix of 2-character, common-word, person, full-name, typo, Cyrillic and IDNO queries; Max checks the real file with `COMPANYDIR_SAMPLE_FILE`.
- The streaming XLSX reader reads the file again when ExcelJS loses the workbook part before yielding a sheet (about 1 read in 75 of ExcelJS-written files; `platform/spreadsheet`).
- **Alternatives considered:** keep GIN and tune the threshold (still sorts every match of a common word); a KNN scan on the whole query (on long or rare names it reads most of the index, 40 to 70 ms); a separate words table (another table to keep in step for a gain the two-phase query already gives); an external search engine (ADR-046).

## Open decisions

OQ-01 to OQ-18 keep the numbers of the architecture's original open-question list; OQ-19 onward are new; answered questions move into their ADR (OQ-19 is now ADR-019, OQ-09 is ADR-026, OQ-27 is ADR-028, OQ-02 is ADR-006, OQ-18 is ADR-018; OQ-01, 05, 06, 07, 10, 11, 12, 14, 17, 20, 21, 24, 25 and 26 are ADR-037). **Blocks** says which milestone can't finish without an answer. Each default lets work start; changing it later changes data, not structure.

| # | Question | Blocks | Default until answered | Owner |
|---|---|---|---|---|
| OQ-03 | (Narrowed by ADR-037: residential service fees VAT-free, commercial plus VAT.) Are stored fees net amounts? Are spare parts in residential buildings VAT-exempt? Which XSD VAT codes for exempt lines? | M2 | Net fees; accountant enters spare-part VAT rules before first run | Accountant |
| OQ-04 | e-Factura details (the account is connected through a settings form, ADR-037; guide received, see ADR-037; still open: production endpoint, rate limits, the VAT-exempt code for residential lines, the correction procedure): test environment, who assigns series/number, correction procedure, supplier-reference field, rate limits, VAT rounding rule | M2 | Build to XSD; spike with a real API user before M2 | Developer + accountant |
| OQ-08 | "Automatic tracking of legislation changes": news feed or automatic rule updates? | none (M7) | VAT as data edited by accounting; no automatic updates | Max |
| OQ-13 | Production object storage (MinIO is no longer distributed; local uses RustFS, [ADR-038](#adr-038)) | Phase 5 | Managed S3-compatible service chosen with hosting | Developer |
| OQ-15 | STT quality for RO/RU technical speech | M5 | Bake-off on 30 to 50 real voice notes | Developer + servicing |
| OQ-22 | (Layout known from Max's samples, ADR-037: Forma 2, unnumbered. Numbering decided by ADR-049: `SW-YYYY-NNNNN` in the footer.) The accountant checks the field layout of the generated PDF | M2 PDF | Forma 2 layout from the samples | Accountant |
| OQ-23 | PRD success-metric numbers still marked TBD (billing time, correction rate, adoption); the target process is decided (ADR-037) | M2 sign-off | Proposed values in the PRD | Max + accounting |
