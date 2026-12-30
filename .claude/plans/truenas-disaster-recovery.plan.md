# Plan: office TrueNAS in the CRM, and disaster recovery

Status: **proposed 2026-12-30, awaiting Max's confirmation.** Max chose "state and safe commands" for TrueNAS on 2026-12-30 (part A, not full control); the rest still waits. Plan only: nothing is built, bought or changed. Proposed decisions: [ADR-124](../../docs/DECISIONS.md#adr-124) (TrueNAS), [ADR-125](../../docs/DECISIONS.md#adr-125) (recovery). What to do if it happens before this is built: [disaster-recovery runbook](../../docs/runbooks/disaster-recovery.md).

**Ask (Max, 2026-12-30):** "Запланируй интеграцию с truenas, а так же его управление через api, доступ на упр у глав админа или индивидуально выдано. Так же надо понимать как облегчить режим восстановления при аварии, например если railway украден."

## The one rule both parts share

If Railway is stolen, the thief also controls the CRM and every secret in it. The NAS is then the last copy they can't reach. So **nothing the CRM can send may destroy the NAS's own snapshots, and no command deletes or stops anything there**. Everything else about managing the NAS follows from this.

The limit of this protection, said plainly: a Railway thief also holds the R2 write token. They can add false files to R2, and replace old ones once the lock ends, and the NAS copies them. What they can't do is touch the snapshots the NAS took earlier.

## What exists today (checked 2026-12-30, `main` at 3604057 and Railway)

- Nightly sealed dump and file mirror in R2 (`lift-backups`, ADR-096), 30-day bucket lock, Backups page, `pnpm backup:fetch --from <folder>`, one restore drill passed (2026-12-19, into the same Railway server).
- No NAS yet, so no copy outside Railway and Cloudflare.
- Everything runs in one Railway environment, `dev`. Compose has only a local demo profile; the `compose.prod.yml` of the roadmap was never written. There is no tested way to start the CRM outside Railway.

**Gaps found while planning**

| # | Gap | Why it matters | Fix |
|---|---|---|---|
| G1 | `CREDENTIALS_MASTER_KEY` exists only in Railway (generated there, "never typed or stored elsewhere") | without it the restored database works, but saved passwords (e-Factura, SMS, mailboxes) can't be opened and are typed in again | Max copies it into the emergency kit |
| G2 | The bucket lock covers 30 days. A mirrored file is copied once, so after 30 days its only off-site copy can be deleted with the backup token, which is stored in Railway | a Railway thief can erase old files and old monthly dumps in R2 | a second lock rule without an end date on `dev/files/`; the NAS with snapshots for the rest |
| G3 | `BACKUP_HEARTBEAT_URL` is not set on the `backup` service | a failed or missing night shows only on the Backups page, inside the CRM | an outside heartbeat (Better Stack, planned in Phase 5) |
| G4 | The worker starts sending as soon as it runs: waiting emails, SMS and Telegram messages, reminders, e-Factura drafts, and it points the Telegram bot at its own address (`src/worker/main.ts`) | a restored copy, even in a test, can send things twice or take over the live bot | the recovery mode of the worker in part B |
| G5 | **The restore runbook would have failed on a new Postgres server.** The dump grants rights to the roles `lift_app` and `lift_readonly`, which exist per server and are not in the dump, so `pg_restore --exit-on-error` stops. The drill of 2026-12-19 passed because it restored into the same server | the first real recovery outside Railway would have stopped here | runbook corrected in this PR (reproduced on two empty Postgres 16 servers); a CI test in step 2 |
| G6 | Global Admin sign-in needs a code by email, which needs the worker and a mail account | a recovered CRM without mail lets no administrator in | the mail login in the kit, sign-in mail exempt from the hold, and an emergency sign-in command |

## Part A. TrueNAS in the CRM

### Research (search-first)

