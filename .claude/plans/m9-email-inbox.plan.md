# M9 · Email inbox (Gmail)

Status: **posted to Max 2026-12-13 for confirmation. Nothing gets built before he confirms.** Max decided on 2026-12-13 that the inbox, both personal and shared, through Google Workspace, is part of the **first production version** ("i want to add email inbox both private and shared with google workspace in our first production version"). So M9 is built alongside Phase 5 and is a go-live item. Phases 1 to 8 run on the fake mailbox; real mailboxes connect only on production (the Railway demo environment stays demo-only), after the Google setup and the lawyer's notice. Requested by Max 2026-12-13 ("can we integrate email inbox to our crm platform?" then "yes pls" to a plan).

- **Branch:** plan on `claude/project-thread-6jarz5`. The build gets its own branches off `main`.
- **Sources:** PRD milestone 8 open question "what should integrate email do (notifications, sending invoices, logging client correspondence)?"; [ADR-037](../../docs/DECISIONS.md#adr-037) OQ-20 (Gmail today); [ADR-061](../../docs/DECISIONS.md#adr-061) (M8 document email: outgoing only, "no mailbox reading"); [ADR-002](../../docs/DECISIONS.md#adr-002) (schema per module); ARCHITECTURE 3.5 to 3.7 (jobs, outbox, ports); SECURITY section 4 (sealed integration secrets); the Phase 5 plan `.claude/plans/p5-production.plan.md` (branch `claude/project-thread-uvyi2u`).
- **Gates:** [.claude/rules/quality-gates.md](../rules/quality-gates.md). ECC plugin 2.2.3 is active in this session (agents `planner`, `architect`, `tdd-guide`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`; skills `search-first`, `verification-loop`, `tdd-workflow`). Nothing this milestone needs is missing.

## What changes from M8

M8 decided "send only, never read mailboxes": replies to statements land in the company mailbox, not the platform. M9 reverses that on purpose, for three uses:

1. **Client timeline.** Emails to and from a client's addresses (client email and contact emails from the register) appear on that client's page.
2. **Shared inboxes.** A company address such as `office@lift.md` or `service@lift.md` becomes a queue in the platform. An email can be assigned and closed, and turned into an idle (stop) report, a purchase request or a project task, with a link both ways.
3. **Replies from the platform.** A reply goes out through Gmail from the mailbox the email arrived in, so it sits in that mailbox's Sent folder and in the same Gmail thread.

M8's outgoing document email stays as it is (SMTP through `notifications.deliver`; Phase 5 defaults to the Google Workspace SMTP relay). The proposed ADR-065 amends ADR-061's "no mailbox reading" and settles the email part of OQ-20.

## Search-first findings (2026-12-13)

| Question | Finding | Choice |
|---|---|---|
| Gmail API or IMAP | Google has turned off password ("less secure app") access to Workspace mail; IMAP needs OAuth, and the IMAP scope is `https://mail.google.com/` (full read, write and delete). The Gmail API has narrow scopes, history-based sync, thread ids and `messages.send` into the same thread. | **Gmail API.** IMAP is rejected: its only scope is full access, and it lacks Gmail thread ids. |
| Verification by Google | `gmail.readonly` is a restricted scope, and `gmail.send` is sensitive. Restricted-scope verification and the yearly security assessment are waived for "internal use only" apps: the OAuth consent screen's user type is **Internal**, and only accounts of the lift.md Workspace can sign in. | **Internal app in a Google Cloud project under the lift.md organization.** No verification, no assessment, no cost. |
| Per-user OAuth or domain-wide delegation | Domain-wide delegation lets one service-account key read *every* mailbox in the domain. Per-mailbox OAuth gives one refresh token per mailbox, which its owner can revoke. | **Per-mailbox OAuth.** Delegation is rejected: one leaked key would expose all company mail. |
| Push or polling | Push needs a Cloud Pub/Sub topic, `watch` renewed at least every 7 days, and still a `history.list` fallback, because Google says notifications can be delayed or dropped. Quota is 6,000 units per user per minute. `history.list` costs 2 units, `messages.get` 20 (60 for `raw`), `messages.send` 100. | **Poll `history.list` every 60 s from the worker.** For about 25 mailboxes that is about 50 units a minute when idle. No Pub/Sub, no inbound webhook, nothing provider-specific beyond Gmail itself. Push can come later if 60 s is too slow. |
| Google client library | `@googleapis/gmail` 22.2.0 plus `google-auth-library` 11.4.0 (Apache-2.0). The REST calls we need are about 8 endpoints plus the OAuth token endpoint. | **No Google SDK.** A small `fetch` adapter in `src/integrations/gmail` (like the e-Factura and bank adapters) with a fake for tests. |
| Parsing raw MIME | `postal-mime` 4.2.1 (MIT-0, 0 dependencies, from the Nodemailer author); `mailparser` 3.15.4 (MIT, 9 dependencies). | **`postal-mime`** (new dependency, needs approval). |
| Building replies | `nodemailer` is already a dependency; its `MailComposer` builds RFC 822 messages with `In-Reply-To` and `References`. | Reuse. No new dependency. |
| HTML sanitizing | `sanitize-html` 2.18.2 (MIT, 6 dependencies, server-side). DOMPurify needs `jsdom` on the server (we have jsdom only as a dev dependency, and it is heavy). | **`sanitize-html`** (new dependency, needs approval), plus display in a sandboxed `iframe` with a CSP that blocks scripts and remote images. |
| Malware scanning of attachments | M5 phase 1 (PR #54) adds malware scanning of uploads. | Reuse it if merged. Otherwise attachments are stored but marked "not scanned" and can't be downloaded until scanned. |
| Moldovan data protection | Law 195/2024 (GDPR-aligned) applies from 23 August 2026: purpose limitation, minimization, a known storage period, and informing the people concerned. | Import only what the purpose needs, set a retention period, add an erase-by-address tool, and have the lawyer check the staff and client notice. |

## Scope

In:
1. **Connect a mailbox.** "Connect Gmail" on the user's profile for a personal mailbox (opt-in, nobody is forced). Admin page "Shared Inboxes" to connect a company address by signing in as it once, plus its member list. Disconnect revokes the token at Google.
2. **Sync.** Worker job per mailbox every 60 s: `history.list` from the stored cursor. Message headers first, then the decision to import. Raw message, parse, sanitize, store. Attachments go to object storage. Backfill window on connect. Full resync when Google has expired the cursor.
3. **What is imported (privacy rule).** Shared mailbox: every message. Personal mailbox: only messages where at least one *outside* participant (From, To, Cc) matches a register client or contact address, and no participant is on the owner's private list. Internal-only mail (all addresses `@lift.md`) is never imported. Messages not imported leave nothing behind but the cursor.
4. **Client timeline.** An "Email" card on the client page with threads, newest first, and a thread view.
5. **Shared inbox queue.** `/mail/inboxes/[id]`: Open, Assigned and Done tabs, assignee, filters. Actions: Assign, Close, Reopen, Link to Client, Create Idle Report (servicing `recordIdlePeriod`, elevator picked from the client's), Create Purchase Request (procurement `createRequest`), Create Project Task (projects `createTask`, project picked).
6. **Replies.** A compose drawer on a thread (plain text, original quoted). Request → outbox → worker job `mail.send` → Gmail `messages.send` with the thread id, `In-Reply-To` and `References`. Shared mailbox: any member with `mail.inbox.work`. Personal mailbox: its owner only.
7. **Privacy controls.** The owner can mark a thread Private (only they see it). Per-user private address list. Admin "Erase Correspondence" by email address (data-subject request).
8. **Retention.** Nightly purge by the retention rule (see Definitions). Disconnecting a mailbox starts its grace period.

Out: Pub/Sub push; IMAP; non-Gmail providers; a full personal inbox in the platform (users keep Gmail for that); new outgoing emails that aren't replies; attachments in replies; writing back to Gmail (labels, read state; that needs `gmail.modify`); matching clients by domain; AI triage or summaries; calendar.

## Definitions (defaults; see questions)

| Item | Rule |
|---|---|
| Register addresses | `register.client.email` and every active `register.client_contact.email`, lowercased. Read through a `ClientAddressBook` port (register's public API, wired in composition) |
| Outside participant | An address whose domain is not one of the company's domains (`MAIL_COMPANY_DOMAINS`, default `lift.md`) |
| Personal import rule | At least one outside participant is a register address, and no participant is on the owner's private list. Decided from message headers alone, before the body is fetched |
| Thread | Gmail thread id within one mailbox. A thread links to every client whose address appears in it |
| Visibility | Shared mailbox thread: members of that inbox with `mail.inbox.read`. Personal mailbox thread: the owner, plus `mail.client.read` holders on the linked client's page, unless marked Private. A Private thread is the owner's alone, including from the Global Admin |
| Backfill | 90 days back when a mailbox is connected |
| Retention | Kept until 3 years after the thread's last message, then deleted. Threads linked to an idle report, purchase request or task follow that record. Disconnected personal mailbox: its unlinked threads are deleted 30 days after disconnecting. Deletion reaches backups when they expire (Phase 5: about 4 weeks of point-in-time recovery plus nightly dumps) |
| Attachments | Stored up to 25 MB per message. Larger ones are listed as "in Gmail only". Executables are blocked. Download only after a clean scan |
| HTML | Sanitized on import. Shown in a sandboxed `iframe` (no scripts, no forms, no remote images; inline `cid:` images only) |
| Reply | Plain text, from the mailbox the thread belongs to. Deterministic `Message-ID` (`<mail-out-{id}@lift.md>`). A retry first searches the mailbox for that id, so a retried job sends once |

## Data model (schema `mail`, migrations take the next free numbers)

| Table | Content |
|---|---|
| `mailbox` | kind (`personal`, `shared`), address (unique), owner user (personal only), status (`connecting`, `active`, `paused`, `error`, `disconnected`), Gmail history cursor, last sync, error code, connected by and at, disconnected at |
| `mailbox_secret` | refresh token sealed with `platform/crypto` SecretBox (context `mail:mailbox:{id}`, `CREDENTIALS_MASTER_KEY`), scopes, rotated at. `lift_app` only; never in a published view |
| `inbox_member` | shared mailbox, user |
| `private_address` | user, address (personal exclusion list) |
| `thread` | mailbox, Gmail thread id (unique per mailbox), subject, last message at, private flag, and for shared inboxes status (`open`, `assigned`, `done`), assignee and version |
| `thread_client` | thread, client (FK to `register.client`) |
| `message` | thread, Gmail message id (unique per mailbox), RFC Message-ID, direction (`in`, `out`), sent at, snippet, text body, sanitized HTML (each capped at 1 MB), size |
| `participant` | message, role (`from`, `to`, `cc`), address (citext, indexed), display name |
| `attachment` | message, file (documents), name, type, size, state (`stored`, `too_large`, `blocked`, `pending_scan`) |
| `thread_link` | thread, entity type (`idle_period`, `purchase_request`, `project_task`), entity id, created by and at |
| `outgoing` | thread, mailbox, requested by, body, status (`queued`, `sent`, `failed`), Gmail message id, error code |

Triggers: messages and participants are append-only (purge deletes whole threads); `outgoing` status only moves forward; `mailbox_secret` has no `SELECT` for `lift_readonly`. The `mail` schema is not granted to `lift_readonly` at all, and no `v_public_*` view exposes mail content (reporting may later get counts only).

## Permissions

| Code | Allows | Roles (default) |
|---|---|---|
| `mail.connect` | connect, pause and disconnect one's own Gmail; reply from it; private list | office roles (not technician, not installation) |
| `mail.client.read` (sensitive) | the Email card on client pages (non-private threads of personal mailboxes plus threads of shared inboxes one is a member of) | accounting, servicing, sales, admin, management |
| `mail.inbox.read` | read the shared inboxes one is a member of | office roles |
| `mail.inbox.work` | assign, close, link, create items, reply from a shared inbox one is a member of | office roles |
| `mail.inbox.manage` (sensitive) | connect and disconnect shared mailboxes, members | admin |
| `mail.erase` (sensitive) | erase all stored correspondence with an address | admin |

Membership is data, not a permission: a shared inbox is visible only to its members, even to permission holders. The Global Admin has every code from code (ADR-045), but still needs membership for shared inboxes and never sees Private threads.

## Ports, adapters, jobs, events

- **`MailboxGateway` port** (`mail/ports.ts`): `authUrl`, `exchangeCode`, `refresh`, `profile`, `listHistory`, `getHeaders`, `getRaw`, `getAttachment`, `findByMessageId`, `send`, `revoke`. Adapter `src/integrations/gmail` (plain `fetch`, typed Zod parsing of every response, a 15 s timeout, retry with backoff on 429 and 5xx). `FakeMailbox` for tests and local demo (fixture `.eml` files).
- **OAuth without external calls in the request.** `GET /api/v1/mail/oauth/start?mailbox=` redirects to Google with `state` (sealed, bound to the session and the mailbox, 10 minutes), PKCE, `access_type=offline`, `prompt=consent`, `hd=lift.md` and `login_hint`. The callback only checks `state`, seals the code into a `mail.oauth_code` row and emits `mail.oauth_code_received.v1`. Job `mail.connect` exchanges it, checks that the Google account's address equals the mailbox's (a personal mailbox must be the user's own login email), stores the sealed refresh token and starts the backfill. The page polls the mailbox status.
- **Scopes:** `openid`, `email`, `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/gmail.send`. Not `gmail.modify`, not `https://mail.google.com/`.
- **Jobs:** `mail.connect`; `mail.sync` (pg-boss schedule every minute, one singleton per mailbox, bounded batch per run); `mail.send` (from outbox event `mail.reply_requested.v1`, 5 retries, at-least-once with the Message-ID check); `mail.revoke`; `mail.purge` (nightly 03:00 Chisinau); `mail.erase`.
- **Events:** `mail.thread.received.v1` (shared inbox: a bell to members of that inbox); `mail.sync.failed` and `mail.send.failed` (bell to the mailbox owner, or to `mail.inbox.manage` holders for shared mailboxes).
- **Composition ports to other modules:** `ClientAddressBook` (register: addresses → clients, a client's addresses); `IdleReportCreator` (servicing `recordIdlePeriod`), `PurchaseRequestCreator` (procurement `createRequest`), `ProjectTaskCreator` (projects `createTask`). Each runs under the acting user, with that module's own permission check and audit row. The link is written in the same transaction through `mail.linkThread`.

## Routes and screens

- Profile, "Email" card: Connect Gmail, status, last sync, Pause, Disconnect, private addresses.
- `/admin/mail` ("Shared Inboxes", Administration section): list, Connect Shared Inbox, members, status, Disconnect, Erase Correspondence.
- `/mail` (Servicing section, "Inboxes"): the user's shared inboxes with open counts. `/mail/inboxes/[id]`: the queue. `/mail/threads/[id]`: the thread with messages, attachments, links, actions and Reply.
- Client page: an "Email" card (latest 10 threads, "All Emails" link with filters).
- `GET /api/v1/mail/oauth/start`, `GET /api/v1/mail/oauth/callback`, `GET /api/v1/mail/attachments/[id]` (permission and scan checked, `Content-Disposition: attachment`).
- All strings ro, ru and en. Loading, empty, error and disabled states on each screen. Components from `@/ui` (DataTable, Drawer, Tabs, Badge); a new `SafeHtmlFrame` component goes into `/ui-preview` and UI-COMPONENTS.md.

## Google setup (Max, as Workspace super admin; about 20 minutes, free)

1. Google Cloud console, signed in as a lift.md admin: create project `lift-md-platform` under the lift.md organization.
2. Enable the Gmail API.
3. OAuth consent screen: user type **Internal**, app name "lift.md platform", support email, the four scopes above.
4. Credentials: OAuth client, type "Web application", redirect URIs `{APP_URL}/api/v1/mail/oauth/callback` for production and staging, plus `http://localhost:3000/...` for local.
5. Put the client id and secret into Railway production as `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` (never in chat or Git).
6. Admin console → Security → API controls: if third-party app access is restricted, mark the app as **Trusted**.
7. Create a test mailbox (for example `platform-test@lift.md`) for the staging check, or name an existing one.

## Phases

| # | What | Exit check |
|---|---|---|
| 1 | ADR-065; migration `mail` schema and grants; permissions in the catalogue (catalogue sync adds them to built-in roles once, ADR-045); `MailboxGateway`, `FakeMailbox`, Gmail adapter with recorded-response tests; `ClientAddressBook` in register | Database review; adapter parses recorded fixtures and refuses malformed ones; `lift_readonly` has no access to `mail` (test) |
| 2 | Connect and disconnect: OAuth start and callback, `mail.connect`, sealed tokens, `mail.revoke`, profile card, `/admin/mail` with members | Security review (state, PKCE, address check, no token in logs, callback makes no outbound call: test asserts no `fetch`); e2e on the fake: connect → active → disconnect |
| 3 | Pure `mail/engine` (participant matching, import decision, thread-client links, retention dates); `mail.sync` with backfill, cursor-expiry resync, parse with `postal-mime`, sanitize with `sanitize-html`, attachments to storage with scan state | Golden `.eml` fixtures (RO/RU encodings, inline images, forwarded mail, HTML-only mail, 30 MB attachment); property test: a personal mailbox never stores an unmatched or internal-only message; re-running a sync stores nothing twice |
| 4 | Client Email card, thread page, `SafeHtmlFrame`, Private toggle, private addresses | Component and axe tests (light, dark, phone); a Private thread is invisible to another user and to a Global Admin (integration test); XSS fixtures (script, `onerror`, `javascript:` links, CSS `url()`) render inert. **Demo checkpoint 1** (fake data) |
| 5 | Shared inbox queue: assign, close, reopen, link to client, create idle report, purchase request and project task with links; bell on new thread | e2e ro: new email in the fake inbox → assign → Create Idle Report → the report shows the email link and the thread shows the report; non-members get 404 |
| 6 | Replies: compose drawer, `mail.reply_requested.v1`, `mail.send` with `MailComposer`, Message-ID check on retry, outgoing status, failure bell | A retried job sends once (fake); the reply carries the right thread id and headers; a non-owner can't reply from a personal mailbox; audit row has ids only |
| 7 | Retention and erase: `mail.purge`, disconnect grace, `mail.erase` by address; logger redaction (no subject, body, address or token in logs or audit rows) | Integration tests on purge dates and erase; redaction test over every mail job's log output |
| 8 | Demo seed (a `Demo:` shared inbox on the fake with 10 fixture threads linked to demo clients); docs; verification loop; ECC audit | Full gate green. **Demo checkpoint 2**. Then, at go-live on production (Phase 5) with Max's go-ahead: connect the test mailbox, run the staging checks below, then the real shared and personal mailboxes |

PRs: A = 1–2, B = 3–4, C = 5–6, D = 7–8. Test-first. Database review on 1, 3 and 7; security review on 2 to 7; TypeScript review on every PR.

## Go-live coordination with Phase 5

- Production on Railway (Amsterdam), origin from `APP_URL` (crm.lift.md by default, demo moves to staging.lift.md): the OAuth redirect URIs follow it.
- Outbound traffic open; no static IP needed for Google.
- Backups (about 4 weeks point-in-time plus nightly encrypted dumps to R2) hold mail too; retention deletes reach them when they expire. Railway encrypts all stored data at rest with AES-256 (volumes, backups, point-in-time archives, buckets, variables; ADR-064 on PR #57); the R2 copies are encrypted before upload.
- Platform notifications use the Workspace SMTP relay; replies use the Gmail API, so the two don't depend on each other.
- Go-live checklist items from M9: Google setup done, env vars set, lawyer's notice approved, test mailbox checks passed, then shared inboxes, then personal mailboxes by opt-in.

## Risks

- **Seeing colleagues' private mail.** Mitigated by the personal import rule decided on headers before the body is fetched, the Private flag, the private list, and no published views. Tested by a property test and by visibility tests including the Global Admin.
- **Malicious HTML or attachments.** Sanitize on import, sandboxed frame with CSP, remote images blocked (no tracking pixels), downloads only after a scan, executables blocked.
- **Token theft.** Refresh tokens sealed with AES-GCM, readable only by the worker path, revoked on disconnect; Internal app, so only lift.md accounts can consent; Google's own Workspace controls still apply.
- **Duplicate reply on retry.** Deterministic Message-ID plus a search before resending.
- **Gmail cursor expiry or a long outage.** Full resync of the backfill window, idempotent on Gmail message id.
- **Volume.** Estimate for about 20 users and 2 shared inboxes: 50,000 messages a year, about 1 GB of database and 10 to 30 GB of attachments a year. Sent to Phase 5 for sizing.
- **Legal notice.** Law 195/2024 needs staff and clients informed. The lawyer reviews a short notice before real mailboxes connect (a go-live item, not code).

## Proposed ADR-065

Email inbox (M9): read Gmail through the Gmail API with per-mailbox OAuth (Internal app, scopes `gmail.readonly` and `gmail.send`; no domain-wide delegation, no IMAP, no Pub/Sub); poll `history.list` every 60 s from the worker; OAuth code exchange in a worker job, so no external call happens inside a request; personal mailboxes import only messages with an outside participant whose address is in the register, decided from headers alone; shared inboxes import everything and are visible only to their members; Private threads are the owner's alone; replies go through `messages.send` via the outbox with a deterministic Message-ID; sanitized HTML in a sandboxed frame; retention of 3 years after the last message, linked threads follow their record, 30-day grace after disconnect; new dependencies `postal-mime` and `sanitize-html`, no Google SDK. Amends [ADR-061](../../docs/DECISIONS.md#adr-061) ("no mailbox reading") and settles the email part of OQ-20.

## Acceptance criteria (for ROADMAP M9)

- [ ] A staff user connects their own Gmail from the profile page and sees it Active within 1 minute. The refresh token is stored only sealed (a test reads the row and finds no token text). Disconnecting revokes it at Google (fake: `revoke` called; staging: the app is gone from the account's third-party access list).
- [ ] An email from a client contact appears on that client's page within 2 minutes of arriving in Gmail (staging check with the test mailbox, 10 emails, every one under 2 minutes).
- [ ] A personal mailbox stores no message without an outside participant from the register, and none that is internal-only (property test over at least 500 generated messages; fixture run of 50 `.eml` files).
- [ ] An email in a shared inbox becomes an idle report, a purchase request or a project task in one action, linked both ways (e2e `mail-inbox.spec.ts`).
- [ ] A reply sent from the platform lands in the same Gmail thread and in that mailbox's Sent folder (staging check). A retried send job sends once (integration test with the fake).
- [ ] Private threads and shared inboxes are invisible to non-owners and non-members, including the Global Admin; `lift_readonly` can't read the `mail` schema (integration tests).
- [ ] No subject, body, address or token appears in logs or audit rows (redaction test). No external call happens inside a request (callback test).
- [ ] Purge deletes threads past retention and the unlinked threads of a disconnected mailbox after 30 days. Erase by address removes every stored message with that address (integration tests).
- [ ] The Google OAuth app is Internal (Max's sign-off on the consent screen), and the lawyer has approved the staff and client notice before the first real mailbox connects.
- [ ] Standard gate: lint, format, typecheck, i18n, sql:check, unit, component, integration, build, e2e and auth e2e green; axe clean in light, dark and on a phone; no open critical or high security finding.

## Questions for Max (default in brackets)

1. **Shared addresses.** Which company addresses should become inboxes, and is each one a real mailbox (a Workspace user) or a Google Group? (`office@lift.md` and `service@lift.md`, both real mailboxes. A Google Group can't be read through the Gmail API. It would need a real mailbox as its member, and we'd connect that mailbox.)
2. **Personal mailboxes.** Who connects one? (Opt-in per person; nobody is forced.)
3. **Who reads client mail from personal mailboxes?** (Holders of `mail.client.read`: accounting, servicing, sales, admin, management. The owner can mark any thread Private.)
4. **What is imported from a personal mailbox?** (Only threads with a register client or contact address; nothing internal-only, nothing else.)
5. **History on connect.** (The last 90 days.)
6. **Retention.** (3 years after a thread's last message; threads linked to a work item follow it; a disconnected mailbox's unlinked threads go after 30 days. The lawyer may change this.)
7. **Replies.** (Plain text, no attachments, replies only; no new emails to arbitrary addresses in M9.)
8. **"Task" from an email.** Tasks live inside projects today. (Create Project Task with a project picked; for anything else, the inbox thread itself is the to-do, with assignee and Open/Done.)
9. **Remote images in emails.** (Blocked, so tracking pixels can't report that we opened the email.)
10. **Client matching by domain** (for example, anyone `@apc.md` counts as that client). (No, exact addresses only, because shared domains like gmail.com would mismatch.)
11. **New dependencies:** `postal-mime` (MIME parsing) and `sanitize-html` (HTML sanitizing). (Approve both. No Google SDK.)

To verify during implementation: Gmail quota costs on the day of the build; whether `history.list` with `historyTypes=messageAdded` alone is enough for sent replies; the scanner API from M5 phase 1; how Railway handles 25 MB raw-message memory in the worker (stream to storage if needed).
