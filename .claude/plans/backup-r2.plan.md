# Plan: backups (Railway, Cloudflare R2, local copy, Backups page)

Status: **final version 2026-12-19, awaiting Max's confirmation.** Thread "Load real clients and elevators into CRM".

## Why now

Max is about to load the real register (194 clients, 613 elevators). On 2026-12-19 Railway showed **no backup schedule** on the Postgres service (one manual copy, "before-demo-wipe-2026-12-18") and no `backup` service. The nightly off-site backup is already built (PR #64: `scripts/backup.ts`, `src/platform/backup/`, [restore runbook](../../docs/runbooks/restore.md), DEPLOYMENT section 7) but was never deployed.

Sizes on 2026-12-19 (Railway): Postgres volume about 2.8 GB on disk (mostly the state company register and its indexes), files bucket about 230 MB (158 MB map tiles; the rest demo leftovers). Expected growth: statement PDFs about 50 MB a month; technicians' photos and video 5 to 15 GB a month once the bot is used by everyone.

## Max's decisions (2026-12-19)

- Railway's own backups alone are not enough; keep a copy at another provider: **Cloudflare R2**.
- 13:25 UTC: "пока достаточно бэкапа на R2": the standby CRM (`backupcrm.lift.md`) and the silent backup Telegram bot are **deferred** (later option below).
- 15:20 to 15:26 UTC: also a **copy on his own local storage**, and **downloading a backup from the CRM**; "Ок давай финальный план".
- Microservices: not needed. MTender tenders: a separate thread.

## Structure

| Level | Where | What, how often | Kept | For |
|---|---|---|---|---|
| 1. Live database | Railway, Amsterdam | the CRM | | |
| 2. Railway snapshots | Railway, next to the database | whole volume, daily + weekly | 6 days / 1 month | fast rollback of a mistake (Restore in the dashboard, about 5 min) |
| 3. Off-site archive | Cloudflare R2, EU jurisdiction | every night 01:30 Chisinau: sealed `pg_dump` + new files (each file sealed, copied once, never deleted) | 30 daily + 12 monthly dumps; bucket lock 30 days | Railway down, account lost or hacked |
| 4. Local copy | Max's NAS (or a Windows PC) | pulls new objects from R2 every morning, still sealed | last 7 nightly + 1 a month dumps; all files | a copy physically in the company's hands |

Only Max holds the encryption key (password manager + paper). Media are not inside the database dump: the dump holds links, files sit beside it under `files/`; a restore brings back the dump, then the missing files.

## Scope

1. **Max, Railway** (2 min): Postgres, Backups, Daily and Weekly.
2. **Max, Cloudflare** (about 10 min, step list in the thread): bucket `lift-backups`, EU jurisdiction; lifecycle "abort incomplete multipart uploads after 1 day"; bucket lock 30 days; token A Object Read and Write on that bucket (for the `backup` service); token B **Object Read only** (for the local device and the Backups page). Max pastes tokens into their places himself; no secret passes through a Claude session.
3. **Me, Railway**: `backup` cron service from `main` (`FINAL_STAGE=backup`, cron `30 23 * * *` UTC), non-secret variables, `BACKUP_ENCRYPTION_KEY` = `1:` + a Railway-generated 43-character base64 secret (32 bytes), never shown to me; Max copies it into his password manager and onto paper.
4. **First run and drill**: run once by hand; check the sealed dump and file mirror in R2 (names and sizes only); restore that dump into an empty Postgres 17 and compare row counts of `register.client`, `register.building`, `register.elevator`; drill row in the runbook.
5. **Backups page** (Administration, Backups; about half a day, test-first):
   - status: last successful run, dump size, a red banner when the last night failed or is missing (as built: read from the R2 listing itself, no `platform.backup_run` table; a dump newer than 26 hours counts as last night's);
   - list of dumps (30 daily + monthly) read from R2 with the read-only token;
   - **Download**: a short-lived presigned R2 link to the sealed dump (no bytes through the app server);
   - **Global Admin only**, new permission `backups.download`; each download audited and a bell notification to every Global Admin (as built: bell, not email; the 2FA re-ask waits for a step-up check the CRM does not have yet, ADR-068, see ADR-096) ("who downloaded which copy, when");
   - no Restore button (restore stays outside the app, per the runbook).
6. **Local copy** (instructions for Max's device): Synology or QNAP **Cloud Sync** to R2 (S3-compatible, download only, nightly), or **rclone** + Windows Task Scheduler on a PC; optional monthly offline USB disk. `pnpm backup:fetch` gets a `--from <folder>` option so a restore can start from the local copy instead of R2.
7. **Clean-up before the real import**: delete the demo leftover files in `lift-files` (about 70 MB; the map stays) after Max's yes.
8. **Docs**: DEPLOYMENT sections 7 and 11, restore runbook (local copy, Backups page), SECURITY (download permission), API, ARCHITECTURE, FRONTEND-ARCHITECTURE, PROGRESS; ADR-096.

## Acceptance criteria

1. Railway Postgres shows a daily and a weekly schedule.
2. R2 holds a sealed dump and a file mirror; the dump decrypts with `pnpm backup:fetch` and restores into an empty Postgres 17 with the same row counts for clients, buildings and elevators.
3. The cron ran on its own the next night.
4. The Backups page shows that run; a Global Admin downloads the dump; the audit row and the bell notification exist; a user without `backups.download` gets 403 (integration test).
5. Max's device holds the dump and files from R2; a restore drill from the local folder works.
6. Max confirms the key is in his password manager and on paper.
7. CI green; typescript, security and database reviews without critical or high findings.

## Cost

- R2: first 10 GB free, then about $0.015 per GB a month, no download fees (at 5 to 15 GB of media a month: about 60 to 180 GB after a year, about $1 to 3 a month).
- Railway: the nightly cron runs a few minutes, within the Pro plan's usage.
- Local: Max's own device and disk (1 to 2 TB lasts long).

## Effort

About 1 to 1.5 days (the backup job is built; new: Backups page, `--from` option, instructions, drill).

## Later option (deferred by Max, not built)

A read-only standby CRM at `bcrm.lift.md` (domain chosen by Max 2026-12-19 16:05 UTC) on another managed provider (Render, Frankfurt, about $20 to 30 a month) restoring itself from R2 every night, plus a second, silent Telegram bot in the same groups that stores messages for replay on activation.