- TrueNAS 27.0.0 came out on 2026-12-08 ([version notes](https://www.truenas.com/docs/scale/27/gettingstarted/versionnotes/)). The old REST API is gone (TrueNAS's own pages name 26 or 27 as the version), so we use only the versioned JSON-RPC 2.0 API over WebSocket, `wss://<nas>/api/current` ([client](https://github.com/truenas/api_client)). Sign-in is `auth.login_ex` with an API key; the older login calls go away in 28.
- An API key belongs to a TrueNAS user and has that user's rights; it skips the user's 2FA, can expire, and is revoked by TrueNAS if sent over plain HTTP ([API keys](https://www.truenas.com/docs/scale/27/toptoolbar/managingapikeys/)).
- Rights come as roles: `READONLY_ADMIN` reads everything with secrets blanked out; `CLOUD_SYNC_WRITE`, `SNAPSHOT_WRITE`, `SNAPSHOT_DELETE`, `POOL_SCRUB_WRITE` and others are separate ([roles, 24.10 docs](https://api.truenas.com/v24.10/rbac.html)). From 27, scripts attached to a sync task (they run as root) can be changed only by a full administrator ([middleware PR 19553](https://github.com/truenas/middleware/pull/19553)).
- Cloud Sync in **COPY** mode never deletes on the NAS; SYNC mode does ([docs](https://www.truenas.com/docs/scale/27/dataprotection/cloudsynctasks/cloudsynctasksscreens/)). R2 is set up as "Amazon S3" with a custom endpoint and region `auto` ([guide](https://hummingtribe.com/docs/truenas-s3-offsite), a third party).
- No library needed: `ws` is already a dependency (ADR-072) and the protocol is plain JSON. TrueNAS's own clients are Python.

### How the CRM reaches a NAS behind the office router

| Option | How | For | Against |
|---|---|---|---|
| **1. Our agent on the NAS (recommended)** | a small container on the NAS calls the CRM every 30 seconds over HTTPS: sends the state, picks up commands. It holds the TrueNAS key and accepts only a fixed list of commands | no open ports; the CRM never holds the NAS key; a stolen CRM can do only what the list allows; works with any CRM host after a disaster | we write and update a small program; a command starts within about 30 seconds |
| 2. Cloudflare Tunnel | `cloudflared` on the NAS publishes the API at an address protected by Cloudflare Access; our worker calls it | little code | the whole TrueNAS API is reachable with secrets kept in Railway: a Railway thief gets the NAS too. Key sign-in bound to the TLS channel would not pass through the tunnel (to verify) |
| 3. VPN (Tailscale, WireGuard) | the worker joins the office network | standard | same problem, plus one more vendor and a network client inside Railway. Good for **Max's own** remote access to the TrueNAS screen |
| 4. Port forwarding | open the NAS to the internet | none | rejected: an open admin interface |

Option 1 follows the pattern of our Zebra printers, which also call out to the CRM (ADR-072). It also keeps the rule "no external calls inside a request": the page writes a command row, the agent collects it.

### What can be done from the CRM

| Group | What | Permission |
|---|---|---|
| **See** | online or not, last contact; pool health and free space; disk temperatures and errors; TrueNAS alerts; age and size of the newest dump on the NAS; last copy run; snapshots (count, newest); version and waiting update | `nas.read` |
| **Do** | Copy From R2 Now; Take a Snapshot; Check Disks (scrub) | `nas.manage` |
| **Later, if wanted** | restart the NAS (only if TrueNAS allows it without full administrator rights), dismiss an alert | `nas.manage` |
| **Never from the CRM** | delete or roll back snapshots, datasets, pools or files; change or switch off the copy task; change users, keys, network or shares; install apps or updates; shut down; open a shell | only in TrueNAS itself, in the office or over Max's VPN |

- **Who (Max):** both permissions are sensitive and in no built-in role, so only the Global Admin has them. They are given to one person on the user page with the existing permission switches. Both join `ROLE_MANAGER_GRANTS` (`identity/catalog.ts`), so only a holder of `identity.role.manage` can give them and an Administrator can't pass them on.
- Every command writes an audit row and rings the bell of every `nas.manage` holder.
- Shut down is left out because nobody could switch the NAS on again remotely.

### Agent and protocol

- `src/nas-agent/` in this repo, its own small image `docker/nas-agent/Dockerfile` (Node and `ws`, no CRM code or secrets). Installed as a TrueNAS custom app, **pinned to an image digest and never updated from the CRM**; Max updates it by hand. Runs as a non-root user, without the Docker socket; the only host folder it sees is the backup folder, read-only.
- One endpoint, `POST /api/v1/nas/agent/sync`: the body is the state and results of finished commands; the answer holds waiting commands. Zod on both sides, body limit, rate limit, and a random 256-bit device secret stored in the CRM as SHA-256 (as for printers). Pairing: the page shows the secret once.
- Commands are typed (`copy.run`, `snapshot.create`, `scrub.run`), carry an id and expire after 10 minutes. The agent keeps the ids it has done, so a command never runs twice, and limits itself (one copy an hour, one scrub a day, four snapshots a day). The list and limits live **in the agent**, not in the CRM.
- TrueNAS side: a user `crm-agent` with a privilege of read-only plus the narrow write roles needed. No `FULL_ADMIN`, no `SNAPSHOT_DELETE`.
- The agent checks the NAS's own certificate (its fingerprint is stored at install).

### Protection of the copy on the NAS

- Cloud Sync task: pull, **COPY**, daily at 05:00, read-only R2 token B. It runs on the NAS's own schedule, with or without the CRM and agent.
- The pool can't be filled from R2: a quota on the backup dataset, space kept free for snapshots, and a TrueNAS alert at 80 %.
- Snapshots by TrueNAS itself, daily kept 60 days and monthly kept 24 months, so a changed or emptied folder can be brought back.
- The NAS never holds `BACKUP_ENCRYPTION_KEY`: a stolen NAS is a box of sealed files.
- A nightly read-only mirror of the Git repository, so the program survives the loss of GitHub.
- TrueNAS sends its own alerts straight to Max by email or Telegram, so the warning doesn't depend on the CRM.

### In the CRM

- New module `nas` (schema `nas`: `device` with its last state, `command`), page Administration > Settings > System > **NAS** beside Backups. Backups gets one line: "Copy in the office: last night / 3 days old".
- Bell: NAS silent for more than 2 hours, the copy older than 36 hours, a pool not healthy, space over 80 %.
- States: not connected, waiting for the first contact, online, silent, error; ro, ru, en; help article and news item.

### Hardware (bought by Max, nothing chosen yet)

TrueNAS goes on an ordinary x86-64 computer, not on a Synology or QNAP box as our earlier notes assumed. Minimum by the [hardware guide](https://www.truenas.com/docs/scale/27/gettingstarted/tnhardwareguide/): 8 GB RAM, a 20 GB SSD for the system, two equal disks. Suggested: 16 GB RAM (ECC if the board allows), a small SSD, 2 x 4 TB CMR disks in a mirror (SMR disks are not recommended), a UPS, wired network. A price comparison in Moldova follows once Max agrees to the plan.

## Part B. Disaster recovery

### What is lost in each case

| Case | What is left | Way back |
|---|---|---|
| Mistake or bad data, Railway fine | everything | Railway snapshot, minutes ([restore runbook](../../docs/runbooks/restore.md)) |
| **Railway account stolen, blocked or closed** | R2, GitHub, DNS, NAS | the kit: new host, dump from R2, DNS |
| Cloudflare account stolen | Railway runs on; NAS copy; DNS only through the registrar | move the DNS at the registrar, new bucket |
| GitHub lost | Railway runs on; Git mirror on the NAS | new repository from the mirror |
| Railway **and** Cloudflare | NAS copy and the paper kit | the kit with `--from <folder>` |
| Office burnt down | everything else | new NAS copies again from R2 |

The last-but-one line works only if one stolen login doesn't open several accounts: Railway, Cloudflare, GitHub, the domain registrar and the mailbox that resets their passwords each need their own password, 2FA and saved recovery codes.

### Emergency kit (outside Railway, GitHub and the CRM)

In Max's password manager, and printed in a sealed envelope outside the office:

1. `BACKUP_ENCRYPTION_KEY` (Max has it) and `CREDENTIALS_MASTER_KEY` (G1).
2. R2: endpoint, bucket, read-only token B, prefix `dev`.
3. Logins and recovery codes: Cloudflare, GitHub, Railway, the `lift.md` registrar, the mailbox behind them, the Telegram account that owns the bot, and ZeptoMail (without mail nobody gets a sign-in code).
4. A list of services whose keys are reissued rather than stored: BotFather, my.telegram.org, Anthropic, ElevenLabs, Google sign-in client, sms.md, AllRatesToday, Zoho, e-Factura.
5. The runbook, printed.

A second trusted person knows where the envelope is. Who: question 5.

### Where the CRM comes back

| Option | Back in | Cost | Verdict |
|---|---|---|---|
| **A. Ready recovery kit, new server only when needed** | target under 2 hours, to be proven in a drill | about EUR 9 a month (Hetzner CX33, 8 GB, [price list](https://costgoat.com/pricing/hetzner), before VAT), only while it runs | **recommended** |
| B. Warm standby at `bcrm.lift.md` | about 15 minutes | about $20 to 30 a month and upkeep (ADR-096 estimate) | later, if two hours of downtime is too long |
| C. On the office NAS | as A, without renting a server | more RAM in the NAS | not recommended: puts the decryption key beside the backups and depends on office power and internet |
| D. A new Railway account by hand | not measured: up to ten services and about 40 variables | Railway | what we have today |

The kit is plain Docker, so the same files work on any rented server or a PC. The server account is opened and verified **in advance** (step 0): checks of new customers, and outgoing mail ports that some hosts keep closed at first, would otherwise break the two hours.

### What gets built

1. **Recovery mode of the worker** (one environment variable). Only new sign-in codes and password links go out. The bot's webhook, reminders, mail sync, e-Factura, push, print jobs and every schedule stay off until Max ends the mode.
   - Messages that were waiting in the dump are cancelled by default and listed, not sent late. People resend documents from their own pages.
   - Before e-Factura is switched on, each open submission is looked up at SFS, so no draft is made twice.
   - **Drill mode** adds: no live keys at all, test mail inbox, fake e-Factura, a scratch file bucket. The tool refuses live keys at a test address.
2. **`docker/compose.recovery.yml`** and a settings template: Caddy (TLS), app, worker, Postgres 17, Gotenberg, RustFS. Built from the repository, no Railway feature. Files go to a new R2 bucket, or to RustFS on its own address if Cloudflare is the one lost. A check before opening tests an upload, mail and the visitor's address.
3. **`pnpm recover`**, one guided command: checks tools, space and kit values; creates new secrets; creates the two database roles; takes the newest dump, or one before a given time, from R2 or a folder; restores and migrates; copies back only files the restored database still refers to (purged files stay purged and are listed); prints row counts and the last audit time.
4. **`--after-theft`**, which requires a time:
   - picks a dump by when **R2 or a NAS snapshot** received it, not by its name, because a thief with the backup key can make a false dump that opens correctly;
   - ends all sessions, trusted devices, password links and external file links, asks for new passwords, clears saved integration passwords, replaces printer and NAS secrets and adds new key versions;
   - lists changes of users, rights, bank details and integration addresses against an older dump, for Max to check.
5. **An emergency sign-in command**, run on the server only and audited, for one Global Admin when mail is down.
6. **Backup every 6 hours.** First a fix: old dumps are deleted by day (`src/platform/backup/retention.ts`), so with four a day the job would hit the 30-day lock and report failure from the second month on. Only dumps older than 31 days are to be deleted.
7. **Heartbeat outside the CRM** (G3).
8. **Drills:** a full one on a rented server before real go-live, then twice a year; the monthly check stays. One drill starts from a folder only.

Each module changes its own tables through an exported, authorized and audited recovery function; `src/composition` joins them (module boundaries). Keys at outside services are replaced by hand from the list in the runbook: clearing them in our database doesn't stop a thief who has copied them.

Not included: point-in-time recovery outside Railway, automatic switch-over, sealing backups with a public key.

## Order of work

Each step is one PR, stops for Max only where named, and follows the quality gates.

| Step | What | Waits on |
|---|---|---|
| 0 | No code: G1, G2, 2FA and recovery codes, the server account, the envelope | Max |
| 1 | Retention fix, then backup every 6 hours; heartbeat | Better Stack account (Max) |
| 2a | Worker recovery and drill mode, emergency sign-in | plan confirmed |
| 2b | Recovery compose, `pnpm recover`, CI test: a dump with seed data restores into a **new** Postgres | 2a |
| 3 | Full drill on a rented server at a test address, in drill mode; runbook updated and printed again | Max's yes to about EUR 1 |
| 2c | `--after-theft` | 2b |
| 4 | NAS bought and set up by itself: pool, copy task, snapshots, quota, alerts, Git mirror. Protects without any CRM code | Max buys |
| 5 | Trial of the API on the NAS or a virtual machine: go or no-go for the list below | step 4 |
| 6a | Module `nas`: migration, permissions, endpoint, pairing | step 5 |
| 6b | Page, bell, Backups line, help, news | 6a |
| 6c | Agent and its image, then the real NAS; drill from the NAS folder | 6a |

Recovery goes first: it closes a real gap today and needs no hardware. The NAS protects from step 4 on; the CRM part adds sight and convenience.

**Files and docs.** Steps 1 to 3: `src/platform/backup/`, `src/platform/env/env.ts`, `src/worker/main.ts`, `scripts/recover.ts`, `src/composition/`, `docker/`, `ci.yml`, `.env.example`; DEPLOYMENT 4 and 7, both runbooks, TESTING, SECURITY, the Backups help article and its "last night" wording. Steps 6a to 6c: `src/modules/nas/`, `src/nas-agent/` with its own ESLint import rule, `docker/nas-agent/`, a CI job that builds, scans and publishes the agent, permission catalog and labels in ro, ru, en, bell templates; DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, help article, news. PROGRESS and ROADMAP in each. Reviews: security for all, database for 6a. ECC check at the start of each milestone (`quality-gates.md`).

**To check on a real TrueNAS (step 5):** the exact role each call needs; that a bucket-only R2 token passes "Verify Credential" (it lists buckets); that the agent user can't delete a snapshot or change the copy task's script; SCRAM sign-in from Node.

## Acceptance criteria

1. From an empty rented server and the kit alone, without opening Railway, a Global Admin signs in and a client, an act PDF and a photo open. Clock from first login on the server to the PDF, target under 2 hours. *(drill log)*
2. The same from a folder, with R2 cut off and files in RustFS. *(drill log, step 3 with a copied folder, step 6c with the NAS)*
3. In recovery mode no message queued before the restore and nothing but sign-in mail leaves, over email, SMS, Telegram, push, e-Factura and print. *(integration)*
4. A drill can't start with a live bot token or live e-Factura. *(unit)*
5. A dump restores into a new Postgres server and the app login works. *(CI)*
6. After `--after-theft` no old session, trusted device, password link or external link works. *(integration)*
7. A dump that reached R2 after the given time is never picked, whatever its name says. *(unit)*
8. Four dumps a day for 40 days: nothing younger than 31 days is deleted. *(unit)*
9. A stopped backup raises an alert outside the CRM within 8 hours. *(manual trigger)*
10. Without `nas.read` or `nas.manage` the answer is 403; an Administrator can't grant either; the Global Admin can grant them to one person. *(integration)*
11. The agent refuses a command that is unknown, expired, repeated or over its limit, even from the real CRM. *(unit)*
12. A wrong or replaced device secret gets 401, and the failed-login limit holds. *(integration)*
13. With the agent's key, TrueNAS itself refuses to delete a snapshot or dataset. *(trial in step 5, repeated in 6c)*
14. With the CRM off, the nightly copy and TrueNAS's alerts still work. *(on the NAS)*
15. Each of the four NAS bells rings once. *(integration)*
16. The kit is complete: Max ticks the five items in the runbook. *(Max)*
17. The gates of `quality-gates.md` pass; security review without critical or high findings; e2e and axe on the NAS page.

## Risks

| Risk | Answer |
|---|---|
| Stolen CRM sends commands to the NAS | only the harmless list; limits in the agent; snapshots can't be deleted with its key |
| Thief puts false or changed files in R2 | snapshots from before; dump chosen by arrival time; comparison with an older dump |
| A TrueNAS update changes the API | the versioned API address; the copy itself doesn't use the agent; update after a look at the notes |
| The kit gets old as the CRM changes | CI restores a seeded dump into a new server; drills twice a year |
| Kit lost, or found by someone | password manager plus envelope; the envelope says whom to call; rotate if opened |
| Files purged from the CRM stay in R2 and on the NAS (G2 makes it lasting) | sealed; not brought back by a restore; the lawyer should confirm it fits Law 195/2024 |
| A thief waits quietly for weeks | 30 days of dumps plus 12 monthly, 24 months of snapshots on the NAS |

## Questions for Max (defaults in bold)

1. Connection: **our agent on the NAS**, or a Cloudflare Tunnel?
2. ~~Control from the CRM~~ Answered by Max 2026-12-30: **state and safe commands only**.
3. Recovery: **ready kit**, or also a warm standby now?
4. Backup: **every 6 hours**, or nightly as now?
5. Who else may know where the emergency envelope is? **Nobody until Max names someone.**
6. Lock mirrored files in R2 without an end date (G2)? **Yes**; the monthly dumps then rest on the NAS snapshots.
7. Will the NAS also hold staff file shares? **No, backups only.** Shares would need a separate pool or dataset and other rights.
