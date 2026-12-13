# M9 · Email inbox (Gmail) and corporate file storage

Status: **posted to Max 2026-12-13 for confirmation. Nothing gets built before he confirms.** It is part of the **first production version** (Max, 2026-12-13: "i want to add email inbox both private and shared with google workspace in our first production version"), so it is built alongside Phase 5 and is a go-live item. Phases run on a fake mailbox; real mailboxes connect only on production (the Railway demo environment stays demo-only), after the Google setup and the lawyer's notice.

**Revision 2 (Max, 2026-12-13 12:48 Chisinau):** "personal email i meant individual corporate email, modify scope" and "files from emails - option to copy them to Private / Shared Corporate Storage on Railway". So a personal mailbox is each employee's own `@lift.md` mailbox, shown in full to its owner as their inbox; the Google scope is `gmail.modify` (read, send, mark read, archive, label, trash); and attachments can be saved to a new **Files** area with Private (per user) and Shared (company) storage in the Railway bucket.

- **Branch:** plan on `claude/project-thread-6jarz5` (PR #58). The build gets its own branches off `main`.
- **Sources:** PRD milestone 8 open question "what should integrate email do?"; [ADR-037](../../docs/DECISIONS.md#adr-037) OQ-20 (Gmail today); [ADR-061](../../docs/DECISIONS.md#adr-061) (M8: outgoing only, "no mailbox reading"); [ADR-002](../../docs/DECISIONS.md#adr-002); ARCHITECTURE 3.5 to 3.7; SECURITY section 4; the Phase 5 plan `.claude/plans/p5-production.plan.md` (PR #57, ADR-064).
- **Gates:** [.claude/rules/quality-gates.md](../rules/quality-gates.md). ECC plugin 2.2.3 is active (agents `planner`, `architect`, `tdd-guide`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`; skills `search-first`, `verification-loop`, `tdd-workflow`). Nothing this milestone needs is missing.

## What M9 adds

M8 decided "send only, never read mailboxes". M9 reverses that on purpose:

1. **Personal inbox.** Each employee connects their own corporate Gmail (`name@lift.md`) and works it in the platform: read, reply, mark read or unread, archive, label, move to trash. Changes go back to Gmail, so Gmail and the platform stay in step. Only the owner sees their inbox.
2. **Client timeline.** Threads with a client's addresses (client email and contact emails from the register) also show on that client's page, from personal and shared mailboxes, unless the owner marked the thread Private.
3. **Shared inboxes.** `office@lift.md`, `service@lift.md` and similar become queues: assign, close (archives in Gmail), and turn an email into an idle (stop) report, a purchase request or a project task, linked both ways.
4. **Replies from the platform** go out through Gmail from the mailbox the email arrived in, in the same thread and in Sent.
5. **Files.** A new Files area with **Private** storage (each user's own) and **Shared** corporate storage (company folders), in the Railway bucket. Any email attachment can be saved to either with "Save to Files"; files can also be uploaded, downloaded, renamed, moved and deleted there.

M8's outgoing document email stays as it is (SMTP; Phase 5 uses the Google Workspace SMTP relay). The proposed ADR-065 amends ADR-061 and settles the email part of OQ-20.

## Search-first findings (2026-12-13)

| Question | Finding | Choice |
|---|---|---|
| Gmail API or IMAP | Password access to Workspace mail is off; IMAP needs OAuth and the full-access scope `https://mail.google.com/` (includes permanent delete) and has no Gmail thread ids or labels as such. The Gmail API has narrower scopes, history-based sync, thread ids, labels and `messages.send` into a thread. | **Gmail API.** |
| Scope | `gmail.modify` (restricted): read, compose and send, labels, archive, trash; it does **not** allow permanent deletion that bypasses Trash. `gmail.readonly` + `gmail.send` can't mark read or archive. | **`gmail.modify`** (Max, revision 2), plus `openid` and `email`. Nothing else. |
| Verification by Google | Restricted-scope verification and the yearly security assessment are waived for "internal use only" apps (consent screen user type **Internal**; only lift.md accounts can sign in). | **Internal app** in a Cloud project under the lift.md organization. No verification, no cost. |
| Per-user OAuth or domain-wide delegation | Delegation lets one service-account key read and change *every* mailbox in the domain. | **Per-mailbox OAuth**, one revocable refresh token per mailbox. |
| Push or polling | Push needs Cloud Pub/Sub, `watch` renewed every 7 days, and still a `history.list` fallback. Quota: 6,000 units per user per minute; `history.list` 2, `messages.get` 20 (60 for `raw`), `messages.send` 100. | **Poll `history.list` every 60 s** per mailbox from the worker (about 50 units a minute for 25 idle mailboxes). Push later if needed. |
| Google client library | `@googleapis/gmail` 22.2.0 + `google-auth-library` 11.4.0. We need about 10 REST calls. | **No Google SDK**; a small `fetch` adapter in `src/integrations/gmail` with a fake. |
| MIME parsing | `postal-mime` 4.2.1 (MIT-0, 0 dependencies); `mailparser` 3.15.4 (9 dependencies). | **`postal-mime`** (new dependency, needs approval). |
| Building replies | `nodemailer` (already a dependency) `MailComposer`. | Reuse. |
| HTML sanitizing | `sanitize-html` 2.18.2 (MIT, server-side); DOMPurify needs `jsdom` on the server. | **`sanitize-html`** (new dependency, needs approval) plus a sandboxed `iframe`. |
| File storage | The platform already stores files in the S3 bucket through `documents` (`storeFile`, sha256, presigned downloads with `@aws-sdk/s3-request-presigner`). On Railway that is the `lift-files` Storage Bucket, encrypted at rest (ADR-064). No general file area exists today; files belong to a module record. | **New `files` module** on the same `documents` storage. No new dependency, no new service. |
| Malware scanning | M5 phase 1 (PR #54) adds upload scanning. | Reuse for attachments and Files uploads; until scanned, a file can't be downloaded. |
| Data protection | Law 195/2024 (GDPR-aligned) applies from 23 August 2026. | Owner-only personal inboxes, Private threads, a retention period, erase by address, and a staff and client notice checked by the lawyer. |

## Scope

In:
1. **Connect.** "Connect Gmail" on the profile for the user's own corporate mailbox (the Google account must equal the user's login email). Admin page "Shared Inboxes" to connect a company address by signing in as it once, with a member list. Disconnect revokes the token.
2. **Sync.** Worker job per mailbox every 60 s from the Gmail history cursor; 90-day backfill on connect; full resync when the cursor expires. Messages, labels, read and archive state come in; the platform's changes go out.
3. **Personal inbox** at `/mail`: Inbox, Sent, Archive, labels, search by sender and subject, unread counts. Actions: Reply, Reply All, Mark Read or Unread, Archive, Label, Move to Trash, Mark Private, Link to Client, Save Attachment to Files.
4. **Client timeline.** An "Email" card on the client page.
5. **Shared inbox queue** at `/mail/inboxes/[id]`: Open, Assigned and Done tabs, assignee. Actions: Assign, Close (archives in Gmail), Reopen, Link to Client, Create Idle Report (servicing `recordIdlePeriod`), Create Purchase Request (procurement `createRequest`), Create Project Task (projects `createTask`), Reply, Save Attachment to Files.
6. **Replies.** Plain text, original quoted. Request → outbox → job `mail.send` → `messages.send` with thread id, `In-Reply-To`, `References`.
7. **Files** at `/files`: My Files (private) and Shared (folders). Upload, download, new folder, rename, move, delete (to a 30-day bin). "Save to Files" on an attachment picks the place.
8. **Privacy and retention.** Private flag, private address list, erase by address, nightly purge.

Out: Pub/Sub push; IMAP; non-Gmail providers; composing new emails that aren't replies; attachments in replies; permanent delete in Gmail (Trash only); matching clients by domain; AI triage; calendar; Google Drive sync; file versioning, sharing links to outsiders, in-browser editing; per-folder access lists beyond the rule below.

## Definitions (defaults; see questions)

| Item | Rule |
|---|---|
| Register addresses | `register.client.email` and active `register.client_contact.email`, lowercased, via a `ClientAddressBook` port (register's public API, wired in composition) |
| Outside participant | An address whose domain is not in `MAIL_COMPANY_DOMAINS` (default `lift.md`) |
| Client link | A thread links to every client whose register address is an outside participant; links are refreshed when register addresses change |
| Visibility | Personal mailbox: the whole mailbox to its owner only. Its client-linked threads also to `mail.client.read` holders on that client's page, unless the owner marked the thread Private or put the address on their private list. Shared mailbox: members only. Private threads and private files are the owner's alone, the Global Admin included |
| Two-way state | Read, archive, labels and trash done in the platform are sent to Gmail by job `mail.modify` (outbox); changes made in Gmail arrive with the next sync. Last change wins |
| Backfill | 90 days back on connect |
| Attachments | Copied to storage at import for shared inboxes and client-linked threads (up to 25 MB per message). For other personal mail, "Open" or "Save to Files" fetches the attachment through a worker job (ready in seconds), so the bucket doesn't fill with every attachment of every mailbox. Executables blocked; download only after a clean scan |
| HTML | Sanitized on import; shown in a sandboxed `iframe` without scripts, forms or remote images (inline `cid:` images only) |
| Reply | Deterministic `Message-ID` (`<mail-out-{id}@lift.md>`); a retry searches the mailbox for it first, so a retried job sends once |
| Retention | Client-linked threads: 3 years after the last message (or as long as a linked work item). Other personal mail: as long as the mailbox is connected and the message is still in Gmail (trash or delete in Gmail removes it here at the next sync). Disconnected mailbox: unlinked threads deleted after 30 days. Backups catch up when they expire (about 4 weeks) |
| Files: private | Only the owner. Leaving the company: an admin with `files.manage` can move a deactivated user's private files to Shared (audited) |
| Files: shared | Top folders created by `files.manage` holders, each open to everyone with `files.shared.read` (read) and `files.shared.write` (change) |
| Files: limits | 100 MB per file; delete goes to a bin for 30 days, then purged; no total quota (Railway bucket is pay per GB) |

## Data model

Schema `mail`:

| Table | Content |
|---|---|
| `mailbox` | kind (`personal`, `shared`), address (unique), owner user (personal), status (`connecting`, `active`, `paused`, `error`, `disconnected`), history cursor, last sync, error code, connected and disconnected at |
| `mailbox_secret` | refresh token sealed with SecretBox (context `mail:mailbox:{id}`, `CREDENTIALS_MASTER_KEY`), scopes |
| `oauth_code` | sealed code, mailbox, user, expiry (deleted once used) |
| `inbox_member` | shared mailbox, user |
| `private_address` | user, address |
| `thread` | mailbox, Gmail thread id (unique per mailbox), subject, last message at, private flag; shared only: status (`open`, `assigned`, `done`), assignee, version |
| `thread_client` | thread, client (FK `register.client`) |
| `message` | thread, Gmail message id (unique per mailbox), RFC Message-ID, direction, sent at, snippet, text body and sanitized HTML (1 MB cap each), size, label ids, unread, in trash |
| `label` | mailbox, Gmail label id, name, type |
| `participant` | message, role, address (citext, indexed), name |
| `attachment` | message, Gmail attachment id, name, type, size, file (documents, null until fetched), state (`remote`, `stored`, `too_large`, `blocked`, `pending_scan`) |
| `thread_link` | thread, entity type (`idle_period`, `purchase_request`, `project_task`), entity id, by, at |
| `outgoing` | thread, mailbox, requested by, body, status, Gmail id, error code |

Schema `files`:

| Table | Content |
|---|---|
| `folder` | space (`private`, `shared`), owner user (private), parent, name (unique among siblings), deleted at |
| `entry` | folder, documents file id, name, type, size, source (`upload`, `mail_attachment` with the attachment id), created by and at, deleted at |

Guards: append-only message and participant rows (purge removes whole threads); `outgoing` status moves forward only; a private folder's entries can't move to another user's private folder; neither schema is granted to `lift_readonly`; no published view exposes mail or file content.

## Permissions

| Code | Allows | Roles (default) |
|---|---|---|
| `mail.connect` | connect and use one's own corporate mailbox in the platform | office roles (not technician, not installation) |
| `mail.client.read` (sensitive) | the Email card on client pages | accounting, servicing, sales, admin, management |
| `mail.inbox.read` | read shared inboxes one is a member of | office roles |
| `mail.inbox.work` | assign, close, link, create items, reply in those inboxes | office roles |
| `mail.inbox.manage` (sensitive) | connect shared mailboxes, members | admin |
| `mail.erase` (sensitive) | erase stored correspondence with an address | admin |
| `files.private` | own private storage | all staff |
| `files.shared.read` | read Shared | office roles |
| `files.shared.write` | upload, rename, move, delete in Shared | office roles |
| `files.manage` (sensitive) | top folders, the bin, moving a leaver's private files to Shared | admin |

Membership of a shared inbox is data, not a permission: the Global Admin also needs it, and never sees Private threads or another user's private files or mailbox.

## Ports, adapters, jobs, events

- **`MailboxGateway` port:** `authUrl`, `exchangeCode`, `profile`, `listHistory`, `getMessage` (metadata or raw), `getAttachment`, `listLabels`, `modify` (add and remove labels, which covers read, archive and trash), `findByMessageId`, `send`, `revoke`. Adapter `src/integrations/gmail` (plain `fetch`, Zod-parsed responses, 15 s timeout, backoff on 429 and 5xx); `FakeMailbox` for tests and the local demo (fixture `.eml` files).
- **OAuth without external calls in a request:** `/api/v1/mail/oauth/start` redirects with a sealed `state` (session and mailbox, 10 minutes), PKCE, `access_type=offline`, `prompt=consent`, `hd=lift.md`, `login_hint`. The callback only checks `state` and stores the sealed code; job `mail.connect` exchanges it, checks the Google address equals the mailbox's, stores the token and starts the backfill. The page polls the status.
- **Jobs:** `mail.connect`, `mail.sync` (every minute, one singleton per mailbox, bounded batch), `mail.modify` (outbox, debounced per thread), `mail.send` (outbox, 5 retries, Message-ID check), `mail.fetch-attachment`, `mail.revoke`, `mail.purge` (nightly 03:00 Chisinau), `mail.erase`, `files.purge-bin` (nightly).
- **Events:** `mail.thread.received.v1` (bell to members of a shared inbox), `mail.sync.failed` and `mail.send.failed` (bell to owner or to `mail.inbox.manage`).
- **Composition ports:** `ClientAddressBook` (register); `IdleReportCreator`, `PurchaseRequestCreator`, `ProjectTaskCreator` (servicing, procurement, projects; each runs under the acting user with its own permission check and audit row; the link is written in the same transaction); `FileSaver` (files, used by mail's "Save to Files": copies the stored attachment's object into a files entry, no second download).

## Routes and screens

- Menu (Overview section, which never folds): **Mail** (personal inbox plus the user's shared inboxes with unread counts) and **Files**. Administration: **Shared Inboxes**. This places two daily tools at the top; Max may move them.
- `/mail`, `/mail/threads/[id]`, `/mail/inboxes/[id]`; profile "Email" card (connect, status, pause, disconnect, private addresses); `/admin/mail`.
- Client page "Email" card (latest 10 threads, "All Emails").
- `/files` (My Files, Shared; breadcrumb, table of folders and files, upload by button or drop, bin).
- `GET /api/v1/mail/oauth/start`, `GET /api/v1/mail/oauth/callback`, `GET /api/v1/mail/attachments/[id]`, `POST /api/v1/files/upload`, `GET /api/v1/files/[id]` (presigned download after permission and scan checks).
- ro, ru and en; loading, empty, error and disabled states; components from `@/ui`; new `SafeHtmlFrame` and `FileBrowser` go into `/ui-preview` and UI-COMPONENTS.md.

## Google setup (Max, as Workspace super admin; about 20 minutes, free)

1. Google Cloud console as a lift.md admin: project `lift-md-platform` under the lift.md organization.
2. Enable the Gmail API.
3. OAuth consent screen: user type **Internal**, app name "lift.md platform", support email; scopes `openid`, `email`, `https://www.googleapis.com/auth/gmail.modify`.
4. OAuth client "Web application" with redirect URIs `{APP_URL}/api/v1/mail/oauth/callback` (production, staging) and `http://localhost:3000/api/v1/mail/oauth/callback`.
5. Client id and secret into Railway production as `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (never in chat or Git).
6. Admin console → Security → API controls: mark the app **Trusted** if third-party access is restricted.
7. A test mailbox (for example `platform-test@lift.md`) for the production checks.

## Phases

| # | What | Exit check |
|---|---|---|
| 1 | ADR-065; `mail` schema and grants; permissions (catalogue sync, ADR-045); `MailboxGateway`, `FakeMailbox`, Gmail adapter; `ClientAddressBook` | Database review; adapter tests on recorded responses; `lift_readonly` has no access (test) |
| 2 | Connect and disconnect (OAuth, `mail.connect`, sealed tokens, `mail.revoke`), profile card, `/admin/mail` and members | Security review; callback makes no outbound call (test); a personal mailbox must match the user's email; e2e on the fake: connect, active, disconnect |
| 3 | Pure `mail/engine` (participants, client links, retention dates, label mapping); `mail.sync` (backfill, cursor expiry, `postal-mime`, `sanitize-html`, attachment rules) | Golden `.eml` fixtures (RO/RU encodings, inline images, forwarded, HTML-only, 30 MB attachment); re-running a sync stores nothing twice; XSS fixtures inert |
| 4 | Personal inbox `/mail` and thread page, `SafeHtmlFrame`; `mail.modify` (read, archive, label, trash); Private and private list; client "Email" card | Component and axe tests (light, dark, phone); another user and the Global Admin get 404 on someone's thread; Private threads don't show on client pages; Gmail gets the modify call (fake). **Demo checkpoint 1** |
| 5 | Shared inbox queue: assign, close, reopen, link, create idle report, purchase request, project task; bell | e2e ro: new email → assign → Create Idle Report → links both ways; non-members 404 |
| 6 | Replies: compose, `mail.send`, Message-ID check, status, failure bell | A retried job sends once (fake); right thread headers; only the owner replies from a personal mailbox |
| 7 | `files` schema and module, `/files` with `FileBrowser`, upload and download via `documents`, bin; "Save to Files" from mail (`mail.fetch-attachment` when needed) | e2e ro: save an attachment to My Files and to a Shared folder, download it; private files invisible to others incl. Global Admin; 100 MB limit; scan state respected. **Demo checkpoint 2** |
| 8 | Retention, erase by address, files bin purge, leaver hand-over; log redaction | Integration tests on purge dates, erase and hand-over; no subject, body, address, file name or token in logs or audit rows |
| 9 | Demo seed (a `Demo:` shared inbox and a demo personal mailbox on the fake, shared folders with sample files); docs; verification loop; ECC audit | Full gate green. **Demo checkpoint 3**. At go-live: test mailbox checks on production, then shared inboxes, then personal mailboxes |

PRs: A = 1–2, B = 3–4, C = 5–6, D = 7, E = 8–9. Test-first. Database review on 1, 3, 7, 8; security review on 2 to 8; TypeScript review on every PR.

## Go-live coordination with Phase 5

- Production on Railway (Amsterdam), origin from `APP_URL` (crm.lift.md by default, demo moves to staging.lift.md); the OAuth redirect URIs follow it.
- Outbound traffic open; no static IP needed for Google.
- Railway encrypts all stored data at rest with AES-256 (volumes, backups, point-in-time archives, buckets, variables; ADR-064 on PR #57); the R2 copies are encrypted before upload. Backups hold mail and files too.
- Platform notifications use the Workspace SMTP relay; replies use the Gmail API.
- **Sizing for Phase 5 (revised for full personal inboxes and Files):** about 20 users, 2 shared inboxes: about 250,000 messages a year, 3 to 5 GB of database a year; attachments copied only for shared and client mail plus what people save to Files, roughly 20 to 60 GB a year in the bucket.
- Go-live items from M9: Google setup, env vars, the lawyer's notice, test mailbox checks, then shared inboxes, then personal mailboxes.

## Risks

- **Staff mail in the platform.** Personal inboxes are owner-only, Private threads and private files are owner-only even for the Global Admin, no published views, tested in integration tests.
- **`gmail.modify` can change mail.** No permanent delete exists in the scope; trash is recoverable in Gmail for 30 days; every platform action on a message is audited (ids only).
- **Malicious HTML or attachments.** Sanitize, sandboxed frame with CSP, no remote images, scan before download, executables blocked.
- **Token theft.** Sealed tokens, worker-only use, revoke on disconnect, Internal app.
- **Two-way conflicts.** Last change wins; sync re-reads Gmail's state each minute.
- **Duplicate reply.** Deterministic Message-ID plus search before resend.
- **Bucket growth.** Lazy attachment fetch for personal mail; bin purge; sizes shown per folder.
- **Legal notice** (Law 195/2024) checked by the lawyer before real mailboxes connect.

## Proposed ADR-065

Email inbox and corporate files (M9): Gmail API with per-mailbox OAuth (Internal app, scope `gmail.modify`; no domain-wide delegation, no IMAP, no Pub/Sub); the worker polls `history.list` every 60 s and pushes read, archive, label and trash changes back; OAuth code exchange in a worker job; a personal mailbox is the employee's own corporate mailbox, visible in full to its owner only, with client-linked threads also on client pages unless Private; shared inboxes for members only; replies through `messages.send` via the outbox with a deterministic Message-ID; sanitized HTML in a sandboxed frame; a new `files` module with private and shared storage on the existing `documents` bucket, where attachments can be saved; retention as defined in the plan; new dependencies `postal-mime` and `sanitize-html`, no Google SDK. Amends [ADR-061](../../docs/DECISIONS.md#adr-061) and settles the email part of OQ-20.

## Acceptance criteria (for ROADMAP M9)

- [ ] A staff user connects their own corporate Gmail and sees it Active within 1 minute; only the user's own address can be connected as personal; the refresh token is stored only sealed; disconnecting revokes it.
- [ ] A new email shows in the platform inbox within 2 minutes, and mark read, archive, label and trash done in the platform show in Gmail within 2 minutes (production check with the test mailbox, 10 emails each).
- [ ] A personal inbox, its Private threads and private files are invisible to every other user, the Global Admin included; client-linked threads that aren't Private show on the client page for `mail.client.read` holders (integration tests).
- [ ] An email in a shared inbox becomes an idle report, a purchase request or a project task in one action, linked both ways (e2e `mail-inbox.spec.ts`); non-members get 404.
- [ ] A reply lands in the same Gmail thread and in Sent (production check); a retried send job sends once (integration test).
- [ ] An attachment is saved to My Files or a Shared folder in one action and downloads with the same sha256 (e2e `files.spec.ts`).
- [ ] No subject, body, address, file name or token in logs or audit rows; no external call inside a request; `lift_readonly` can't read `mail` or `files`.
- [ ] Purge, erase by address, bin purge and leaver hand-over work as defined (integration tests).
- [ ] The Google OAuth app is Internal (Max's sign-off), and the lawyer approved the notice before the first real mailbox connects.
- [ ] Standard gate green (lint, format, typecheck, i18n, sql:check, unit, component, integration, build, e2e, auth e2e; axe light, dark, phone; no open critical or high security finding).

## Questions for Max (default in brackets)

1. **Shared addresses:** which, and real mailboxes or Google Groups? (`office@` and `service@`, real mailboxes. A Group can't be read through the Gmail API; we'd connect a real mailbox that receives it.)
2. **Personal inbox:** connecting optional or for everyone? (Optional per person.)
3. **Who sees client threads from personal inboxes?** (`mail.client.read`: accounting, servicing, sales, admin, management; the owner can mark Private.)
4. **History on connect.** (90 days.)
5. **Retention.** (Client-linked threads 3 years after the last message; the rest follows Gmail while connected; 30 days after disconnect.)
6. **Replies.** (Plain text, no attachments, replies only in M9.)
7. **"Task" from an email.** (Project task with a project picked; otherwise the inbox thread is the to-do.)
8. **Remote images.** (Blocked.)
9. **Client matching by domain.** (No, exact addresses only.)
10. **Shared Files access:** one rule for all office staff, or folders per department? (One rule: every office user reads and writes Shared; per-department folders later if needed.)
11. **Files of someone who leaves.** (An admin moves them to Shared; nothing is deleted automatically.)
12. **Menu placement.** (Mail and Files in the Overview section at the top; Shared Inboxes under Administration.)
13. **New dependencies:** `postal-mime` and `sanitize-html`. (Approve both; no Google SDK.)

To verify during implementation: quota costs on the day; label sync details (system labels vs user labels); the scanner API from M5 phase 1; worker memory with 25 MB raw messages (stream to storage if needed); presigned download expiry on Railway buckets.
