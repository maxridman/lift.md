# M1 · Access, register and QR stickers

Status: **draft, awaiting Max's confirmation.** No M1 code is written until Max confirms this plan (CLAUDE.md workflow step 1).

- **Date:** 2026-12-11.
- **Rebased onto M0:** the earlier draft (`/mnt/project-files/plans/milestone-1-plan.md`, written before M0) had 13 phases. Its scaffold, CI, design-system and i18n phases are already done in M0, so they are dropped here.
- **Sources:**
  - [ROADMAP M1](../../docs/ROADMAP.md#m1-access-and-shared-register--qr-stickers), which holds the scope and acceptance criteria;
  - DATABASE sections 2, 3 and 6, SECURITY, API, ARCHITECTURE sections 3 to 6, TESTING section 5;
  - ADR-006, ADR-018 and ADR-021 to ADR-035.

## What M0 already gives us

Nothing in this list is rebuilt in M1.

- **Toolchain and CI:** Next.js 16.5.1, TypeScript 6.0.3, pnpm 12.29.0, Drizzle with the migration runner, and Postgres 17 in Compose. CI covers lint, types, unit, integration, e2e with axe, the production build without preview code, the audit and secrets scan, and the image build.
- **UI:** the whole `src/ui` kit, the app shell, DataTable with URL state, the form patterns, ro, ru and en, and the brand (ADR-035).
- **Platform pieces:** `env` (Zod), `money`, `dates`, `pagination` (keyset cursor), and `prefs` (a cookie store with the `PrefsStore` interface), plus security headers in `next.config`.
- **Stubs that M1 replaces:**
  - `platform/actor`, which has the real `ActorContext`, `can` and `authorize` signatures and the 10 roles and permission catalog, but uses a stub session;
  - the preview screens for clients, client detail, elevators and elevator detail, which become real pages;
  - the dev role switcher, which is preview-only and stays that way.

## Scope

**In scope.** These are the ROADMAP M1 scope and deliverables, unchanged:

- **Platform:**
  - MinIO, Gotenberg and Mailpit in Compose;
  - module schemas and the least-privilege database roles;
  - the kernel: tx, uuid v7, clock, `runAction`, problem+json, the redacting logger, AES-GCM, the outbox, processed events, idempotency, rate limiting and a nonce CSP;
  - the `worker` with pg-boss and the outbox relay;
  - the database `PrefsStore` and saved views;
  - global search over real records.
- **Modules:**
  - identity, audit and register;
  - documents (file table, object storage, the label PDF);
  - notifications (auth emails only);
  - servicing (`qr_scan` only).
- **QR:** a tag is issued automatically per elevator, with bulk issue and rotation, `/e/{token}`, the scan log, the mobile elevator page and the A4 label sheet.

**Out of scope:**
- idle periods, parts, the service log, uploads and history on the QR page;
- billing, statement PDFs and in-app notifications;
- Telegram, API keys and technician row scoping;
- any hosted environment (ADR-028).

## New dependencies

All of these are already named in ARCHITECTURE section 2. I checked their versions on npm on 2026-12-11.

| Package | Version | Use |
|---|---|---|
| better-auth | 1.7.30 | sessions, email and password, admin, two-factor |
| pg-boss | 12.41.0 | worker queues |
| nodemailer | 10.6.6 | `Mailer` SMTP adapter (Mailpit locally) |
| @aws-sdk/client-s3 + s3-request-presigner | 3.1189.0 | `ObjectStorage` adapter (MinIO) |
| exceljs | 4.4.0 | `SpreadsheetReader` for the import, worker only |
| qrcode | 1.5.4 | label sheet |
| pino | 10.4.0 | logger with redaction |
| file-type | 22.3.0 | upload type sniffing |
| uuid | 14.0.3 | uuid v7 in the application, because Postgres 17 has no native v7 |

Docker images are pinned by version tag. MinIO is pinned to one release, because its licence terms have changed (OQ-13).

## Local demo on Max's computer (added 2026-12-11)

Max will test the MVP on his own Windows PC first; nothing is hosted (ADR-028).

- **One command** (`docker compose --profile demo up` from PowerShell, Docker Desktop with WSL 2) starts the app, worker, Postgres, MinIO, Mailpit (catches every email, inbox at `localhost:8025`) and Gotenberg; the app is at `localhost:3000`. Images build locally from the repo; no registry account is needed.
- **Demo seed and first admin**: `pnpm db:seed` equivalent inside the container, plus a reset command that wipes and reseeds. Real data imported by Max stays on his machine.
- **Start guide** `docs/LOCAL-DEMO.md` for Windows (install, start, stop, reset, update, where emails appear), with screenshots.
- **Phone scanning over Wi-Fi**: a local Caddy with its own certificate authority serves `https://<pc-name>.local` so secure cookies work on the phone; the guide explains trusting the certificate once on the phone.
- **Demo checkpoints** after phases 6 (login, 2FA, users), 9 (register), 10 (import of Max's real Excel) and 11 (print and scan stickers). Each ends with a "ready to try" note listing what to check.
- Built in phase 1 (Compose profile), extended in phases 5, 10 and 11, documented in phase 12. DEPLOYMENT.md owns the details.

## Phases

Each phase is test-first: the tests in the "Tests first" column are written before the code. Each phase ends green on lint, types and its tests, and is committed and pushed on its own. The work goes on a new branch made from `claude/project-thread-uvz78f`, with one PR to the M0 branch per two or three phases, so you can review as it goes.

| # | Phase | Tests first | Done when |
|---|---|---|---|
| 1 | **Database foundation.** Schemas per module, database roles (`app` without DDL, `migrator`, `readonly`), extensions (`btree_gist`, `citext`, `pgcrypto`), a template database per integration test, Compose gains MinIO, Gotenberg and Mailpit | migrations apply to an empty database and a second run is a no-op; no drift between Drizzle and SQL; the `app` role cannot run DDL; a nested transaction rolls back with its parent | the harness runs the same on native PG and in CI |
| 2 | **Platform kernel and audit.** `tx`, `uuid` v7, `clock`, `runAction` + `ActionResult`, problem+json with stable codes, the pino logger with redaction, AES-GCM, the outbox, `processed_event`, idempotency keys; `audit.record` and `history`, append-only | Zod error gives 422, `Forbidden` gives 403, an unknown error gives 500 with no detail; secrets are redacted; AES-GCM round-trips and detects tampering; idempotency replay, key reuse, in-flight and short keys; an outbox row rolls back with its tx; `audit_log` cannot be updated or deleted | kernel coverage at least 90 % |
| 3 | **Identity core.** Better Auth tables with uuid ids, roles and the catalog seeded from code, user permission overrides, the resolver; the real `getActor` replaces the M0 stub | effective permissions = (role ∪ active grants) minus active revokes, with expiry boundaries and a fast-check property; the seed is idempotent; a banned user or an expired session gives no actor | 100 % branch coverage on the resolver |
| 4 | **Worker, outbox relay, Mailer and auth emails** | with two relays at once each event is published exactly once; duplicates are skipped; failures are recorded with retries; the set-password link is stored encrypted and sent by the worker, never inside the request | one outbox row goes end to end to Mailpit |
| 5 | **Auth flows and the proxy.** A spike on Better Auth step-up 2FA comes first. Login, TOTP setup and verify, backup codes, set-password, reset; per-role session lengths; 2FA forced for admin, accounting and management; rate limiting; nonce CSP; first-admin CLI | a 2FA role without TOTP reaches only setup, and its actions return 403; a technician is not forced; deactivation ends sessions at once; the 12 h idle timeout; sign-up and impersonation are blocked; the 6th failed login gives 429; open-redirect values in `next` are refused | the first admin logs in with TOTP in ro, ru and en |
| 6 | **Admin users and the permission matrix** (`/admin/users`, built from `src/ui`) | a sensitive grant needs a reason and 2FA within 15 minutes; an expiry in the past is refused; the set-password link lasts 24 h; the last admin cannot be removed; every exported mutating function refuses an actor without the permission (permission coverage test) | an admin creates an accountant, who completes onboarding |
| 7 | **Preferences in the database.** `PrefsStore` on Postgres (theme, language, sidebar, density, table columns, saved views); the cookie stays as a first-paint cache | the preferences follow the user to a second browser; saved views are per user and per table | the M1 preference criterion passes |
| 8 | **Register domain.** Clients, bank accounts, contacts, buildings with a type, elevators, contracts, contract units, fee versions; services and the list API. Can run alongside phases 4 to 7 | IBAN mod-97 and IDNO checks with properties (a failed IDNO check is a warning until OQ-07 confirms the rule); exclusion constraints refuse overlapping coverage and fee periods, while adjacent and open-ended ranges are allowed; a fee starts on the 1st; one primary IBAN per client; changing a building's type needs `register.building.set_type`; every change is audited | services at least 80 %, every constraint has a test |
| 9 | **Register UI.** Real clients, client detail, elevators, elevator detail, buildings and contracts pages, built from the approved M0 screens; the fee is visible only with `billing.read` or `register.fee.write`; global search over real records; the preview screens they replace go to the delete-zone | 401 and 403 on the list API; keyset cursors round-trip; the limit is clamped to 200; MoneyInput reads "1 234,56" as 123456 bani; axe in both themes | the chain from client to fee can be entered in the UI |
| 10 | **Files and XLSX import.** The `documents.file` table, the `ObjectStorage` port with a MinIO adapter and a fake; an import template, a dry run in the worker, a report and commit | the dry run writes nothing; each error names sheet, row, field and code; commit is refused while errors remain; re-importing reports "unchanged"; changing one cell gives one update; size, type and row limits | 600 elevators validate and commit in under 30 s |
| 11 | **QR stickers.** Tags issued automatically and in bulk, rotation, `/e/{token}`, `servicing.qr_scan`, the mobile elevator page with register data, the A4 label sheet (24 per page) through Gotenberg | token format and uniqueness, one live tag per elevator; atomic rotation, where two rotations at once conflict; a logged-out scan shows only the phone number; a revoked scan shows "sticker replaced" and logs nothing; 403 without `register.read`; the `qr` rate limit; `printed_at` is set only on printed tags | a scan in the mobile e2e test opens the elevator page |
| 12 | **Hardening.** The six e2e journeys (TESTING section 5), the security review, an idempotent dev seed, README, PROGRESS, docs synced | admin onboarding with 2FA; grant and revoke a permission; enter the register chain; an import cycle; QR scan and rotation on a phone in ru; deactivate a user | every M1 acceptance criterion in ROADMAP is ticked with its test |

**Order:**
- Phases 1, 2 and 3 run in order.
- Phase 4 needs 2. Phase 5 needs 3 and 4. Phases 6 and 7 need 5.
- Phase 8 needs 3. Phase 9 needs 5 and 8. Phase 10 needs 4 and 8. Phase 11 needs 5, 8 and 10.
- Phase 12 comes last.

## Docs that move with the code

| Phase | Docs |
|---|---|
| 1 | DATABASE section 10 and DEPLOYMENT (new Compose services and env variables in `.env.example`) |
| 2 to 5 | API (problem codes, auth routes) and SECURITY (CSP nonce, rate-limit classes) |
| 6 and 9 | UI-COMPONENTS for any new pattern, such as the permission matrix |
| 9 | the PROGRESS delete-zone, for the preview screens that are replaced |
| 12 | TESTING (coverage, journeys) and PROGRESS (status) |

## Verification for each acceptance criterion

Each ROADMAP M1 criterion maps to the phase test above that proves it. Phase 12 ticks the list in ROADMAP and PROGRESS with the test name next to each item.

Two criteria cannot be proved in this sandbox:
- **Real data matching your counts (OQ-07)** needs the real files.
- **CI green on `main`** needs your go-ahead to merge into `main`.

Both are reported as open, not ticked.

## Risks

- **Better Auth step-up 2FA** may not give a "verified within 15 minutes" time out of the box. The phase 5 spike settles it. If it can't, we keep our own `two_factor_verified_at` on the session (ADR-020 addendum).
- **ExcelJS maintenance** (last release Dec 2024): it is used only in the worker, behind `SpreadsheetReader`, with row and column caps.
- **No Docker daemon in the dev sandbox:** integration tests use native Postgres here and Compose in CI. MinIO, Gotenberg and Mailpit are exercised through fakes locally and for real in CI.
- **Size:** M1 is the largest milestone. Phases 1 to 7 (platform and access) and 8 to 11 (register and QR) are two natural review points.

## Questions for Max

None of these blocks starting. Each has a default that I use until you answer, as CLAUDE.md requires.

| # | Question | Default used | Blocks |
|---|---|---|---|
| OQ-25 | Login identifier for technicians and installers. Do they all have an email address? | Email login. Without an email, the admin hands over a one-time set-password link in person | field accounts at go-live |
| OQ-07 | Where today's register data lives (Excel? 1C?) and a sample file | Build the import template and engine first; on real data, check counts against your figures | the real-data criterion |
| OQ-21 | The domain printed on stickers (it can't change after printing) | `ops.lift.md`, configured via env | printing real stickers |
| OQ-20 | The email provider and sending domain | Mailpit locally; any SMTP provider later | real emails (hosting phase) |
