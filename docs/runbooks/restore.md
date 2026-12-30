# Restore runbook

How to get the database and the files back from the off-site backups ([DEPLOYMENT.md section 7](../DEPLOYMENT.md#7-backups-and-restore)). Use it for the **monthly restore drill** (onto staging) and for a real incident. Targets: RTO 4 hours, RPO 24 hours off-site.

**Pick the source first.**

| Situation | Use |
|---|---|
| Bad data from today or the last few days, Railway is fine | Railway's own Postgres backups (Postgres service, Backups tab, Restore). Fastest. Railway restores into the same service; take a manual backup first |
| Railway's backups are gone or older than you need, or Railway itself is unavailable | the off-site dumps in R2 (below) |
| Files deleted or overwritten in the app | the off-site file mirror in R2 (below, step 4) |
| R2 is unreachable too, or you are offline | the local copy on Max's NAS or PC: the same commands with `--from <folder>` (below) |

A Global Admin can also download one sealed dump from **Administration > Backups** in the CRM (a 5-minute link; the download is audited and every Global Admin is notified). It is still encrypted: decrypt it from a local folder with `--from`, as below. The CRM never restores.

If the Railway account itself is stolen, blocked or gone, start with [disaster-recovery.md](disaster-recovery.md).

## What you need

- A machine with the repository checked out, Node 24, `pnpm install`, and the PostgreSQL 17 client (`pg_restore --version` shows 17). The `backup` service's image has all of these, so a one-off shell in that service works too.
- The backup variables of the environment (`BACKUP_S3_*`, `BACKUP_PREFIX`, `BACKUP_ENCRYPTION_KEY`; with `--from` only `BACKUP_PREFIX` and `BACKUP_ENCRYPTION_KEY`), put in a local `.env` that is never committed, or exported in the shell. **`BACKUP_ENCRYPTION_KEY` is also in Max's password manager**: without it nothing can be decrypted.
- The URL of the **target** database as its owner (staging for a drill; a new, empty Postgres for an incident).

## 1. Stop writes

For an incident: scale the production `app` and `worker` services to zero replicas in Railway (or pause them), so nobody writes while you restore. Note the time. For a drill on staging: stop staging's `app` and `worker`.

## 2. Choose and decrypt a dump

```sh
pnpm backup:fetch list
# production/db/2026-12-13/lift-2026-12-13-233000.dump.sealed   (newest last)

pnpm backup:fetch dump production/db/2026-12-13/lift-2026-12-13-233000.dump.sealed ./restore.dump
```

**From the local copy** (the NAS or PC folder that mirrors the bucket, or a folder holding a dump downloaded from the Backups page, placed at the same path, e.g. `D:\lift-backups\production\db\2026-12-13\…`): add `--from <folder>` to every command, e.g. `pnpm backup:fetch --from D:/lift-backups list`. R2 is not contacted; `files` still writes to the live bucket (`S3_*`).

The dump is decrypted into `./restore.dump.part` and moved to `./restore.dump` only after its tag is checked at the very end; the command refuses to replace an existing file. `Unsupported state or unable to authenticate data` means the key is wrong, the file was changed, or the object was moved from another name; `backup file is cut short` means an incomplete upload: take the day before. On any error the `.part` file is deleted. Never pipe a decrypt straight into `pg_restore`: the bytes are only trustworthy once the command has finished without an error. The decrypted dump holds personal data: keep it on an encrypted disk and delete it at the end (step 6).

## 3. Restore the database

Into an **empty** database (a new Railway Postgres service, or staging after dropping and recreating its database).

**On a new Postgres server, create the two group roles first.** The dump grants rights to them, but roles belong to the server and are not in a dump, so without this `pg_restore` stops at `role "lift_app" does not exist` (found 2026-12-30; the drill of 2026-12-19 did not show it because it used the same server):

```sh
psql "postgres://<owner>:<password>@<host>:<port>/<db>" -v ON_ERROR_STOP=1 \
  -c 'CREATE ROLE lift_app NOLOGIN' -c 'CREATE ROLE lift_readonly NOLOGIN'
```

```sh
pg_restore --no-owner --exit-on-error --jobs=4 \
  --dbname "postgres://<owner>:<password>@<host>:<port>/<db>" ./restore.dump
```

On a new server, also repeat the database-level rights of migration `0002` (they are not in the dump either):

```sh
psql "postgres://<owner>:<password>@<host>:<port>/<db>" -v ON_ERROR_STOP=1 \
  -c 'REVOKE ALL ON DATABASE "<db>" FROM PUBLIC' \
  -c 'GRANT CONNECT ON DATABASE "<db>" TO lift_app, lift_readonly'
```

Then, with the environment's variables (`DATABASE_MIGRATE_URL` pointing at the restored database, `DATABASE_APP_PASSWORD` set):

```sh
pnpm db:migrate
```

This applies migrations newer than the dump, rewrites the permission catalog, and recreates the app login with its password (logins are not in the dump). Point `DATABASE_URL` and `DATABASE_MIGRATE_URL` of `app`, `worker` and `backup` at the restored database if it is a new service.

## 4. Restore files (when needed)

`files` copies every mirrored file that is **missing** from the files bucket named by `S3_*`; it never overwrites a file that exists, skips mirror objects with odd names, and stops at the first file that fails to decrypt (the bucket's upload for it is aborted, so no unchecked file is stored).

```sh
pnpm backup:fetch files
# restored 12 files
```

To bring back an older version of a file that still exists, delete it in the bucket first, then run `files`.

## 5. Start and check

**Before starting the worker:** it sends at once whatever was waiting in the dump (email, SMS, Telegram, e-Factura drafts), and points the Telegram bot at its own `APP_URL`. In a drill or beside a running CRM, start it only without the live keys (no `TELEGRAM_BOT_TOKEN`, `MAIL_GATEWAY=off`, `EFACTURA_GATEWAY=fake` with `EFACTURA_ALLOW_FAKE=1`, `SMTP_URL` of a test inbox). Saved SMS credentials come back with the database, so a drill also uses a **different** `CREDENTIALS_MASTER_KEY`, which makes them unreadable.

1. Start `worker`, then `app`. `GET /api/v1/health` returns 200.
2. Sign in as a Global Admin (email code). Open a client, a statement of works from the restored period and its PDF, and an uploaded photo.
3. Check the newest audit rows (Admin, Audit) to see where the data ends: anything after that time must be re-entered. Tell the team.

## 6. Clean up and record

- Delete `./restore.dump` and any local `.env` with backup keys.
- Add a row to the drill log below: date, dump used, time taken, row counts checked, problems.

## Drill log

| Date | Where | Result |
|---|---|---|
| 2026-12-13 | local (Postgres 16, RustFS), before the first production run | backup job ran; dump decrypted and restored into an empty database with the same permission count (65); a mirrored file restored into an empty bucket; a wrong key refused and no partial file left; after the review fixes (key-bound encryption, pg_dump stopped on a failed upload), repeated: restore same count, an existing output file kept, files restored once and skipped on the second run |
| 2026-12-19 | Railway dev, one-off service with the `backup` image and the `backup` service's variables as references (the key never left Railway) | newest R2 dump `dev/db/2026-12-19/lift-2026-12-19-180509.dump.sealed` (76 MB decrypted) restored with `pg_restore --no-owner --exit-on-error` into a new database `restore_drill` on the same server in about 3 minutes, then dropped. Rows older than the dump match live: 92 tenders, 20 audit rows, 12 roles; clients, buildings and elevators 0 (real register not imported yet). Permissions 95 vs 96 live and 173 vs 176 tables: migrations merged after the dump, which `pnpm db:migrate` adds (step 3). Proves the Railway-generated key decrypts the nightly dumps |
