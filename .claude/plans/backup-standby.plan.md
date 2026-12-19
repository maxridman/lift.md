# Plan: off-site backups, a standby CRM and a backup Telegram bot

Status: **proposed 2026-12-19, awaiting Max's confirmation.** Thread "Load real clients and elevators into CRM". Proposed ADR-095 (number checked against `main` at merge).

## Why now

Max is about to load the real register (194 clients, 613 elevators). On 2026-12-19 Railway showed **no backup schedule** on the Postgres service (one manual copy only, "before-demo-wipe-2026-12-18") and no `backup` service: if the Railway account or project were lost today, every record would be lost. The nightly off-site backup is already built (PR #64, `scripts/backup.ts`, `src/platform/backup/`, [restore runbook](../../docs/runbooks/restore.md)) but never deployed.

Max's decisions in the thread (2026-12-19, 10:26 to 13:02 UTC):

- Railway's own backups are not enough; keep a copy at another provider.
- A standby CRM at **another provider**, not a second Railway account; one that needs no server upkeep (managed platform, not a VPS).
- The standby is always reachable at its own address **`backupcrm.lift.md`**, so a disaster needs no DNS change for staff.
- The Telegram bot must keep working in a disaster: **two bots**, the backup bot sits silently in the same groups, and it **stores the messages it sees** so nothing sent during an outage is lost ("Да надо добавить в PR").
- Microservices: not needed (the modular monolith stays).

## Target picture

| Layer | Where | What |
|---|---|---|
| Live CRM | Railway, Amsterdam (`crm.lift.md`) | as today |
| First-line backups | Railway, Postgres service, Backups tab | daily (6 days) + weekly (1 month); **Max turns them on in the dashboard** (Railway MCP confirmations never reach him) |
| Off-site archive | Cloudflare R2, EU jurisdiction | nightly sealed `pg_dump` + sealed file mirror (built); 30 daily + 12 monthly; bucket lock 30 days |
| Standby CRM | **Render, Frankfurt** (default; DigitalOcean App Platform is the fallback) at `backupcrm.lift.md` | restores itself from R2 every night at 03:00 Chisinau; read-only with a "Standby, data as of <time>" banner; outbound integrations off |
| Backup bot | second BotFather bot, webhook to the standby | member of the maintenance and installation groups, silent; stores every update it receives |

Three independent companies: losing any one keeps the data.

## Scope

1. **Turn on what exists** (no code): Railway backup schedule (Max), R2 bucket + token + lifecycle + bucket lock (Max, with my step list), `backup` cron service on Railway (me), encryption key generated once and kept by Max in his password manager and on paper, Better Stack heartbeat (optional, free).
2. **Standby mode** in the app (`STANDBY=1`), one code base, no fork:
   - `platform/standby`: reads the mode; a server guard refuses every mutating server action and API write with problem `standby_read_only` (409) while the standby is passive; the shell shows a banner with the dump time.
   - Worker in passive mode runs only the restore and the capture; outbox relay, e-Factura, bank, company directory sync, mail, reminders, auto-close, STT/LLM calls and webhook registration of the main bot are off.
   - State that must survive the nightly restore lives in its own schema **`standby`** (`standby.state`: mode, activated_at/by, last restore, last dump time; `standby.capture`: captured Telegram updates). The dump on Railway excludes `standby`; the restore never drops it.
3. **Nightly restore job** (`scripts/standby-restore.ts`, Docker target `backup`, cron on Render): newest sealed dump from R2, decrypt (existing `backup:fetch` code), restore into a fresh database, `db:migrate`, swap it in (rename) so the CRM is never half-restored, copy new mirrored files into the standby's own files bucket (a second R2 bucket), record the dump time. Refuses to run once the standby is active. Heartbeat on success and failure.
4. **Backup bot capture**: the standby's webhook endpoint (same handler, the backup bot's own secret) stores the raw update in `standby.capture` (deduplicated by chat and message id, 256 KB cap as today, kept 14 days) and answers nothing while passive. No STT/LLM call and no file download while passive.
5. **Activation** (`/admin/standby`, Global Admin only, with a typed confirmation): sets the mode to active (audited), stops the nightly restore, turns the integrations on, and replays captured updates newer than the restored dump through the normal intake (`receiveUpdate`) **without asking in the chats** (they land in the office review queues instead), then the backup bot starts answering. QR: the runbook says to point `qr.lift.md` at the standby (one Cloudflare record).
6. **Failback runbook** (`docs/runbooks/standby.md`, one page, printable): disaster steps for a non-technical admin, and the way back: freeze the standby, take its dump, restore it onto the main CRM, switch staff back, return the standby to passive.
7. **Drill**: a first live drill (activate a throw-away copy of the standby; check sign-in, a client, a statement PDF, a photo, a bot message captured and replayed), then the nightly restore itself proves the backups daily; a monthly drill row in the runbook.

