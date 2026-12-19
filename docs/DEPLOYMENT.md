# Deployment

*Owner of: environments, container services, configuration and secrets handling, health checks, logging, backups and restore, network exposure, the build and deploy pipeline, rollback, monitoring and the hosting selection criteria. Test gates inside CI are owned by [TESTING.md](TESTING.md#7-ci-gates); migration rules by [DATABASE.md](DATABASE.md#9-migration-strategy); security controls by [SECURITY.md](SECURITY.md). Status: **a dev/demo environment runs on Railway at `https://crm.lift.md` with demo data only ([ADR-051](DECISIONS.md#adr-051), section 11); production is not hosted.** The production hosting provider, server location and deployment platform are chosen in Phase 5 ([ROADMAP.md](ROADMAP.md#phase-5-infrastructure-and-production)) after the data-residency check; no paid infrastructure is provisioned before Max approves it ([ADR-028](DECISIONS.md#adr-028)).*

## 1. Portability rules

1. **Plain Docker.** Everything runs as Docker images under Docker Compose on a standard Linux VPS. The same images run locally, on staging and on production.
2. **No provider-specific runtime.** No Vercel or Cloudflare Workers features (edge runtime, ISR cache adapters, KV, hosted image optimisation); Next.js runs as a `standalone` Node.js server. Any provider-specific dependency needs Max's approval.
3. **Separate services:** `app`, `worker` (persistent background processes), `migrate` (one-shot) and `postgres`, plus supporting services. The worker runs long jobs and the e-Factura SOAP client, which is why a serverless platform does not fit.
4. **S3-compatible storage only,** through the `ObjectStorage` port: RustFS in local Compose (ADR-038); Cloudflare R2 or another S3 provider later by configuration. Large files go directly from the browser to storage with presigned URLs.
5. **Deployment-platform neutral.** The Compose files work with plain `docker compose` over SSH from GitHub Actions and with Coolify or a similar Docker platform. When a platform supplies its own reverse proxy, our Caddy service is left out; the app sets its own security headers, so nothing depends on the proxy.
6. **Cloudflare later, optionally,** for DNS, CDN, TLS and WAF, and R2 for objects. The files host stays DNS-only (not proxied) or points at R2 directly, because proxied uploads are size-limited and field videos are large.

## 2. Environments

| Env | Where | Data | Integrations |
|---|---|---|---|
| local | developer machine: `docker compose -f docker/compose.yml up` (postgres, object-storage, gotenberg, mailpit) + `pnpm dev` + `pnpm worker:dev`. Max's Windows PC: the `preview` Compose profile now, the full app from M1 ([LOCAL-DEMO.md](LOCAL-DEMO.md)) | seed data (`pnpm db:seed`); `/ui-preview` mock data | fakes for every port |
| staging | a small VPS (about 2 vCPU, 4 GB) with the same Compose files plus `compose.staging.yml`; created in Phase 5 | anonymised copy of production, refreshed by the monthly restore drill | e-Factura test environment if SFS has one, otherwise fake; real bank sample files; Telegram test bot |
| production | a VPS of about 4 vCPU, 8 GB RAM, 160 GB NVMe, plus an encrypted data volume for object storage from M2 (field media 5 to 15 GB a month, [ARCHITECTURE.md](ARCHITECTURE.md#8-scalability-and-performance)); static IPv4; location per section 10 | real | real |

`/ui-preview` runs locally and, from Phase 5, as a separate preview image on staging built with `ENABLE_UI_PREVIEW=1`; the image promoted to production is always built without it ([FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#8-dev-only-surfaces)).

## 3. Services

| Service | Image | Notes |
|---|---|---|
| `caddy` (profile `edge`) | `caddy:2` | only on a plain VPS: ports 80/443; routes the app host to `app:3000` and the files host to `object-storage:9000` (only GET and PUT carrying a presigned signature) |
| `app` | `ghcr.io/maxridman/lift-ops:<sha>`, `node server.js` (Next standalone) | read-only root FS, non-root user, healthcheck `/api/v1/health` |
| `worker` | same image, `node dist/worker.js` | pg-boss jobs, outbox relay, SOAP clients; holds integration certificates when needed (M1); since ADR-072 also the print gateway for Zebra printers on `PRINT_GATEWAY_PORT` (8080; health `GET /health`), public only through the edge proxy when a real printer is used |
| `migrate` | same image, `node dist/migrate.js` | one-shot: Drizzle migrations, the permission catalog, then pg-boss and its queues; `app` and `worker` start only after it completes successfully |
| `postgres` | `postgres:17` | internal network only; named volume; extensions `btree_gist`, `citext`, `pg_trgm`, `pgcrypto`; group roles `lift_app`, `lift_readonly` created by migration `0002` (logins are created by the deployment, [DATABASE.md](DATABASE.md#10-database-roles-and-seed-data)) |
| `backup` (Phase 5) | same Dockerfile, target `backup` (`FINAL_STAGE=backup` on Railway): source and dependencies without the Next build, plus the PostgreSQL 17 client from apt.postgresql.org; `tsx scripts/backup.ts` | nightly cron, exits when done: sealed `pg_dump` and a sealed mirror of the files bucket to the off-site bucket (section 7) |
| `object-storage` | `rustfs/rustfs:1.0.7` locally ([ADR-038](DECISIONS.md#adr-038)); production storage chosen in Phase 5 (OQ-13) | S3 API on 9000, console on 9001 (localhost only); private buckets: `imports`, `labels` (M1); `media`, `statements`, `efactura-raw` (M2); CORS allows PUT from the app origin |
| `gotenberg` | `gotenberg/gotenberg:8.40.0` | internal only (localhost:3001 in local dev), 1 GB memory limit (M1). PDFs need Chromium 131+ (`@page` margin boxes for the statement footer). The worker inlines the brand fonts from `node_modules/@fontsource*` (`platform/html/fonts.ts`), so PDFs render from the worker image only |
| `demo-*` (profile `demo`, local only) | `lift-ops-app:local` and `lift-ops-tools:local`, built from `docker/Dockerfile` (targets `runtime` and `tools`) | Max's local demo ([LOCAL-DEMO.md](LOCAL-DEMO.md)): `demo-secrets` writes throwaway `BETTER_AUTH_SECRET` and `CREDENTIALS_MASTER_KEY` into a volume once (nothing in Git), `demo-migrate` runs `tsx scripts/migrate.ts`, then `demo-app` and `demo-worker` start; `demo-tools` runs one-off commands such as `tsx scripts/admin-create.ts`. Uses the Postgres owner role, which is acceptable only on a local PC |
| `mailpit` (local only) | `axllent/mailpit:v1.35.0` | catches all local email: SMTP on 1025, inbox at http://localhost:8025 |
| `telegram-bot-api` (M5) | self-built or community image | internal; shares a volume with the worker for file pickup |
| `clamav` (M5, built) | `clamav/clamav:1.5.5`, config `docker/clamav/clamd.conf` (stream limit 250 MB) | internal port 3310 only; about 1.5 to 3 GB RAM; signatures kept on a volume and updated by freshclam inside; the worker's `CLAMD_URL=tcp://clamav:3310` |

## 4. Configuration and secrets

- Every variable is listed with a safe local default in **`.env.example`**, the only env file in Git. Startup validates the environment with Zod (`src/platform/env.ts`) and refuses to start on a missing or malformed value.
- Locally, values come from `.env` (git-ignored). On servers they come from Docker secrets (`/run/secrets/*`) or the deployment platform's secret store, never from files in the repository, images or logs.
- Secrets are never pasted into issues, PRs, docs, logs or AI sessions; Claude sessions work with `.env.example` only ([SECURITY.md](SECURITY.md)).
- Integration credentials (e-Factura API user, bank aggregator, speech-to-text and LLM keys) are not environment variables: admins enter them in the app and they are stored encrypted with `CREDENTIALS_MASTER_KEY`.

| Variable | Purpose | From |
|---|---|---|
| `APP_ENV` | `local` (default), `staging` or `production`. `NODE_ENV=production` is also the staging build, so only `APP_ENV=production` switches on the production rules: app (at server start, `src/instrumentation.ts`) and worker refuse to start, naming the variable but never its value, unless `APP_URL` and `QR_BASE_URL` are https, `BETTER_AUTH_SECRET`, `CREDENTIALS_MASTER_KEY`, `MAIL_FROM`, `S3_ENDPOINT` and `GOTENBERG_URL` are set, `SMTP_URL` is not Mailpit or localhost, `EFACTURA_GATEWAY=soap`, the S3 keys are not the example ones, `ENABLE_UI_PREVIEW` is off, and `DATABASE_URL` connects as `DATABASE_APP_LOGIN` | Phase 5 |
| `DATABASE_URL` | Postgres connection for the app role (`lift_app`) | M0 |
| `DATABASE_MIGRATE_URL` | owner role, used by `migrate` only (`scripts/migrate.ts`; unset locally, where migrate uses `DATABASE_URL`) | M0, read since Phase 5 |
| `DATABASE_APP_LOGIN`, `DATABASE_APP_PASSWORD` | migrate only: with the password set (at least 24 characters), migrate creates the app login (default `lift_app_login`, member of `lift_app`) or sets its password on every run ([DATABASE.md](DATABASE.md#10-database-roles-and-seed-data)); `DATABASE_URL` of app and worker uses that login | Phase 5 |
| `LOG_LEVEL` | pino level (`info` by default) | M0 |
| `ENABLE_UI_PREVIEW` | build-time flag: `1` builds `/ui-preview` into a preview image (never the production image) | M0 |
| `CLIENT_IP_HEADER` | `x-forwarded-for` (default; Caddy, first entry) or `x-real-ip` (Railway's edge, which does not set X-Forwarded-For). The only header trusted for the client address: login and QR rate limits and session records use it. Set it to what the proxy in front of the app overwrites, never to a header a client can send through | M2 |
| `APP_URL` | the app's public origin, e.g. `https://ops.lift.md`; Better Auth's base URL, trusted origin and the origin of emailed links. `https` turns on `__Secure-` cookies | M1 |
| `BETTER_AUTH_SECRET` | Better Auth signing secret, at least 32 characters (`openssl rand -base64 32`) | M1 |
| `S3_ENDPOINT`, `S3_REGION` (default `us-east-1`), `S3_BUCKET` (default `lift-files`, created on first use), `S3_ACCESS_KEY`, `S3_SECRET_KEY` | object storage (path-style; https in production). The app and the worker both need them; the server-action body limit is 11 MB (`next.config.ts`) for the 10 MB import upload | M1 |
| `S3_PUBLIC_ENDPOINT` | the storage address the browser uses for direct uploads and downloads (ADR-022); presigned URLs are signed for it and the CSP allows it (`img-src`, `media-src`, `connect-src`). Defaults to `S3_ENDPOINT`. Compose demo: `http://localhost:9000`. Production: https, on a different registrable domain from the app (Phase 5). The bucket CORS rules allow `APP_URL` only, so `APP_URL` must be set | M2 |
| `GOTENBERG_URL` | PDF rendering | M1 |
| `MAP_STYLE_LIGHT_URL`, `MAP_STYLE_DARK_URL` | app: background map styles for the elevator map ([ADR-071](DECISIONS.md#adr-071)), an https URL or a same-origin path; unset uses OpenFreeMap's public styles (`https://tiles.openfreemap.org/styles/positron` and `/dark`). Their origins join the page CSP (`connect-src`, `img-src`). The map's web worker is copied to `public/map/` (and pdf.js's to `public/pdf/`, [ADR-078](DECISIONS.md#adr-078)) by `scripts/map-assets.ts` before `next dev` and `next build`, and the runtime image copies `public/` | Elevator map |
| `MAP_TILES_KEY` | app: object key in `S3_BUCKET` of the self-hosted map of Moldova (a `.pmtiles` file, e.g. `map/moldova-20261214.pmtiles`; [ADR-071](DECISIONS.md#adr-071) phase 6). Set, the maps use `/api/v1/map/style/{light,dark}` and read tiles through `/api/v1/map/tiles`, so the browser calls no map host; unset, OpenFreeMap. An explicit `MAP_STYLE_*_URL` still wins. To refresh (twice a year is plenty): run the GitHub workflow "map tiles" by hand (manual trigger only; cuts Moldova, z0-14, out of the latest Protomaps build with go-pmtiles and attaches `moldova.pmtiles` to the prerelease `map-tiles`), download it, `pnpm map:tiles moldova.pmtiles --sha256 <hash from moldova.pmtiles.sha256>` with the environment's S3 variables (prints the new key), then set `MAP_TILES_KEY` to it. Switching back is unsetting it. Label fonts (Noto Sans, OFL) and icons (MIT) are committed in `public/map/fonts` and `public/map/sprites` | Elevator map |
| `GEOCODER_URL` | worker: address lookup for "Find missing pins" ([ADR-071](DECISIONS.md#adr-071)), an http(s) Nominatim base URL; unset uses the public server `https://nominatim.openstreetmap.org` (one request a second, enforced by the job). Only building addresses are sent | Elevator map |
| `SMTP_URL`, `MAIL_FROM` | outgoing email, required by the worker (`smtp://` with STARTTLS required, or `smtps://`; plain `smtp://` only to localhost or `mailpit`). Mailpit locally; provider chosen at hosting, [ADR-037](DECISIONS.md#adr-037) | M1 |
| `QR_BASE_URL` | origin printed on QR stickers, `https://qr.lift.md` ([ADR-037](DECISIONS.md#adr-037)); origin only, fixed before the first real print | M1 |
| `SERVICE_PHONE` | lift.md service phone, printed on stickers and shown to a logged-out scan (optional) | M1 |
| `CLAMD_URL` | worker only: clamd as `tcp://host:3310` (M5, ADR-063); unset means files are served without a malware scan (`skipped`) and the worker logs a warning | M5 |
| `TELEGRAM_BOT_TOKEN` | app and worker: the bot's token from BotFather (M5, ADR-063); unset means the bot is off (updates are still stored, nothing is sent). The app needs it too for the Telegram Mini App sign-in (ADR-066): without it `POST /api/v1/auth/telegram` answers 404 and `/tg` shows "Something went wrong". On Railway the app references the worker's (`${{worker.TELEGRAM_BOT_TOKEN}}`, set 2026-12-14) | M5 |
| `TELEGRAM_WEBHOOK_SECRET` | app and worker: 32 to 256 of `A-Z a-z 0-9 _ -`, the webhook's secret header; unset means the webhook answers 404 and the worker does not register it. Generate with `openssl rand -hex 32` | M5 |
| `TELEGRAM_BOT_USERNAME` | app: the bot's username without `@`, for the profile's "Open the bot" deep link; unset shows only the `/start <code>` line | M5 |
| `TELEGRAM_API_ROOT`, `TELEGRAM_FILE_ROOT` | worker: our own `telegram-bot-api` service (Bot API on 8081, file endpoint on 8082, private network, e.g. `http://telegram-bot-api.railway.internal:8081` and `:8082`). Both set raises the report file limit from the cloud's 20 MB to 200 MB (video, ADR-018). Unset means the cloud API | M5 phase 5 |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_STT_MODEL` | worker: ElevenLabs Scribe speech-to-text for voice notes, the bot's (M5 phase 6) and those recorded with a visit (queue `servicing.transcribe`, 2026-12-14); model default `scribe_v2`. Unset key: voice notes are not transcribed. Set on Railway `worker` by Max (2026-12-13) | M5 |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | worker: Claude sorts reports into suggestions (M5 phase 6; model default `claude-sonnet-5-5`). Unset key: each report becomes one "other" suggestion for the office. Set on Railway `worker` by Max (2026-12-13) | M5 |

**Telegram bot-api service (M5 phase 5).** Built from `docker/telegram-bot-api` (TDLib's server at a pinned commit plus nginx serving the downloaded files to callers holding the bot token; CI workflow `telegram-bot-api-image.yml` builds it when it changes). Variables: `TELEGRAM_API_ID` and `TELEGRAM_API_HASH` (my.telegram.org), `TELEGRAM_BOT_TOKEN`; a volume on `/var/lib/telegram-bot-api` (the server's state; downloaded media is deleted after a day); no public domain. About 0.5 GB RAM. Switching the bot to it, once: (1) deploy the service; (2) call `logOut` on the cloud API once (`https://api.telegram.org/bot<token>/logOut`), after which the cloud refuses the token for 10 minutes; (3) set `TELEGRAM_API_ROOT` and `TELEGRAM_FILE_ROOT` on the worker and redeploy it, which registers the webhook on the new server. Going back to the cloud: `logOut` on our server, then unset both variables.
| `GOTENBERG_URL` | internal Gotenberg for QR label sheets (app) and statement PDFs (worker, since M2 phase 8; read lazily, so the worker starts without it and only the PDF job fails); CI auth e2e runs it as a service | M1 |
| `CREDENTIALS_MASTER_KEY` | AES-256-GCM keys for secrets stored in the database, as `version:base64` pairs (`1:<key>,2:<key>`; the highest version seals, all open, so rotation adds a version first). Each key is 32 random bytes (`openssl rand -base64 32`) | M1 |
| `ASP_REGISTER_PAGE_URL`, `COMPANYDIR_SYNC_CRON` | company directory ([ADR-046](DECISIONS.md#adr-046), [ADR-062](DECISIONS.md#adr-062)): the ASP open-data page the worker reads (HTTPS on `www.asp.gov.md` only: startup refuses another host, and the worker's allowlist is pinned in code), and the daily check at 06:00 Europe/Chisinau by default; empty turns the scheduled run off. The cron is checked at startup: five fields (minute 0-59, hour 0-23, day 1-31, month 1-12, weekday 0-7) of numbers, `*`, ranges, steps and lists, no names, and at most hourly (the minute must be one number). If pg-boss still refuses the schedule, the worker logs the error and runs without it. The worker needs outbound HTTPS to `www.asp.gov.md`; it skips days 1 to 3 of the month and downloads only a changed file (up to 200 MB, to the temp folder, deleted after the run) | company directory |
| `TENDER_FEED`, `TENDERS_SYNC_CRON` | public tenders ([ADR-095](DECISIONS.md#adr-095)): `mtender` makes the worker read MTender's public OCDS API (`https://public.mtender.gov.md`, host pinned in code, no key), `fake` serves the recorded processes in `tests/fixtures/mtender` (local demos, e2e), `off` (default) runs nothing. The read runs once a day (Max 2026-12-19) at 07:00 Europe/Chisinau by default, checked like `COMPANYDIR_SYNC_CRON`; empty turns the schedule off and "Run Now" on Administration > Settings > Tenders still works. The worker needs outbound HTTPS to `public.mtender.gov.md` | tenders |
| `EFACTURA_GATEWAY` | `soap` (default) or `fake`: the e-Factura adapter ([ADR-054](DECISIONS.md#adr-054)). `soap` uses the API user saved under Billing, e-Factura settings (endpoint https on `*.fisc.md` or `*.sfs.md`; the password is sealed with `CREDENTIALS_MASTER_KEY`); `fake` keeps drafts in the worker's memory for demos and says so on every billing screen. Read by the app (which route to show) and the worker. The planned `INTEGRATIONS_MODE` switch was never built; each adapter has its own setting | M2 |
| `EFACTURA_ALLOW_FAKE` | `0` (default) or `1`. With `NODE_ENV=production` the app and worker refuse to start on `EFACTURA_GATEWAY=fake` unless this is `1`; the Railway demo sets both so demo invoices never reach SFS | M2 |
| `BACKUP_*` (backup service only) | `BACKUP_S3_ENDPOINT` (R2: `https://<account>.eu.r2.cloudflarestorage.com`), `BACKUP_S3_REGION` (default `auto`), `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_ENCRYPTION_KEY` (section 7), `BACKUP_PREFIX` (environment name, e.g. `production`), `BACKUP_HEARTBEAT_URL` (optional), `BACKUP_PG_BIN` (set by the image), `BACKUP_DATABASE_URL` (optional; else `DATABASE_MIGRATE_URL`, else `DATABASE_URL`). The service also reads the `S3_*` variables of the files bucket to mirror it. Validated by their own Zod schema (`src/composition/backup.ts`), not `serverEnv`, because the cron carries none of the app's settings; errors name the variable, never its value | Phase 5 |
| `MAIL_GATEWAY` | `off` (default), `gmail` or `fake`: the mail inbox adapter ([ADR-065](DECISIONS.md#adr-065)). `gmail` needs the two Google variables and `CREDENTIALS_MASTER_KEY` or the app and worker refuse to start; `fake` is an in-memory Gmail for local demos and e2e | M9 |
| `MAIL_ALLOW_FAKE` | `0` (default) or `1`. With `NODE_ENV=production` the app and worker refuse to start on `MAIL_GATEWAY=fake` unless this is `1` (the Railway demo) | M9 |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | the Internal OAuth web client from Max's Google Cloud project (M9 plan, "Google setup"); set only in Railway, never in chat or Git. The id must end in `.apps.googleusercontent.com` | M9 |
| `PRINT_GATEWAY_PORT` | worker only: the port of the print gateway for Zebra printers ([ADR-072](DECISIONS.md#adr-072)); default `8080`, `0` turns it off. The demo printer reaches it over loopback, so the demo needs no domain. A real printer needs a public HTTPS domain routed to this port (planned `print.lift.md`), and the worker then also needs `CLIENT_IP_HEADER` set like the app (`x-real-ip` on Railway), because the failed-login limit keys on it | QR printing |
| `PRINT_GATEWAY_PUBLIC_URL` | optional, `wss://…`: the address shown in the printer setup steps on the Printers page. Leave unset until the domain exists | QR printing |
| `SENTRY_DSN` | error reporting (provider and region chosen in Phase 5) | Phase 5 |

## 5. Health checks

- `GET /api/v1/health` ([API.md](API.md), which owns its response) returns `200` when the app can reach Postgres (and, from M1, object storage and the job queue), `503` otherwise. It reveals no configuration. Compose healthchecks and the uptime monitor use it.
- From M1, `queueLagSeconds` in that response shows a stalled worker; the uptime monitor alerts when it exceeds 5 minutes.
- Every deploy waits for `healthy` before it counts as done (section 8).

## 6. Logging

- pino JSON to stdout from app and worker, one line per event, with `request_id`, `actor_id`, `module` and `job` fields; secrets, tokens, passwords and personal data are redacted by the logger ([SECURITY.md](SECURITY.md)).
- The company register import (worker, queue `companydir.sync`) logs one info line per run phase with counts only (`company register sync started`, `company register sync phase` with `runId`, `phase`, `bytes`, `rowsRead`, `rowsApplied`, then `company register sync finished` with the outcome and a short `error`), so the Railway worker logs show where a run is; a failure also logs a warning with the error ([ADR-062](DECISIONS.md#adr-062), Max 2026-12-13). Deploy the web app and the worker together when `sync_run` changes (Railway does, from one branch): a new web app with an old worker leaves requests queued until they go stale after 20 minutes.
- Docker `json-file` driver with rotation (100 MB × 5). `docker compose logs` is enough at this size; a log stack (Loki and Grafana) is added only if searching becomes a real need.

## 7. Backups and restore

Built in Phase 5 (plan scope 5, [ADR-064](DECISIONS.md#adr-064)); restore steps in [runbooks/restore.md](runbooks/restore.md).

| What | How | Target |
|---|---|---|
| Postgres, first line | Railway volume backups of the Postgres service, daily (kept 6 days) and weekly (kept 1 month), set by Max in the Railway dashboard | Railway, same region |
| Postgres, off-site | `backup` cron service every night at 01:30 Chisinau (`30 23 * * *` UTC in winter; Railway cron is UTC): `pg_dump --format=custom` as the owner (`DATABASE_MIGRATE_URL`), streamed through AES-256-GCM (`src/platform/backup/sealed-stream.ts`, key `BACKUP_ENCRYPTION_KEY`) and uploaded in 16 MB parts to `<BACKUP_PREFIX>/db/<date>/lift-<date>-<time>.dump.sealed`. Kept: the newest 30 days, plus the first dump of each of the 12 months before them | Cloudflare R2 bucket, EU jurisdiction, its own API token (read and write on that bucket only) |
| Object storage | the same run copies every object of the files bucket that the mirror lacks, sealed, to `<BACKUP_PREFIX>/files/<key>.sealed`. App objects are write-once (keys end in a new UUID), so each is copied once. Copies are never deleted, so a file deleted in the app can still be restored. A file that fails to copy is retried the next night; the run still prunes old dumps, then reports the failure | same R2 bucket |
| Configuration | `docker/`, `.env.example` and this document in Git; secrets in Railway's variables | n/a |

- **Encryption.** Each file is `LIFTBK1\0`, a key version byte, a random 12-byte IV, the ciphertext and a 16-byte GCM tag. The header and the object's own key are authenticated data, so any changed byte, cut end, wrong key, or a sealed object moved or swapped to another key name fails the decrypt. `BACKUP_ENCRYPTION_KEY` uses the `CREDENTIALS_MASTER_KEY` format (`1:<base64>,2:<base64>`, highest version seals) but is a **different key**, kept by Max outside Railway too (password manager): without it the backups cannot be read. Rotation adds a version; older dumps still open while the old version stays listed.
- **Off-site bucket setup (Max, once).** In R2: an EU-jurisdiction bucket; an API token with Object Read and Write on that bucket only; a lifecycle rule "abort incomplete multipart uploads after 1 day" (a killed run leaves parts behind); and a bucket lock rule keeping objects for 30 days, so a stolen backup token cannot erase recent backups (the job only deletes dumps older than 30 days, so the rule never blocks it).
- **Database role.** The dump runs as the owner (`DATABASE_MIGRATE_URL`) unless `BACKUP_DATABASE_URL` is set. A read-only backup login (`pg_read_all_data`) is the better choice and is recorded as tech debt in [PROGRESS.md](PROGRESS.md); the child process gets only connection variables, never the bucket or encryption secrets.
- **Monitoring.** On success the job calls `BACKUP_HEARTBEAT_URL` (a Better Stack heartbeat, expected daily with a 2-hour grace); on failure it calls `<url>/fail` and exits 1, so both a failed and a missed night raise an alert.
- **Targets:** RPO 24 hours off-site (Railway's own backups cover the same day on the platform); files 24 hours; RTO 4 hours. **Monthly restore drill:** restore the latest off-site dump onto staging with the runbook, run a smoke test, and add a row to the runbook's drill log. First drill: 2026-12-13 locally (dump, decrypt, `pg_restore` into an empty database, same row counts; mirrored file restored; a wrong key refused; an existing output file kept).
- **Why not pgBackRest or restic** (the earlier plan): Railway's managed Postgres gives no WAL archive hook or sidecar, and restic would be a new binary and key format. The job uses only Node, the AWS SDK already in the app and `pg_dump`.

## 8. Build, deploy and rollback

```mermaid
flowchart LR
  PR[Pull request] --> CI[CI: lint, typecheck, tests,<br/>migrations, build, scans]
  CI -->|merge to main| IMG[Image :sha pushed to GHCR]
  IMG -->|automatic, from Phase 5| STG[Staging deploy + health check]
  STG -->|manual approval by Max| PROD[Production deploy + health check]
  PROD -->|health fails within 2 min| RB[Automatic rollback to previous :sha]
```

- **CI** (`ci.yml`) runs on every PR and push; its gates are in [TESTING.md](TESTING.md#7-ci-gates). On pull requests the auth e2e job runs only for sign-in, permission or shared layout changes, the CRM jobs skip docs-only and website-only changes, and "Website checks" runs only for `website/` ([ADR-073](DECISIONS.md#adr-073)); on `main` everything runs. "CI result" is the one check to require. On `main` it builds one multi-stage image (Next standalone and the worker bundle), tags it with the git SHA, scans it and pushes it to GHCR. Image builds start in M0; nothing is deployed until Phase 5.
- **Deploy** (`deploy.yml`): pull the image, run `migrate`, start `app` and `worker`, wait for `healthy`. Staging deploys automatically from `main`; production uses `workflow_dispatch` with a GitHub environment that requires Max's approval ([OQ-24](DECISIONS.md#open-decisions)). Deploys avoid days 1 to 3 of each month (billing close).
- **Production releases on Railway (Phase 5, [ADR-064](DECISIONS.md#adr-064)), replacing the `deploy.yml` design above while production runs on Railway:** the `production` environment's app and worker track the `production` branch, with Railway's "Wait for CI" on. A release is a PR from `main` into `production` that Max merges (merging is the approval; GitHub's required reviewers for environments are not available on private repos below Enterprise). `.github/workflows/release.yml` checks that the PR comes from `main` and fails on days 1 to 3 of the month, Chisinau time, both on the PR and on the push, unless the PR title carries `[billing-close-override]` (`releaseWindowProblem` in `platform/dates`, unit-tested with fixed clocks). The full CI runs on the release PR too. Staging (the `dev` environment) keeps deploying from `main`.
- **Rollback:** redeploy the previous image tag. Migrations follow expand/contract so the previous image still works with the newer schema ([DATABASE.md](DATABASE.md#9-migration-strategy)); a destructive "contract" step ships only after the release that stopped using the old shape.
- **Evidence:** each deploy records the image SHA, the migrations applied, the health result and the approver in the GitHub Actions run.
- **Least privilege:** the server pulls with a read-only registry token; CI deploys over SSH as a non-root `deploy` user allowed only to run Compose for this project; the database owner credential is available to `migrate` only; production secrets live in the GitHub `production` environment or the platform's secret store, never in secrets that PR builds can read.

## 9. Network exposure and monitoring

- The edge proxy (Caddy) must **overwrite** `X-Forwarded-For` with the client address, not append to it: the per-IP login limit and the `/e/*` sticker-scan limit read that header (`header_up X-Forwarded-For {remote_host}`). The per-account limit does not depend on it ([SECURITY.md](SECURITY.md#1-authentication)).
- The first admin: `pnpm admin:create --name "…" --email … [--locale ro]` against the migrated database, with the worker running to send the set-password email.
- Only ports 80 and 443 are public. Postgres, the object storage console, Gotenberg, the worker and ClamAV listen on the internal Docker network only; SSH is key-only and limited to admin IPs; the host gets unattended security upgrades.
- Error tracking (Sentry or a self-hosted equivalent, region chosen with the host) for app and worker, tagged with the git SHA.
- An external uptime monitor polls `/api/v1/health` every minute; scheduled jobs and backups send heartbeats so a missed run raises an alert.
- **SMS codes ([ADR-069](DECISIONS.md#adr-069)):** the worker needs outbound HTTPS to `api.sms.md` (host fixed in code). No environment variable: the sms.md API token and sender are entered under Administration, Settings, SMS and stored sealed with `CREDENTIALS_MASTER_KEY`. Max's part: sms.md contract and data processing agreement, 500 MDL deposit, sender name registration (1 to 2 days), then a test SMS to Orange, Moldcell and Unite numbers.
- Business alerts go to admins through notifications: dead-letter jobs, e-Factura submissions stuck in `unknown` for over 2 hours, backup failure, disk over 80%.

## 10. Hosting selection (Phase 5)

**Decided 2026-12-13 ([ADR-064](DECISIONS.md#adr-064)):** production runs on Railway in Amsterdam, as a `production` environment next to the `dev`/staging environment of section 11; OQ-10 closed (Law 195/2024 has no Moldovan storage rule). The criteria below were the inputs.

Chosen together with the deployment platform and any MCP integration, then recorded as an ADR. Inputs and checks:

1. **Data residency first:** a lawyer confirms what Moldova's personal-data law (Law 195/2024) requires for storing client and staff data and for transfers abroad ([OQ-10](DECISIONS.md#open-decisions)). The answer decides between a Moldovan and an EU data centre.
2. **e-Factura and MSign reachability:** a static IPv4 (MSign registers the caller's IP; e-Factura may too) and outbound SOAP access.
3. **Sizing** per section 2, with an encrypted volume for objects and room to grow.
4. **Backups** at a second, independent provider.
5. **Operations:** who holds the accounts (VPS, registry, error tracking, backups), the production domain, and who is on call ([OQ-21](DECISIONS.md#open-decisions), [OQ-24](DECISIONS.md#open-decisions)).
6. **Platform:** plain Compose over SSH from GitHub Actions, or Coolify on the same VPS; both use the same images and Compose files.
7. **Cost:** a monthly estimate goes to Max before anything is bought.

## 11. Railway dev environment

Max's dev/demo environment ([ADR-051](DECISIONS.md#adr-051)): Railway workspace "Max Ridman's Projects", project `lift-md-platform`, environment `dev`, all compute in `europe-west4` (Amsterdam). **Demo data only:** sign-in has no 2FA yet ([ADR-036](DECISIONS.md#adr-036)) and data residency (OQ-10) is open.

| Railway service | Source | Settings |
|---|---|---|
| `app` | GitHub `maxridman/lift.md`, `docker/Dockerfile` (`FINAL_STAGE=runtime`) | public at `crm.lift.md` (and its `*.up.railway.app` domain); health check `/api/v1/health`; 1 vCPU, 1 GB |
| `worker` | same repo and Dockerfile, `FINAL_STAGE=tools`, start `tsx src/worker/main.ts` | pre-deploy `tsx scripts/migrate.ts` (migrations, permission catalog, pg-boss queues); no public domain; 1 vCPU, 1 GB |
| `Postgres` | image `ghcr.io/railwayapp-templates/postgres-ssl:17`, volume at `/var/lib/postgresql/data` | private network only (no TCP proxy); database `lift` |
| `lift-files` | Railway Storage Bucket, region `ams` | private; the app streams downloads after its own permission check |
| `gotenberg` | image `gotenberg/gotenberg:8.40.0` | private, `http://gotenberg.railway.internal:3000`; 1 vCPU, 1 GB |
| `mailpit` | image `axllent/mailpit:v1.35.0` | catches every email; inbox on its `*.up.railway.app` domain behind basic auth (user `max`, password in the shared variable `MAILPIT_UI_PASSWORD`); SMTP on the private network only |
| `clamav` (M5, 2026-12-13; **stopped on dev** the same evening by Max's choice, worker `CLAMD_URL` empty; to turn it back on, set its memory limit to 3 GB, restart policy Always, redeploy, and set `CLAMD_URL` again) | image `clamav/clamav:1.5.5`; volume `clamav-db` at `/var/lib/clamav` (signatures, freshclam updates them inside) | private, `tcp://clamav.railway.internal:3310` (worker `CLAMD_URL`); the image's `/init` writes `CLAMD_CONF_*` variables into clamd.conf, so the limits of `docker/clamav/clamd.conf` are set there: `StreamMaxLength`/`MaxFileSize` 250M, `MaxScanSize` 400M, `AlertExceedsMax` yes, `ReadTimeout` 300, `CommandReadTimeout` 30; 1 vCPU, 3 GB |
| `telegram-bot-api` (M5, 2026-12-13) | GitHub repo, root directory `/docker/telegram-bot-api` (watch pattern the same folder); volume `telegram-bot-api-data` at `/var/lib/telegram-bot-api` | private only: Bot API `:8081`, files `:8082`; `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `TELEGRAM_BOT_TOKEN` reference the worker's (`${{worker.NAME}}`); 1 vCPU, 1 GB. Railway refuses a Dockerfile `VOLUME` line (PR 81) |

**Variables.** Environment-level shared variables hold the plain values and generated secrets; each service references them as `${{shared.NAME}}`:
- generated by Railway (never typed or stored elsewhere): `BETTER_AUTH_SECRET` (48 characters), `CREDENTIALS_MASTER_KEY` (`1:` + 32 random bytes in base64), `MAILPIT_UI_PASSWORD`;
- plain: `NODE_ENV=production`, `LOG_LEVEL=info`, `SMTP_URL=smtp://mailpit:1025` (the short name resolves on Railway's private network, so the mailer's local-catcher rule applies), `MAIL_FROM`, `GOTENBERG_URL` (app and, since M2 phase 8, worker), `EFACTURA_GATEWAY=fake` and `EFACTURA_ALLOW_FAKE=1` (app and worker, since M2 phase 10: the demo never reaches SFS), and `CLIENT_IP_HEADER=x-real-ip` (app, since M2 phase 12: Railway's edge sends the client address only in X-Real-IP).
- **service references are set on each service directly**, because a shared variable that references a service resolves to an empty string: `DATABASE_URL` → `${{Postgres.DATABASE_URL}}`; `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` → the `lift-files` bucket's `ENDPOINT`, `BUCKET`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` (the bucket accepts the adapter's path-style requests).
- per service: `APP_URL` and `QR_BASE_URL` (`https://crm.lift.md`) on `app`, which the worker references as `${{app.APP_URL}}`; `FINAL_STAGE`; `PORT=3000` on `app`, because Railway otherwise injects `PORT=8080` while the domains route to 3000.

**Deploys.** Both services follow the branch set as their source in Railway (check it after changing variables: a variable change once redeployed a service from the repository's default branch until the branch was set again) and redeploy on every push; the worker's pre-deploy migration must succeed before its new version starts. The app may start a few seconds before the migration finishes; migrations are expand/contract ([DATABASE.md](DATABASE.md#9-migration-strategy)), so that is safe. **Rollback:** redeploy the previous deployment of each service in the Railway dashboard (Deployments → ⋯ → Redeploy).

**One-off commands** (first admin, demo data) run from a temporary service built like `worker` (same variables, `FINAL_STAGE=tools`, restart policy "never") with the command as its start command, then the service is deleted. The first setup on 2026-12-12 ran `tsx scripts/admin-create.ts --name Max --email admin@lift.md --locale ro` and the demo seed (210 clients, 243 buildings, 628 elevators); the set-password email went to Mailpit. `pnpm db:seed` refuses `NODE_ENV=production`, so its one-off sets `NODE_ENV=development` for that run only.

**Domain.** `crm.lift.md` is a Railway custom domain: Cloudflare holds a CNAME `crm` → the target Railway shows, **DNS only** (not proxied), and a TXT `_railway-verify.crm`. Railway issues the certificate.

**Backups.** Railway volume backups of `Postgres` (when enabled in the service's Backups tab) are the only backups in this environment; it holds demo data, so the off-site pgBackRest setup (section 7) stays a Phase 5 task for production.

**Known limits of this environment** (fix before it holds real data): no 2FA; the app connects as the database owner, not `lift_app`; `X-Forwarded-For` comes from Railway's edge, whose handling of a client-sent header is not yet verified, so the per-IP login limit may be bypassable (the per-account limit still applies); Mailpit instead of a real SMTP provider; no uptime monitor or error tracking.

