# M9 · Email inbox (Gmail) and corporate file storage

Status: **confirmed by Max 2026-12-13 13:05 Chisinau** (answers to the 13 questions plus "ok"; revision 3 below). Build start waits for his go on timing. It is part of the **first production version** (Max, 2026-12-13: "i want to add email inbox both private and shared with google workspace in our first production version"), so it is built alongside Phase 5 and is a go-live item. Phases run on a fake mailbox; real mailboxes connect only on production (the Railway demo environment stays demo-only), after the Google setup and the lawyer's notice.

**Revision 2 (Max, 2026-12-13 12:48 Chisinau):** "personal email i meant individual corporate email, modify scope" and "files from emails - option to copy them to Private / Shared Corporate Storage on Railway". So a personal mailbox is each employee's own `@lift.md` mailbox, shown in full to its owner as their inbox; the Google scope is `gmail.modify` (read, send, mark read, archive, label, trash); and attachments can be saved to a new **Files** area with Private (per user) and Shared (company) storage in the Railway bucket.

**Revision 3 (Max's answers, 2026-12-13 13:05 Chisinau):** shared addresses are real mailboxes; anyone can connect their own mailbox; a personal mailbox is seen by **no one** but its owner (no sharing to client pages); 90-day history; retention as proposed; replies can carry attachments, photos and links, with a corporate signature template per user that the Global Admin can edit; an email can be moved to a task when the user wants; clients can also be matched by domain, highlighted for the user; shared folders get per-folder read/write rights set by their creator, and the Global Admin can edit any folder's rights; a leaver's files go to Shared; My Files and Shared Files sit in the Overview menu; `postal-mime` and `sanitize-html` approved. Sections below are updated to match.

**Phase 5 built 2026-12-25** (see ADR-065, "As built in phase 5"): only project tasks, not general tasks, can be created from an email.

**Revision 4 (Max, 2026-12-25):** "да" to making Mail work fully, not only for reading. Phase 6 therefore also covers reply all, forward and new messages, and opening attachments; it was built before phase 5. Signatures are per address (Max, 2026-12-13), not per user. Phase 5 (shared inbox actions) follows as its own pull request.

- **Branch:** plan on `claude/project-thread-6jarz5` (PR #58). The build gets its own branches off `main`.
- **Sources:** PRD milestone 8 open question "what should integrate email do?"; [ADR-037](../../docs/DECISIONS.md#adr-037) OQ-20 (Gmail today); [ADR-061](../../docs/DECISIONS.md#adr-061) (M8: outgoing only, "no mailbox reading"); [ADR-002](../../docs/DECISIONS.md#adr-002); ARCHITECTURE 3.5 to 3.7; SECURITY section 4; the Phase 5 plan `.claude/plans/p5-production.plan.md` (PR #57, ADR-064).
- **Gates:** [.claude/rules/quality-gates.md](../rules/quality-gates.md). ECC plugin 2.2.3 is active (agents `planner`, `architect`, `tdd-guide`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`; skills `search-first`, `verification-loop`, `tdd-workflow`). Nothing this milestone needs is missing.

## What M9 adds

M8 decided "send only, never read mailboxes". M9 reverses that on purpose:

1. **Personal inbox.** Each employee connects their own corporate Gmail (`name@lift.md`) and works it in the platform: read, reply, mark read or unread, archive, label, move to trash. Changes go back to Gmail, so Gmail and the platform stay in step. Only the owner sees their inbox.
2. **Client timeline.** A client's page shows the shared-inbox threads with that client to members of those inboxes, plus the viewer's own personal threads with that client. Nobody sees someone else's personal mail.
3. **Shared inboxes.** `office@lift.md`, `service@lift.md` and similar become queues: assign, close (archives in Gmail), and turn an email into an idle (stop) report, a purchase request or a project task, linked both ways.
4. **Replies from the platform** go out through Gmail from the mailbox the email arrived in, in the same thread and in Sent, with attachments (uploaded, or picked from Files), photos, links and the user's corporate signature.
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
| MIME parsing | `postal-mime` 4.2.1 (MIT-0, 0 dependencies); `mailparser` 3.15.4 (9 dependencies). | **`postal-mime`** (approved by Max 2026-12-13). |
| Building replies | `nodemailer` (already a dependency) `MailComposer` builds multipart text + HTML with attachments and inline images (`cid:`). Gmail's limit is 25 MB per message. | Reuse. The compose box stays plain text with automatic links and pasted or attached photos; the HTML part is generated from it plus the signature, so no rich-text editor dependency is needed. |
| HTML sanitizing | `sanitize-html` 2.18.2 (MIT, server-side); DOMPurify needs `jsdom` on the server. | **`sanitize-html`** (approved by Max 2026-12-13) plus a sandboxed `iframe`. Also sanitizes signature templates. |
| File storage | The platform already stores files in the S3 bucket through `documents` (`storeFile`, sha256, presigned downloads with `@aws-sdk/s3-request-presigner`). On Railway that is the `lift-files` Storage Bucket, encrypted at rest (ADR-064). No general file area exists today; files belong to a module record. | **New `files` module** on the same `documents` storage. No new dependency, no new service. |
| Malware scanning | M5 phase 1 (PR #54) adds upload scanning. | Reuse for attachments and Files uploads; until scanned, a file can't be downloaded. |
| Data protection | Law 195/2024 (GDPR-aligned) applies from 23 August 2026. | Owner-only personal inboxes, a retention period, erase by address, and a staff and client notice checked by the lawyer. |

## Scope

In:
1. **Connect.** "Connect Gmail" on the profile for the user's own corporate mailbox (the Google account must equal the user's login email). Admin page "Shared Inboxes" to connect a company address by signing in as it once, with a member list. Disconnect revokes the token.
2. **Sync.** Worker job per mailbox every 60 s from the Gmail history cursor; 90-day backfill on connect; full resync when the cursor expires. Messages, labels, read and archive state come in; the platform's changes go out.
3. **Personal inbox** at `/mail`: Inbox, Sent, Archive, labels, search by sender and subject, unread counts. Actions: Reply, Reply All, Mark Read or Unread, Archive, Label, Move to Trash, Link to Client, Move to Task, Save Attachment to Files.
4. **Client timeline.** An "Email" card on the client page.
5. **Shared inbox queue** at `/mail/inboxes/[id]`: Open, Assigned and Done tabs, assignee. Actions: Assign, Close (archives in Gmail), Reopen, Link to Client, Create Idle Report (servicing `recordIdlePeriod`), Create Purchase Request (procurement `createRequest`), Create Project Task (projects `createTask`), Reply, Save Attachment to Files.
6. **Replies.** Text with automatic links, attachments (upload or from Files) and photos (inline), original quoted, the user's signature appended. Request → outbox → job `mail.send` → `messages.send` with thread id, `In-Reply-To`, `References`. Up to 25 MB per message.
7a. **Signatures.** A company signature template (HTML with fields: name, position, phone, email, company details from billing) and a per-user signature made from it. Each user sees theirs; the Global Admin (`mail.signature.manage`) edits the template and any user's signature.
7. **Files** at `/files/my` (My Files, private) and `/files/shared` (Shared Files). Upload, download, new folder, rename, move, delete (to a 30-day bin). "Save to Files" on an attachment picks the place. Each shared folder has its own rights: its creator gives users read or write, and the Global Admin (`files.manage`) can change any folder's rights.
8. **Privacy and retention.** Owner-only personal mail, erase by address, nightly purge.

Out: Pub/Sub push; IMAP; non-Gmail providers; composing new emails that aren't replies (and forwarding); a rich-text editor; permanent delete in Gmail (Trash only); AI triage; calendar; Google Drive sync; file versioning, sharing links to outsiders, in-browser editing; access for people outside the company.

## Definitions (defaults; see questions)

| Item | Rule |
|---|---|
| Register addresses | `register.client.email` and active `register.client_contact.email`, lowercased, via a `ClientAddressBook` port (register's public API, wired in composition) |
| Domain match | A client's domains are the domains of its register addresses, minus public mail providers (a list in code that admins can extend: gmail.com, yahoo.com, outlook.com, hotmail.com, mail.ru, yandex.ru, yandex.com, icloud.com, inbox.ru, list.ru, bk.ru, rambler.ru, mail.md and similar). A thread with an outside participant on a client's domain but not an exact register address is linked as a **domain match**, shown with a "Domain match" badge and an "Add as Contact" action; exact matches have no badge |
| Outside participant | An address whose domain is not in `MAIL_COMPANY_DOMAINS` (default `lift.md`) |
| Client link | A thread links to every client whose register address (exact) or client domain (domain match) is an outside participant; links are refreshed when register addresses change |
| Visibility | Personal mailbox: to its owner only, nobody else, the Global Admin included (Max, answer 3). Shared mailbox: members only. On a client's page, a user sees the shared-inbox threads of inboxes they belong to and their own personal threads with that client. Private files are the owner's alone |
| Two-way state | Read, archive, labels and trash done in the platform are sent to Gmail by job `mail.modify` (outbox); changes made in Gmail arrive with the next sync. Last change wins |
| Backfill | 90 days back on connect |
| Attachments | Copied to storage at import for shared inboxes and client-linked threads (up to 25 MB per message). For other personal mail, "Open" or "Save to Files" fetches the attachment through a worker job (ready in seconds), so the bucket doesn't fill with every attachment of every mailbox. Executables blocked; download only after a clean scan |
| HTML | Sanitized on import; shown in a sandboxed `iframe` without scripts, forms or remote images (inline `cid:` images only) |
| Signature | Template with fields `{name}`, `{position}`, `{phone}`, `{email}` and company details; sanitized HTML; each user's signature is filled from it and can be edited by the Global Admin; the user picks it on or off per reply |
| Reply | Deterministic `Message-ID` (`<mail-out-{id}@lift.md>`); a retry searches the mailbox for it first, so a retried job sends once |
| Retention | Client-linked threads: 3 years after the last message (or as long as a linked work item). Other personal mail: as long as the mailbox is connected and the message is still in Gmail (trash or delete in Gmail removes it here at the next sync). Disconnected mailbox: unlinked threads deleted after 30 days. Backups catch up when they expire (about 4 weeks) |
| Files: private | Only the owner. Leaving the company: an admin with `files.manage` can move a deactivated user's private files to Shared (audited) |
| Files: shared | Any `files.shared.write` holder creates a folder and becomes its manager; the manager grants other users **read** or **write** (subfolders inherit unless changed). The Global Admin and other `files.manage` holders can change the rights of any folder. Every rights change is audited |
| Files: limits | 100 MB per file; delete goes to a bin for 30 days, then purged; no total quota (Railway bucket is pay per GB) |

## Data model

Schema `mail`:

| Table | Content |
|---|---|
| `mailbox` | kind (`personal`, `shared`), address (unique), owner user (personal), status (`connecting`, `active`, `paused`, `error`, `disconnected`), history cursor, last sync, error code, connected and disconnected at |
| `mailbox_secret` | refresh token sealed with SecretBox (context `mail:mailbox:{id}`, `CREDENTIALS_MASTER_KEY`), scopes |
| `oauth_code` | sealed code, mailbox, user, expiry (deleted once used) |
| `inbox_member` | shared mailbox, user |
| `signature_template` | one company template (HTML), updated by and at |
| `signature` | user, HTML, updated by and at |
| `public_domain` | domain (admin-extendable list of public mail providers) |
| `thread` | mailbox, Gmail thread id (unique per mailbox), subject, last message at; shared only: status (`open`, `assigned`, `done`), assignee, version |
| `thread_client` | thread, client (FK `register.client`), match (`exact`, `domain`) |
| `message` | thread, Gmail message id (unique per mailbox), RFC Message-ID, direction, sent at, snippet, text body and sanitized HTML (1 MB cap each), size, label ids, unread, in trash |
| `label` | mailbox, Gmail label id, name, type |
| `participant` | message, role, address (citext, indexed), name |
| `attachment` | message, Gmail attachment id, name, type, size, file (documents, null until fetched), state (`remote`, `stored`, `too_large`, `blocked`, `pending_scan`) |
| `thread_link` | thread, entity type (`idle_period`, `purchase_request`, `project_task`), entity id, by, at |
| `outgoing` | thread, mailbox, requested by, body, with signature, attachments (documents file ids), status, Gmail id, error code |

Schema `files`:

| Table | Content |
|---|---|
| `folder` | space (`private`, `shared`), owner user (private), created by, parent, name (unique among siblings), deleted at |
| `folder_access` | shared folder, user, level (`read`, `write`, `manage`); the creator gets `manage` |
| `entry` | folder, documents file id, name, type, size, source (`upload`, `mail_attachment` with the attachment id), created by and at, deleted at |

Guards: append-only message and participant rows (purge removes whole threads); `outgoing` status moves forward only; a private folder's entries can't move to another user's private folder; neither schema is granted to `lift_readonly`; no published view exposes mail or file content.

## Permissions

| Code | Allows | Roles (default) |
|---|---|---|
| `mail.connect` | connect and use one's own corporate mailbox in the platform | office roles (not technician, not installation) |
| `mail.client.read` | the Email card on client pages (only threads the viewer may already see) | office roles |
| `mail.inbox.read` | read shared inboxes one is a member of | office roles |
| `mail.inbox.work` | assign, close, link, create items, reply in those inboxes | office roles |
| `mail.inbox.manage` (sensitive) | connect shared mailboxes, members | admin |
| `mail.signature.manage` (sensitive) | the signature template and every user's signature | Global Admin (admin role) |
| `mail.erase` (sensitive) | erase stored correspondence with an address | admin |
| `files.private` | own private storage | all staff |
| `files.shared` | use Shared Files: create folders and work in folders one has rights to | office roles |
| `files.manage` (sensitive) | change any shared folder's rights, the bin, move a leaver's private files to Shared | admin |

Membership of a shared inbox and folder rights are data, not permissions. The Global Admin needs membership to read a shared inbox (and can add themself, audited), can change any folder's rights, and never sees another user's personal mailbox or private files.

## Ports, adapters, jobs, events

- **`MailboxGateway` port:** `authUrl`, `exchangeCode`, `profile`, `listHistory`, `getMessage` (metadata or raw), `getAttachment`, `listLabels`, `modify` (add and remove labels, which covers read, archive and trash), `findByMessageId`, `send`, `revoke`. Adapter `src/integrations/gmail` (plain `fetch`, Zod-parsed responses, 15 s timeout, backoff on 429 and 5xx); `FakeMailbox` for tests and the local demo (fixture `.eml` files).
- **OAuth without external calls in a request:** `/api/v1/mail/oauth/start` redirects with a sealed `state` (session and mailbox, 10 minutes), PKCE, `access_type=offline`, `prompt=consent`, `hd=lift.md`, `login_hint`. The callback only checks `state` and stores the sealed code; job `mail.connect` exchanges it, checks the Google address equals the mailbox's, stores the token and starts the backfill. The page polls the status.
- **Jobs:** `mail.connect`, `mail.sync` (every minute, one singleton per mailbox, bounded batch), `mail.modify` (outbox, debounced per thread), `mail.send` (outbox, 5 retries, Message-ID check), `mail.fetch-attachment`, `mail.revoke`, `mail.purge` (nightly 03:00 Chisinau), `mail.erase`, `files.purge-bin` (nightly).
- **Events:** `mail.thread.received.v1` (bell to members of a shared inbox), `mail.sync.failed` and `mail.send.failed` (bell to owner or to `mail.inbox.manage`).
- **Composition ports:** `ClientAddressBook` (register); `IdleReportCreator`, `PurchaseRequestCreator`, `ProjectTaskCreator` (servicing, procurement, projects; each runs under the acting user with its own permission check and audit row; the link is written in the same transaction); `FileSaver` (files, used by mail's "Save to Files": copies the stored attachment's object into a files entry, no second download).

## Routes and screens

- Menu (Overview section, which never folds; Max, answer 12): **Mail** (personal inbox plus the user's shared inboxes with unread counts), **My Files** and **Shared Files**. Administration: **Shared Inboxes** and **Email Signatures**.
- `/mail`, `/mail/threads/[id]`, `/mail/inboxes/[id]`; profile "Email" card (connect, status, pause, disconnect, own signature preview); `/admin/mail` (shared inboxes, members, public domains); `/admin/mail/signatures` (template and per-user signatures).
- Client page "Email" card (latest 10 threads, "All Emails").
- `/files/my` and `/files/shared` (breadcrumb, table of folders and files, upload by button or drop, bin; a Rights drawer on shared folders).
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
| 4 | Personal inbox `/mail` and thread page, `SafeHtmlFrame` with "Show Images"; `mail.modify` (read, archive, label, trash); client "Email" card with exact and domain matches; Add as Contact | Component and axe tests (light, dark, phone); another user and the Global Admin get 404 on someone's personal thread and never see it on a client page; domain matches carry the badge and public domains never match; Gmail gets the modify call (fake). **Demo checkpoint 1** |
| 5 | Shared inbox queue: assign, close, reopen, link, create idle report, purchase request, project task (also "Move to Task" from a personal thread); bell | e2e ro: new email → assign → Create Idle Report → links both ways; non-members 404 |
| 6 | Replies: compose with attachments (upload or Files), photos and links, `mail.send` with `MailComposer`, Message-ID check, status, failure bell; signature template and per-user signatures (`/admin/mail/signatures`) | A retried job sends once (fake); right thread headers; attachments arrive with the same sha256; 25 MB limit refused before queueing; signature HTML sanitized; only the owner replies from a personal mailbox; only `mail.signature.manage` edits others' signatures |
| 7 | `files` schema and module, `/files/my` and `/files/shared` with `FileBrowser`, folder rights (creator grants read or write, `files.manage` edits any), upload and download via `documents`, bin; "Save to Files" from mail (`mail.fetch-attachment` when needed) | e2e ro: save an attachment to My Files and to a Shared folder, download it; a user without rights gets 404 on a folder, read can't upload, write can; the Global Admin changes a folder's rights; private files invisible to others incl. Global Admin; 100 MB limit; scan state respected. **Demo checkpoint 2** |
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

- **Staff mail in the platform.** Personal inboxes and private files are owner-only even for the Global Admin, no published views, tested in integration tests.
- **`gmail.modify` can change mail.** No permanent delete exists in the scope; trash is recoverable in Gmail for 30 days; every platform action on a message is audited (ids only).
- **Malicious HTML or attachments.** Sanitize, sandboxed frame with CSP, no remote images, scan before download, executables blocked.
- **Token theft.** Sealed tokens, worker-only use, revoke on disconnect, Internal app.
- **Two-way conflicts.** Last change wins; sync re-reads Gmail's state each minute.
- **Duplicate reply.** Deterministic Message-ID plus search before resend.
- **Wrong client by domain.** Public providers never match; domain matches are badged and confirmed by "Add as Contact".
- **Bucket growth.** Lazy attachment fetch for personal mail; bin purge; sizes shown per folder.
- **Legal notice** (Law 195/2024) checked by the lawyer before real mailboxes connect.

## Proposed ADR-065

Email inbox and corporate files (M9): Gmail API with per-mailbox OAuth (Internal app, scope `gmail.modify`; no domain-wide delegation, no IMAP, no Pub/Sub); the worker polls `history.list` every 60 s and pushes read, archive, label and trash changes back; OAuth code exchange in a worker job; a personal mailbox is the employee's own corporate mailbox, visible to its owner only; clients matched by exact address or by domain (badged; public providers excluded); shared inboxes for members only; replies with attachments, photos, links and a per-user corporate signature (template and signatures editable by the Global Admin) through `messages.send` via the outbox with a deterministic Message-ID; sanitized HTML in a sandboxed frame; a new `files` module with private and shared storage on the existing `documents` bucket, per-folder read and write rights set by the folder's creator and editable by the Global Admin, where attachments can be saved; retention as defined in the plan; new dependencies `postal-mime` and `sanitize-html` (approved by Max), no Google SDK. Amends [ADR-061](../../docs/DECISIONS.md#adr-061) and settles the email part of OQ-20.

## Acceptance criteria (for ROADMAP M9)

- [ ] A staff user connects their own corporate Gmail and sees it Active within 1 minute; only the user's own address can be connected as personal; the refresh token is stored only sealed; disconnecting revokes it.
- [ ] A new email shows in the platform inbox within 2 minutes, and mark read, archive, label and trash done in the platform show in Gmail within 2 minutes (production check with the test mailbox, 10 emails each).
- [ ] A personal inbox and private files are invisible to every other user, the Global Admin included, also on client pages; a client page shows shared-inbox threads to members and exact and domain matches, domain matches badged and public domains never matched (integration tests).
- [ ] An email in a shared inbox becomes an idle report, a purchase request or a project task in one action, linked both ways (e2e `mail-inbox.spec.ts`); non-members get 404.
- [ ] A reply with an attachment, a photo, a link and the user's signature lands in the same Gmail thread and in Sent (production check); a retried send job sends once (integration test); the Global Admin can edit the template and any user's signature, others only see theirs.
- [ ] An attachment is saved to My Files or a Shared folder in one action and downloads with the same sha256; shared folder rights (read, write) set by the creator are enforced, and the Global Admin can change them (e2e `files.spec.ts`).
- [ ] No subject, body, address, file name or token in logs or audit rows; no external call inside a request; `lift_readonly` can't read `mail` or `files`.
- [ ] Purge, erase by address, bin purge and leaver hand-over work as defined (integration tests).
- [ ] The Google OAuth app is Internal (Max's sign-off), and the lawyer approved the notice before the first real mailbox connects.
- [ ] Standard gate green (lint, format, typecheck, i18n, sql:check, unit, component, integration, build, e2e, auth e2e; axe light, dark, phone; no open critical or high security finding).

## Max's answers (2026-12-13 13:05 Chisinau)

1. Shared addresses: real mailboxes.
2. Anyone can connect their own mailbox.
3. Nobody but the owner sees a personal mailbox.
4. 90 days of history: ok.
5. Retention: ok.
6. Replies can include attachments, photos and links, with a corporate signature template per user; the Global Admin can edit each user's template.
7. Moving an email to a task: yes, when the user wants.
8. Remote images: explained to Max; default kept (blocked until "Show Images" is pressed). Open until he answers.
9. Match clients by domain too, highlighted for the user.
10. A folder's creator assigns read and write rights to other users; the Global Admin can edit any folder's rights.
11. A leaver's files: an admin moves them to Shared.
12. My Files and Shared Files in the Overview menu too.
13. `postal-mime` and `sanitize-html`: approved.

Still open: which shared addresses exactly (default `office@` and `service@`), answer 8, and whether a task needs a project (default: Move to Task creates a project task with a project picked).

To verify during implementation: quota costs on the day; label sync details (system labels vs user labels); the scanner API from M5 phase 1; worker memory with 25 MB raw messages (stream to storage if needed); presigned download expiry on Railway buckets.