## Not in scope

- Two-way sync or automatic failover: a person decides to activate.
- A second copy of our own `telegram-bot-api` server on the standby: the backup bot uses the cloud Bot API, so files over 20 MB fail on the standby until the main CRM is back (the bot says so).
- Restoring from inside the CRM: restore stays outside the app (a broken app is exactly when a restore is needed).
- The production environment split (Phase 5) and the "Data to check" page: separate plans.

## Steps (test-first)

| # | Step | Files | Tests |
|---|---|---|---|
| 1 | Setup lists for Max (Railway backups, R2, Render, BotFather backup bot with privacy mode off, DNS `backupcrm`) | runbook | none |
| 2 | `backup` service on Railway, key generated, first sealed dump checked | Railway config, DEPLOYMENT 7 | restore drill row |
| 3 | `standby` schema + migration, `platform/standby` mode and guard | `src/platform/standby/*`, next free migration | unit (mode, guard), integration (writes refused while passive, allowed when active) |
| 4 | Dump excludes `standby`; restore keeps it | `src/platform/backup/pg-dump.ts` | integration |
| 5 | Nightly restore job with swap and file copy | `scripts/standby-restore.ts`, `src/platform/backup/restore.ts` | integration with real Postgres + RustFS (as PR #64) |
| 6 | Worker passive mode | `src/worker/*` | unit (job list per mode) |
| 7 | Capture + replay | `src/modules/telegram/service/capture.ts` | integration (dedup, cap, replay without chat replies) |
| 8 | `/admin/standby` page (Global Admin), banner | `src/app/[locale]/(app)/admin/standby`, messages ro/ru/en | component + e2e |
| 9 | Render setup (Docker image from `main`, Postgres, cron), first live drill | DEPLOYMENT | drill row |
| 10 | Reviews, verification loop, docs | ADR-095, DEPLOYMENT, SECURITY, DATABASE, API, PROGRESS | all gates |

## Acceptance criteria

1. Railway Postgres shows a daily and a weekly schedule (screenshot from Max).
2. R2 holds a sealed dump from the last night; `pnpm backup:fetch dump` decrypts it.
3. `backupcrm.lift.md` shows yesterday's data with the banner; a write attempt returns `standby_read_only`.
4. The nightly restore ran 3 nights in a row, with a heartbeat each time.
5. A message sent in a group while the standby is passive appears in the review queue after a drill activation, and nobody in the chat got a reply from the backup bot before activation.
6. A drill activation followed by failback leaves the main CRM with the data entered on the standby.
7. CI green; typescript, security and database reviews without critical or high findings.

## Cost (needs Max's approval: no paid infrastructure without it)

- Render, Frankfurt: web service + small Postgres + cron, my estimate **about $20 to 30 a month** (exact price at creation).
- Cloudflare R2: free up to 10 GB, then about $0.015 per GB a month.
- Second bot: free.

## Risks

- **Bot replay out of order or twice**: dedup by (chat, message id), replay sorted by update id; replay never posts in chats.
- **Read-only guard misses a write path**: the guard sits in the shared action runner and API wrapper, plus an integration test that walks every server action export.
- **Data entered on the standby lost at failback**: the runbook freezes the standby first; activation stops the nightly restore so it cannot overwrite live work.
- **Secrets**: the standby has its own `BETTER_AUTH_SECRET`; `CREDENTIALS_MASTER_KEY` must equal the main one (sealed credentials are in the dump) and is kept by Max; the standby holds a read-only R2 token for the archive.
- **Render is a new provider**: Docker only, no Render-specific code (ADR-028 portability); the same image runs on DigitalOcean.

## Effort

About 2 to 2.5 days (the off-site backup itself is built; capture and replay add about half a day).
