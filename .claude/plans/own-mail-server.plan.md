# Own mail server (Stalwart) with the CRM as webmail

**Status:** parked. Parked by Max 2026-12-20 ("Yes park it"): stay on Google Workspace for go-live; if saving money matters, revisit about 3 months after go-live with hosted Migadu Standard (about USD 290 a year, IMAP connector for CRM Mail) rather than a self-run server. Kept as reference. Originally proposed 2026-12-19. Nothing is bought, no server exists, no DNS record or CRM code changed. Proposed decision: [ADR-098](../../docs/DECISIONS.md#adr-098). Roadmap: [Own mail server](../../docs/ROADMAP.md#own-mail-server-stalwart-adr-098).

**Asked by Max, 2026-12-19:** "own mail server"; then "webmail not included" and "i meant u can engineer ur own": no Roundcube or SnappyMail container; the CRM Mail module (M9) becomes the company's webmail. This plan replaces the Phase 5 note "stay on Google Workspace, no own mail server" (Max, 2026-12-13) once approved.

## 1. Facts checked today (2026-12-19)

| Fact | Source |
|---|---|
| Stalwart 1.0.0 is the first stable release (2026-10-26). One Rust binary / Docker image: SMTP, IMAP4rev2, POP3, JMAP (mail, calendars, contacts, files), CalDAV, CardDAV, WebDAV, and lists Exchange ActiveSync/EWS. Spam filter, DKIM, SPF, DMARC, ARC, MTA-STS, DANE, TLS-RPT, ACME certificates, a built-in viewer for incoming DMARC/TLS reports, full-text search, storage on RocksDB, PostgreSQL, SQLite or S3. Upgrades from 0.16 need a one-time `stalwart-migrate`. | [linuxiac 1.0](https://linuxiac.com/stalwart-1-0-open-source-mail-server-reaches-its-first-stable-release/), [README](https://github.com/stalwartlabs/stalwart) |
| Licence: AGPL-3.0 Community edition (about 85 % of features) plus a paid Enterprise licence. Enterprise only: multi-tenancy, branding, archiving/un-delete, live telemetry and alerts, LLM spam review, SCIM, sharded storage. None of these is needed for 10 mailboxes. | [stalw.art/enterprise](https://stalw.art/enterprise/) |
| **Stalwart has no end-user webmail.** Its WebUI (rewritten in 0.16) is an admin console plus an account page (password, app passwords). A third-party JMAP webmail exists (Bulwark), not used here. | [linuxiac 0.16](https://linuxiac.com/stalwart-0-16-mail-server-released-with-new-webui/), [Bulwark](https://github.com/bulwarkmail/webmail) |
| Stalwart is an OAuth 2.0 authorization server and OpenID provider; its tokens work for JMAP, IMAP and SMTP submission; refresh tokens; clients registered by the admin (with secret) or dynamically. | [stalw.art OAuth](https://www.stalw.art/docs/auth/oauth/) |
| Impersonation (`impersonate` permission, JMAP `accountId` or `user%admin` login) exists but gives one credential access to every mailbox. | [stalw.art administrator](https://stalw.art/docs/auth/authorization/administrator/) |
| Railway cannot host it: no inbound port 25, no reverse DNS, random TCP proxy ports (coordinator, deployment notes). | `docs/DEPLOYMENT.md`, memory |
| Hetzner Cloud blocks outgoing ports 25 and 465 on every cloud server. Unblocking is a request in the Hetzner Console **after one month as a customer and the first invoice paid**, decided case by case. Port 587 is open. | [Hetzner Cloud FAQ](https://docs.hetzner.com/cloud/servers/faq) |
| Hetzner's cheap CX/CAX line shows "currently unavailable" today. Regular CPX in Helsinki: CPX12 (1 vCPU, 2 GB, 40 GB) EUR 9.99; CPX22 (2 vCPU, 4 GB, 80 GB) EUR 16.99; Nuremberg EUR 11.99 / 19.99; excl. VAT, IPv4 and 20 TB traffic included; backups from about 20 % of the server price. | [Hetzner regular](https://www.hetzner.com/cloud/regular-performance), [cost-optimized](https://www.hetzner.com/cloud/cost-optimized) |
| **Stalwart Cloud** (Stalwart Labs hosting their own server, [stalw.art/cloud](https://stalw.art/cloud/), checked after Max pointed to it): **not live, "goes live in 2027"**, taking expressions of interest. Regions in Europe and North America (sites not named), backups, upgrades and migration (Stalwart Labs runs it) included, DPA offered, same protocols (JMAP, IMAP, SMTP, CalDAV). No price published: it follows the Enterprise bands, whose lowest tier is **25 to 499 mailboxes at EUR 2.00 per mailbox** with a 25-mailbox minimum ([pricing](https://stalw.art/pricing)); we have about 10. No webmail listed. Nothing on dedicated IPs or exporting to self-hosting. | [stalw.art/cloud](https://stalw.art/cloud/), [managed-email](https://stalw.art/managed-email) |
| Brevo (EU-hosted): free transactional SMTP up to 300 emails a day; paid from USD 9 a month. | [brevo.com](https://www.brevo.com/free-smtp-server) |

## 2. Target picture

```
Internet mail ──25──▶ mail.lift.md  (Hetzner CPX22, Helsinki; Docker: Stalwart 1.0.x)
                          │  IMAP/SMTP 993/465/587 ──▶ staff phone mail apps (fallback access)
                          │  JMAP over HTTPS 443
                          ▼
            CRM worker (Railway) ── JMAP adapter ──▶ CRM Mail = the webmail (/mail)
CRM system mail (SoWs, invoices, 2FA codes, set-password) ──587──▶ transactional sender (Q2)
Nightly: Stalwart data ──restic, encrypted──▶ R2 bucket lift-backups/mail/  (+ Hetzner daily backups)
```

- **Server:** one Hetzner Cloud CPX22 in Helsinki (EU, cheapest CPX22 location), Debian stable, Docker, Stalwart 1.0.x pinned by digest, data on RocksDB + local blob store on the 80 GB disk (a Hetzner Volume only if the Google export shows more than ~50 GB). Stalwart gets its own certificates by ACME. Firewall: 25, 465, 587, 993, 443 (and 80 for ACME) open; SSH by key only, from Max's and the admin's addresses. Config, `compose.yml` and the runbook live in the repo (`infra/mail/`, `docs/runbooks/mail-server.md`): provider-neutral, any VPS with port 25 works (ADR-028 portability).
- **Later option: Stalwart Cloud.** Because the CRM talks JMAP to Stalwart, moving from our VPS to Stalwart Cloud once it launches (2027) would need no CRM change: re-point the adapter, have Stalwart Labs migrate the mailboxes, keep the DNS pattern. Revisit when it has a published price, a region and an export path; it removes the port 25 wait, IP warm-up and our operations work, at a likely minimum of 25 paid mailboxes.
- **Accounts:** one per employee (`name@lift.md`) and the shared ones (`office@`, `service@`, per ADR-065 defaults), aliases as today in Google. Max (or the admin) manages them in Stalwart's admin WebUI; the CRM does not create mailboxes in this plan.
- **Webmail = CRM Mail.** The M9 module keeps its screens (Gmail-like, Max's rules), privacy rules (personal mailbox owner-only, shared inboxes members-only) and work-queue actions. Only the provider changes: a JMAP adapter next to the Gmail adapter (section 4).
- **Phones:** staff add the account in their phone's mail app (IMAP/SMTP, autoconfig) as a second way in; it is also the way to read 2FA codes when the CRM is not signed in (risk R6).

## 3. DNS (Cloudflare, by Max or with his token; all "DNS only", never proxied)

| Record | Value (sketch) | When |
|---|---|---|
| A / AAAA `mail.lift.md` | server IPv4 / IPv6 | setup |
| PTR (Hetzner Console) | IPv4 and IPv6 → `mail.lift.md` | setup |
| MX `lift.md` | `10 mail.lift.md` (today Google) | cut-over; TTL 300 a week before |
| SPF TXT `lift.md` | `v=spf1 mx include:_spf.google.com ~all` during migration, then `v=spf1 mx -all` (+ transactional sender if it sends as `@lift.md`) | setup / after cut-over |
| DKIM TXT | two selectors from Stalwart (RSA-2048 and Ed25519); Google's selector stays until Workspace ends | setup |
| DMARC TXT `_dmarc.lift.md` | `p=none; rua=mailto:dmarc@lift.md` → `quarantine` after 2 clean weeks → `reject` after 4 more | setup, then stepped |
| MTA-STS | TXT `_mta-sts` + `mta-sts.lift.md` A record to the server (Stalwart serves the policy), mode `testing` → `enforce` | after cut-over |
| TLS-RPT TXT `_smtp._tls` | `v=TLSRPTv1; rua=mailto:tls-reports@lift.md` | setup |
| Autoconfig | CNAME `autoconfig`, `autodiscover`; SRV `_imaps._tcp`, `_submissions._tcp`, `_jmap._tcp` | setup |
| CAA | allow Let's Encrypt for `mail.lift.md` | setup |
| Transactional (Q2 option A) | `notify.lift.md`: the provider's DKIM, SPF and return-path records | setup |

The public website records (WordPress at `lift.md`, `new.lift.md`, `crm`, `staging`, `qr`) are untouched.

## 4. CRM rework scope (M9 module)

The current port `MailboxGateway` (`src/modules/mail/ports.ts`) is Gmail-shaped: history ids, labels, Gmail search strings, Google consent URL. JMAP (RFC 8620/8621) maps onto it closely, so the module, schema and screens stay; the port becomes provider-neutral.

| Gmail today | JMAP (Stalwart) |
|---|---|
| `history.list` from a `historyId` | `Email/changes` and `Mailbox/changes` from a `state` string (`cannotCalculateChanges` = our `cursor_expired`) |
| labels (`INBOX`, `UNREAD`, `TRASH`, user labels) | `mailboxIds` (a message can sit in several, like labels) and keywords (`$seen`, `$flagged`, `$draft`) |
| `messages.list?q=newer_than:90d` | `Email/query` with a `filter` (date, text, mailbox) and server full-text search |
| `format=metadata` / `raw` / attachment | `Email/get` properties / blob download by `blobId` |
| `messages.modify` | `Email/set` (keywords, mailboxIds) |
| `messages.send` in a thread | `Email/set` (create in Sent/Drafts) + `EmailSubmission/set`; threads by `threadId` natively |
| Google OAuth (Internal app), refresh token sealed | Stalwart OAuth client `lift-crm` (admin-registered, secret), authorization code + PKCE, refresh token sealed with `CREDENTIALS_MASTER_KEY`, same worker exchange (no external call in a request) |

Where JMAP does **not** map one to one (architect review, 2026-12-19), and the adapter must handle it:

- Every JMAP message sits in at least one mailbox, so "archive = remove INBOX" becomes a move to the `archive`-role mailbox and trash a move to `trash`; mailbox ids are opaque and looked up by role; unread is "no `$seen`". `engine/rules.ts` stops testing literal Gmail labels.
- `Email/changes` gives only created/updated/destroyed ids, not label diffs: the adapter re-reads `mailboxIds` and `keywords` of updated ids; the stored cursor holds both the Email and the Mailbox state (the `backfill:` prefix of `service/sync.ts` still fits).
- Sending is blob upload, `Email/import` (threading from `In-Reply-To`/`References`), then `EmailSubmission/set` with an `identityId` (Identities for `office@`, `service@` set up in Stalwart). Not atomic: the retry check of ADR-065 (deterministic Message-ID) also checks the submission's status, so an imported but unsent message is never counted as sent.
- Stalwart refresh tokens may rotate: the port gets a way to hand a new token back for re-sealing; revocation support (RFC 7009) is checked in the R2 spike, else disconnect deletes the token and the OAuth client grant is removed in Stalwart.
- Shared inboxes: an admin connects `office@` once by signing in as that account (as with Google today); members never get its password.
- Ids and threads differ from Gmail's: at cut-over the reconnect **re-keys** existing rows by `rfc_message_id` so thread links, client matches, queue status, assignees and sent records survive (no duplicate import).

Phases (each one PR into `main`, TDD, standard gate):

1. **R1 Provider-neutral port.** More than a rename: neutral error class (today `gatewayErrorCode` detects `GmailError` by name), folders/keywords instead of labels in `engine/rules.ts`, `gmail_*` columns and the `label` table moved by expand/contract migrations, `mail.mailbox.provider` (`gmail` | `jmap`) and a two-part cursor, `mail.thread.modified.v2` event payload. The Gmail adapter keeps passing all its tests; `MAIL_GATEWAY` gains `jmap`; each mailbox records its own provider, so both run side by side during migration.
2. **R2 JMAP adapter + fake + contract tests.** `src/integrations/jmap` over `fetch` (no SDK, like Gmail): session discovery, batching, state-based sync, blobs, import + submission, token rotation; a fake for unit tests and the Railway demo; **contract tests in CI against a pinned Stalwart container** (fakes alone miss JMAP quirks); connect flow against Stalwart's OAuth; sync every 60 s as today (JMAP push later, if wanted).
3. **R3 What Gmail gave us for free**, on a separate JMAP-only interface (not the core port, since Gmail goes away): compose a new message, reply-all and forward (M9 phase 6 already plans replies and signatures), drafts on the server, folders (Inbox, Sent, Drafts, Junk, Trash, Archive, own folders), Junk / Not junk that trains Stalwart's filter, server-side full-text search, address autocomplete (register contacts + recent correspondents), out-of-office reply (JMAP `VacationResponse`), quota bar. Password and app passwords stay on Stalwart's own account page (a link), not rebuilt. **Request rule:** writes (send, move, flags, drafts, vacation) go through the outbox and worker as today; read-only lookups that must be live (search, opening an older message, quota) call Stalwart from the request with a 3-second timeout and a clear "mail server not reachable" state. That is an exception to "no external calls inside a request" and is written into ADR-098 for Max to approve.
4. **R4 Older mail.** M9 backfills 90 days. The CRM keeps the 90-day local copy and fetches anything older from Stalwart on demand (read-only, rule above), so years of history stay on the mail server, not in the CRM database.
5. **R5 2FA codes through Telegram.** Before cut-over (not a follow-up): a user whose Telegram is linked gets the sign-in code from the bot as well as by email, so a mail-server outage cannot lock staff out of the CRM that is now their webmail (risk R6).
6. Remaining M9 phases (shared-queue actions, attachments, bin and erase, e2e and axe) continue on the neutral port. After the 30-day rollback window the Gmail adapter goes into the PROGRESS delete-zone.

Docs that move with this code: ADR-065 marked partly superseded (not rewritten), DATABASE.md (mail schema), ARCHITECTURE.md (integration list and jobs table), API.md (any new mail routes), SECURITY.md (Stalwart OAuth secret in `platform.integration_credential`, admin access to mail), DEPLOYMENT.md (mail server, env vars).

No new npm dependency is expected (JMAP is JSON over HTTPS; `postal-mime` and `sanitize-html` stay). Server tools (`restic`, `imapsync`) run on the VPS, not in the CRM image.

## 5. Migration from Google Workspace (no data loss, rollback in minutes)

1. Order the server (starts Hetzner's one-month clock for port 25), install Stalwart, accounts, DNS except MX. Inbound tests on a test subdomain.
2. After the unblock: send real low-volume mail from 2 to 3 staff mailboxes for 2 to 4 weeks (warm-up), check Gmail, Outlook.com, Yahoo and mail.ru/yandex placement and the DMARC reports.
3. Copy mail: per user, a Google Takeout mbox export imported into Stalwart, or `imapsync` with a Google app password (needs 2-step verification on that Google account). First pass days before the cut-over.
4. Cut-over on a weekend, never on days 1 to 3 of a month (billing close): MX to `mail.lift.md`, second `imapsync` pass for the delta, CRM mailboxes reconnected from Gmail to Stalwart, phones re-added.
5. Workspace stays paid for 30 more days (stragglers, rollback: MX back to Google), then Max downgrades or cancels. Calendar, Drive and Meet go with it unless kept (Q4).

## 6. Backups and monitoring

- **Backups:** Hetzner daily server backups (7 kept, crash-consistent only) + nightly `restic` of a consistent Stalwart export (risk R13) to `lift-backups/mail/` in R2, encrypted with a key Max keeps (as ADR-096; R2 has 10 GB free, then about USD 0.015 per GB a month). A restore drill on a throwaway server before the cut-over and every quarter.
- **Monitoring:** Better Stack (Phase 5) checks HTTPS, IMAPS and SMTP ports and a daily heartbeat from the backup; a weekly blocklist check (Spamhaus, Barracuda, UCEPROTECT, Microsoft SNDS) alerts through the CRM's Telegram technical notices; DMARC and TLS reports read in Stalwart's report viewer; disk at 80 % alerts. Stalwart and OS updates monthly (unattended security updates, Stalwart pinned and bumped by hand after reading the release notes).

## 7. Costs (monthly, excl. VAT)

| Item | Cost |
|---|---|
| Hetzner CPX22 Helsinki + backups | about EUR 20 (CPX12 at about EUR 12 if mail volume proves small) |
| R2 mail backups | EUR 0 to 1 |
| Transactional sender (Q2 option A) | EUR 0 (Brevo free, 300 a day) to USD 9 |
| Stalwart Community | EUR 0 |
| **Saving** | the Google Workspace Business Starter licences (about 10 users; Max's Google Admin bill has the exact figure), minus anything kept (Q4) |
| **Hidden cost** | operations time: about 1 to 2 hours a month in quiet months, more after a blocklisting or a Stalwart upgrade with breaking changes; developer time for R1 to R5 (about 5 PRs) plus the remaining M9 phases |

## 8. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Hetzner refuses the port 25 unblock or the IP sits in a blocklist (Hetzner ranges sometimes do) | Ask early; if refused, relay outgoing mail through a smarthost on 587 (Brevo or similar), keep inbound on our server |
| R2 | New IP, poor inbox placement at Microsoft/Outlook | Warm-up, full SPF/DKIM/DMARC/PTR, Microsoft SNDS and JMRP sign-up, client invoices on the separate sender (Q2) |
| R3 | Server down = no mail in or out | Senders retry for days (SMTP), Hetzner backups, documented rebuild from repo + restic in under 2 hours; uptime alert |
| R4 | Mail lost (disk, mistake) | Hetzner backups + encrypted off-site restic + quarterly restore drill |
| R5 | One person knows how it runs | Runbook in the repo, config as code, Max holds all accounts and keys |
| R6 | 2FA codes are emailed to `@lift.md`: if the CRM is the only webmail, a signed-out user can't read the code there | Phones keep the mail app; 30-day trusted device (ADR-068); follow-up option: codes also through the linked Telegram bot |
| R7 | Losing Google Calendar, Drive, Meet and "Sign in with Google" accounts tied to staff addresses | Q4: inventory before cut-over; keep 1 to 2 Workspace licences or move calendars to Stalwart (CalDAV) |
| R8 | Stalwart breaking changes between versions (0.16 had several) | Pin version, read notes, test the upgrade on a snapshot first |
| R9 | Security of a public server | Key-only SSH from fixed IPs, firewall, fail2ban-style limits in Stalwart, unattended security updates, admin WebUI behind 2FA and reachable only from fixed IPs |
| R10 | ADR-065's "nobody, not even the Global Admin, reads a personal mailbox" holds in the CRM but not on the server: Stalwart's admin can reset passwords or impersonate, and server backups hold every mailbox (with Google, Google was that admin) | Say so honestly in the ADR; admin account used only by Max, 2FA, IP-restricted; impersonation not granted to the CRM's client; admin actions logged by Stalwart and reviewed; staff notice (Law 195/2024) updated |
| R11 | Erase requests and retention now reach our own server and its backups | Erase by address runs in Stalwart too; backup retention 30 days so erased mail ages out; written in the runbook |
| R12 | No virus scanning (Gmail did it); phone IMAP access skips the CRM's attachment scan | ClamAV on the mail server through Stalwart's milter/MTA hook (fits the CPX22's 4 GB), before mail is stored |
| R13 | Live RocksDB copied while running is only crash-consistent | Backup uses Stalwart's own export (or a short stop and snapshot), named exactly in the runbook and proven by the restore drill |

## 9. What Max does himself

1. Approve this plan and answer Q1 to Q4.
2. Create the Hetzner account (company details, payment card) and order the server, or let a session do it with a Hetzner API token he creates (no purchase without his yes).
3. After one month and the first invoice: send the port 25 unblock request (a ready text is in the runbook).
4. Add the DNS records in Cloudflare (or give a scoped DNS token for `lift.md`).
5. Open the transactional sender account if Q2 = A (company details, domain verification).
6. Keep the Stalwart admin password, the restic key and the OAuth client secret in his password manager.
7. Per staff member: Google app password or Takeout export for the copy, and phone setup on cut-over day (instructions provided).
8. After 30 days: downgrade or cancel Workspace.

## 10. Questions for Max (defaults until he answers)

- **Q1 Webmail:** answered 2026-12-19: our own, inside the CRM (no third-party webmail).
- **Q2 CRM system mail** (SoWs and invoices to 200+ clients, 2FA codes, set-password links): A) a separate transactional sender (Brevo, EU) from `notify.lift.md` (default, recommended: billing mail does not ride on a brand-new IP, and our server's reputation is not hit by bulk sends); B) through our own Stalwart (one vendor less).
- **Q3 Timing:** A) start now in parallel, not blocking CRM go-live: order the server now so the one-month port clock runs, cut over in about 5 to 6 weeks (default, recommended); B) after CRM go-live, on Google until then; C) before go-live, go-live waits for the mail move.
- **Q4 Google extras:** does the team use Google Calendar, Drive, Meet or "Sign in with Google"? Default: only mail moves; keep one Workspace licence (Max) until that is checked.

## 11. ECC gates for this work

- ECC 2.2.3 rules vendored; agents `planner`, `architect`, `security-reviewer`, `database-reviewer`, `typescript-reviewer` and skills `search-first`, `tdd-workflow`, `verification-loop` are available in this session.
- Search-first done (section 1): Stalwart over Postfix + Dovecot + Rspamd (one binary, JMAP, built-in DKIM/DMARC/ACME) and over Mailcow/Mail-in-a-Box (heavier stacks, no JMAP or older); own webmail in the CRM over Roundcube/SnappyMail/Bulwark (Max's choice).
- Architect review (ECC `architect` agent, 2026-12-19) folded in: JMAP mismatches, R1 scope, re-keying, R5, request-rule exception, risks R10 to R13.
- Acceptance criteria: ROADMAP section "Own mail server (Stalwart, ADR-098)".
- Each R-phase PR: TDD, `security-reviewer` (credentials, OAuth, external calls), `database-reviewer` (migration), `typescript-reviewer`, verification loop, ECC audit at the end.
