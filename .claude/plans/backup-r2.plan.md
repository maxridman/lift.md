# Plan: turn on off-site backups to Cloudflare R2

Status: **proposed 2026-12-19, narrowed by Max the same day: R2 only for now.** Thread "Load real clients and elevators into CRM".

## Why now

Max is about to load the real register (194 clients, 613 elevators). On 2026-12-19 Railway showed **no backup schedule** on the Postgres service (one manual copy, "before-demo-wipe-2026-12-18") and no `backup` service. The nightly off-site backup is already built (PR #64: `scripts/backup.ts`, `src/platform/backup/`, [restore runbook](../../docs/runbooks/restore.md), DEPLOYMENT section 7) but was never deployed.

## Max's decisions (2026-12-19)

- Railway's own backups alone are not enough; keep a copy at another provider.
- 13:25 UTC: "Думаю пока достаточно бэкапа на R2": **R2 only for now.** The standby CRM (`backupcrm.lift.md` on another managed provider) and the silent backup Telegram bot that stores messages are **deferred**; they stay below as a later option.
- Microservices: not needed.
- MTender tenders: a separate thread.

## Scope

1. **Max, in Cloudflare** (step list in the thread): an R2 bucket with EU jurisdiction; lifecycle rule "abort incomplete multipart uploads after 1 day"; bucket lock rule 30 days; an API token with Object Read and Write on that bucket only. Max puts the token into the Railway `backup` service variables himself (no secret passes through a Claude session).
2. **Max, in Railway** (recommended, 2 minutes): Postgres, Backups, Daily and Weekly schedules, for same-day rollbacks.
3. **Me, in Railway**: create the `backup` cron service from `main` (`FINAL_STAGE=backup`, cron `30 23 * * *` UTC = 01:30 Chisinau), set the non-secret variables (`BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_PREFIX=dev`, database and files-bucket references), and `BACKUP_ENCRYPTION_KEY` as a Railway-generated value (`1:` plus a random 43-character base64 secret, 32 bytes), so the key is never shown to me. Max copies it from Railway into his password manager and onto paper.
4. **First run and drill**: run the cron once by hand; check the sealed dump and the file mirror in R2 (names and sizes only); a restore drill into a throw-away local database from that dump; add the row to the runbook's drill log.
5. **Docs**: DEPLOYMENT sections 7 and 11 (the dev environment now has off-site backups), PROGRESS, project memory.

No code change is expected. If the first run finds a bug, the fix goes test-first in this PR.

## Acceptance criteria

1. R2 holds a sealed dump and a file mirror from the first run.
2. That dump decrypts with `pnpm backup:fetch` and restores into an empty Postgres 17 with the same table row counts as the source for `register.client`, `register.building`, `register.elevator`.
3. The cron ran on its own the next night (Railway cron history).
4. Max confirms the key is in his password manager.

## Cost

R2: free up to 10 GB, then about $0.015 per GB a month. The `backup` cron runs a few minutes a night on Railway (within the Pro plan's usage).

## Later option (deferred by Max, not built)

A read-only standby CRM at `backupcrm.lift.md` on another managed provider (Render, Frankfurt, about $20 to 30 a month) restoring itself from R2 every night, plus a second, silent Telegram bot in the same groups that stores messages for replay on activation. Kept here so the idea is not lost; it needs its own confirmation.
