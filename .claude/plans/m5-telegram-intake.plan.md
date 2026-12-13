# M5 · Telegram field reporting (bot, voice notes, review queue, ClamAV)

Status: **approved by Max on 2026-12-13 (11:57 Chisinau), being built.** Questions Max has not answered use their defaults. Max added two requirements with the approval (F12, F13 below). Max's eleven bot functions (2026-12-13) go beyond the roadmap and are all in scope. Already in place: Max's STT-only ElevenLabs key as `ELEVENLABS_API_KEY` on the Railway `worker`, and the bot token as `TELEGRAM_BOT_TOKEN` on Railway (2026-12-13). `ANTHROPIC_API_KEY` is not set yet. Max named the groups on 2026-12-13: one for the maintenance team and one for the installation team, served by **one bot**.

- **Branch:** `claude/m5-telegram` off `claude/project-thread-uvz78f`. PRs go to that branch, one every 1 to 3 phases.
- **Sources:**
  - [ROADMAP M5](../../docs/ROADMAP.md#m5-telegram-field-reporting): scope, deliverables and acceptance criteria (the contract).
  - ARCHITECTURE: 4.2 `telegram-intake` row, 3.5 jobs (`telegram.process-update`, `telegram.fetch-media`, `files.scan`, `stt.transcribe`), 3.7 ports (`TelegramGateway`, `Transcriber`, `FieldReportStructurer`, `MalwareScanner`), stack rows for grammY 1.48.0 and the local `telegram-bot-api`.
  - DATABASE: section 8 `telegram` outline, `source`/`source_ref` on servicing tables, `documents.file.scan_status`, notifications channel `telegram`.
  - SECURITY: section 5 (linking), file uploads row, LLM and STT, integration credentials.
  - ADR-015 (intake design), ADR-018 (QR, upload limits), ADR-022 and ADR-023 (direct uploads, ClamAV from M5 plus a rescan), ADR-053 (notifications), ADR-037 (OQ-10, OQ-26), OQ-15.

## ECC quality gates (mandatory, Max 2026-12-13)

**Before the build starts (gate S):**
- [ ] S1. Verify the ECC configuration and that every agent and skill this plan names exists and is active (`planner`, `architect`, `tdd-guide`/`tdd-workflow`, `code-reviewer`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`, `react-reviewer`, `search-first`, `verification-loop`); record the check in PROGRESS.
- [ ] S2. Review the approved PRD, ARCHITECTURE, DATABASE, SECURITY and this plan against each other (done for this draft: see "Docs and code that disagree").
- [ ] S3. `search-first` for every dependency and image before it is pinned (grammY, `clamav/clamav`, `tdlib/telegram-bot-api`, ElevenLabs and Anthropic APIs). Plan-first: this plan is approved by Max before code.
- [ ] S4. Measurable acceptance criteria: the ROADMAP M5 criteria plus F1 to F11, each mapped to a named test in "Verification per acceptance criterion".
- [ ] S5. The `architect` agent reviews ADR-063 (significant architecture change: new module, two new services, new port adapters) before phase 2.

**Per phase:** `tdd-workflow` (failing test first), implement on existing patterns, refactor, `code-reviewer` plus the reviewers named for the phase, security review where named, lint, types, i18n and tests green in GitHub Actions before merge.

**Before M5 is marked complete (gate C):**
- [ ] C1. ECC `verification-loop` run over the whole milestone: build, typecheck, lint, unit, integration and the relevant e2e (`tests/e2e/telegram.spec.ts`, review queue in ro and ru), all deterministic in GitHub Actions.
- [ ] C2. Final `code-reviewer` and `security-reviewer` pass over the M5 diff; no unresolved critical or high findings. Migrations 0056 to 0058 validated (up on a fresh database and on a copy of dev data). RBAC tested through the permission coverage test.
- [ ] C3. Coverage at least 80 % overall for the module and 90 % lines for `engine/`.
- [ ] C4. Architectural compliance check: module boundaries (only public `index.ts` imports), ports and adapters, no business logic in the webhook route or bot handlers.
- [ ] C5. Docs synced (list in "Docs that move with the code"), PROGRESS updated with results, decisions, unresolved issues and technical debt; ROADMAP criteria ticked only where proved.
- [ ] C6. ECC compliance audit of the M5 result (same format as the audit in PR #49), findings reported to Max.
- [ ] C7. M5 is not marked complete if any check above fails.

## Architect review amendments (gate S5, 2026-12-13; these win over the tables below)

1. Confirmation calls the target services with the shared transaction (precedent `sales/service/contracts.ts`), suggestion row locked, same deps as the actions (period lock, clock).
2. Servicing services gain validated `source`, `sourceRef`, `reportedBy`; audit `on_behalf_of` the technician.
3. Servicing emits its own procurement event via an `orderNow` option on `recordSparePart`; the M4 bridge must accept an unpriced `requested` part.
4. `identity.telegram_link` and `identity.telegram_link_code` become `telegram.user_link` and `telegram.link_code`; identity read only through public functions; a deactivated user is treated as unlinked.
5. `elevator_assignment` stays in servicing; register search takes `preferIds` (no `matchElevators({userId})`).
6. Scanning belongs to documents: jobs `documents.scan-file` and `documents.rescan` (not `files.*`), new files `not_scanned` when a scanner is configured, gate allows `clean` or legacy `skipped`, internal readers gated too, clamd limits at least 200 MB, limit answers not clean. `clamav/clamav` 1.5.5.
7. Bot API file sidecar: path allow-list, header token compared in constant time, volume, cleanup after fetch, private network only.
8. On-behalf actors carry the sender's permissions only; the reminder job reads idle periods through servicing's public queries.

## What earlier milestones give us (not rebuilt)

- **Kernel and worker:** `authorize`, `can`, `runAction`, problem+json, outbox `emit` with deterministic job ids, `processed_event`, actors on someone's behalf, the `webhook` rate-limit class, pg-boss crons.
- **Register:** `resolveQrToken`, the elevator search behind `searchRegister` (address, building, internal code), `listElevators`.
- **Servicing:** `recordIdlePeriod`, `endIdlePeriod`, `confirmIdlePeriod`, `rejectIdlePeriod`, `recordSparePart`, `addServiceLogEntry` (with files), `getOpenIdlePeriod`, `listOngoingIdlePeriods`, the review queues, and the spare-part to procurement event.
- **Projects and procurement:** `listMyTasks`, `attachProjectFiles`, `project_event`, `createRequest` (`manual | project_stage | spare_part`), `createRequestFromSparePart`, `servicing.link-procurement`.
- **Files:** upload purposes, `verifyUpload` (size, SHA-256, magic bytes), `scan_status` (`not_scanned | clean | infected | skipped`, today always `skipped`), `FileAccess`, `MediaGallery`.
- **Identity and notifications:** `identity.self.manage` (profile), user locale, `listStaff`, `listPermissionHolders`, `notifyUsers`, `notifyPermissionHolders`, the bell.

## Scope

**In scope (Max's functions numbered F1 to F11):**
- `telegram-intake` module and webhook. **F1:** one bot works in admin-approved groups and in private chat. Only linked users count; duplicate updates are ignored (`update_id` PK).
- **Group context:** each approved group gets a context on `/admin/telegram`: **Maintenance** (lifts: visits, stops, parts, servicing review queue) or **Installation** (projects and stages: progress media, material requests, projects review queue). The context decides what the bot asks and offers first; a message can still be moved to the other kind ("Not a lift" / "It's a lift"). Private chat has no fixed context: the sender's roles decide what is offered first.
- **F2 Which lift or project:** if a message, photo, video or voice note names no building, lift or equipment (or project), the bot asks. In a group it replies to the message and mentions the sender; in private chat it asks directly.
- **F3 Picker:** the 3 to 5 closest register matches as inline buttons (address, building, lift code), plus "Other" (type again or search) and "Not a lift (project or general)", which then offers the sender's active projects and stages. In the Installation group the active projects and stages come first.
- **F4 Other ways to name a lift:** the QR sticker link, or the lift code.
- **F5 Bursts:** a media group, or a burst from the same sender within 2 minutes, inherits the target chosen for its first item.
- **F6 Quick action buttons:** Visit done, Lift stopped, Back in service, Need part (Installation group: Stage progress, Need materials). Each asks only for what is missing.
- **F7 Replies to the sender:** "Saved to Str. X 12, lift B: stopped since 10:30", or "rejected by the office" with the reason.
- **F8 Reminders:** a confirmed stop with no "back in service" after a day prompts the assigned or last-reporting technician.
- **F9 `/mylifts` and `/mytasks`:** each person sees only what is assigned to them.
- **F10 Language:** replies in Romanian or Russian. Order: user locale, else Telegram `language_code`, else the detected transcript language, else Romanian.
- **Voice and structuring:** voice transcription (ElevenLabs Scribe). Claude structures text and transcripts into suggestions (idle period start or end, part request, visit, media).
- **F11 Office review:** every suggestion goes through the review queue and changes nothing until a person confirms it. A confirmed part request creates a procurement request. Confirmed media lands in the elevator or project history with `source = 'telegram'`.
- **Large files and scanning:** videos over 20 MB come through the local Bot API server. ClamAV scans every file before it can be downloaded, and a job rescans existing files once.
- **F12 Telegram Users page** (Max, 2026-12-13): a CRM page listing every approved (linked) Telegram user, split into Maintenance and Installation teams, with name, role, Telegram name, linked date, last message, groups seen in, and unlink for admins. Team = the user's role (servicing and technician roles: Maintenance; installation and projects roles: Installation; a user can be in both). Menu: Administration > Telegram Users, next to Telegram Groups.
- **F13 Two review sections** (Max, 2026-12-13): instead of one intake queue, **Maintenance Queries** (menu section Servicing; suggestions on lifts) and **Installation Queries** (menu section Projects; suggestions on projects and stages). Same component and services, filtered by kind, each with its own permission check and counter badge.
- **Also:** linking on the profile page; the STT bake-off report (OQ-15); `telegram-bot-api` and `clamav` services in Compose and on Railway.

**Out of scope:** anything applied without a human click; Telegram as a general notification channel for other modules; edits of already reviewed messages (edits are ignored); group management by the bot; decoding QR codes from photos (question 7); live location; email notices for intake; real staff voice data before question 2 is answered; a second bot (one bot serves both groups).

## Docs and code that disagree (fixed in the phase named)

1. **Technician assignments (3):** OQ-26 (ADR-037) says lists show only assigned elevators, but no assignment data exists. New `servicing.elevator_assignment`, managed by the Head of Servicing, drives `/mylifts`, the picker ranking and reminders. Question 5.
2. **Source columns (8):** `spare_part_charge` has no `source`/`source_ref`, `service_log_entry` has no `source_ref`, and projects have no source on files. All three are added in `0057`.
3. **Who applies a confirmation (8):** ARCHITECTURE says servicing, projects and procurement consume `telegram.suggestion.confirmed.v1`. Instead, `confirmSuggestion` calls their public services in one transaction with the reviewer's own permissions (atomic, no stale reply). The event only drives the bot reply, so the "Consumes" cells change.
4. **Part requests (8):** the M4 bridge sends only approved (priced) parts. A confirmed Telegram part on a lift records a `requested` spare part (`source telegram`) and, with "Order through procurement" on, emits the existing `servicing.spare_part.procurement_requested.v1` at once; billing approval with a price stays separate. On a project, the confirmation calls `createRequest` with origin `project_stage`, so procurement gets no new origin type.
5. **Linking (3):** SECURITY 5 covers only "the field group". Private chats and two groups are added. A user can unlink themselves on the profile page, and an admin can unlink anyone. Unlinked senders' media is never downloaded (data minimization).
6. **Keys (2):** SECURITY says the ElevenLabs and Anthropic keys live in `platform.integration_credential`. Max set environment variables, so M5 reads env through `platform/env.ts` (`ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`). Moving them to the sealed table is a Phase 5 item.
7. **Notifications channel (2):** `notifications.delivery` channel `telegram` stays unused. Bot texts are conversation state owned by `telegram.outbound`, sent by one job with deterministic ids.
8. **Job names (6):** `stt.transcribe` and `llm.structure` become `telegram.transcribe` and `telegram.structure` (queues are owned per module).
9. **Local Bot API files (5):** with `--local` the server returns a disk path and serves no files over HTTP, and Railway services cannot share a volume. Our `docker/telegram-bot-api` image (built from `tdlib/telegram-bot-api` at a pinned commit; there is no official image) adds a read-only file endpoint on the private network that requires the bot token, as the cloud file URL does.

## Dependencies

- **`grammy` 1.48.0** (MIT): already chosen in ARCHITECTURE. TypeScript-first, maintained, handles webhook update types and the API base URL switch for the local server. Used only in `src/integrations/telegram`. No grammY plugins.
- **ElevenLabs and Anthropic: no package.** Each adapter makes one HTTPS call with Node `fetch` and `FormData` (Scribe `speech-to-text`; Anthropic Messages with a JSON schema for the output, validated again with Zod). Retries come from pg-boss, timeouts from `AbortSignal.timeout`. The official SDKs would add a dependency tree for two endpoints.
- **ClamAV: no package.** Our own clamd `INSTREAM` client (about 80 lines over `node:net`). The npm options wrap the CLI or are thinly maintained; the protocol is tiny and easy to test with a fake socket.
- **Images:** `clamav/clamav` (pinned 1.4 tag with digest; freshclam inside) and the self-built `telegram-bot-api`. Versions checked with `search-first` at build time and pinned.

## Data model (migrations `0056_telegram_core`, `0057_m5_links_sources_assignments`, `0058_notifications_m5_templates`; renumbered if another PR takes a number first)

| Table | Key columns | Guards |
|---|---|---|
| `telegram.chat` | tg_chat_id unique, kind `private \| group \| supergroup`, title, status `pending \| approved \| blocked`, context `maintenance \| installation` (groups only), decided_by/at | messages stored only for `approved` groups and private chats of linked users; an approved group must have a context |
| `telegram.inbound_update` | update_id bigint PK, payload jsonb, received_at, processed_at, error | `ON CONFLICT DO NOTHING`; payload cleared after 30 days |
| `telegram.message` | chat_id, tg_message_id (unique per chat), tg_user_id, user_id, media_group_id, kind `text \| photo \| video \| voice \| document`, text ≤ 4096, sent_at, target_kind `elevator \| project_stage \| none`, elevator_id, project_id, stage, target_via `named \| picked \| qr \| code \| burst \| reviewer`, burst_root_id, status `awaiting_target \| ready \| unlinked \| ignored` | target set once by the sender; only the reviewer changes it later (`reassignMessage`, audited) |
| `telegram.media` | message_id, tg_file_id, tg_file_unique_id UNIQUE, kind, size, file_id → documents.file, status `pending \| stored \| too_large \| infected \| failed` | one file per Telegram file |
| `telegram.transcript` | message_id PK, provider, model, language, text, confidence | never logged |
| `telegram.suggestion` | message_ids uuid[], kind `idle_start \| idle_end \| part \| visit \| media`, origin `structurer \| button`, elevator_id or project_id plus stage, proposal jsonb (Zod per kind), status `pending \| confirmed \| rejected \| superseded`, decided_by/at, reject_reason, applied_ref, version | decided once; `stale_suggestion` on version mismatch |
| `telegram.conversation` | (chat_id, tg_user_id) PK, step, data jsonb, expires_at | one open question per sender per chat, expires after 2 hours |
| `telegram.outbound` | id (deterministic from cause), chat_id, reply_to, template, data, tg_message_id, sent_at, attempts | a resend is a no-op |
| `telegram.reminder` | idle_period_id, day; PK both | one reminder per stop per day |
| `identity.telegram_link` (0057) | user_id PK, telegram_user_id UNIQUE, linked_at, unlinked_at | one Telegram account per user |
| `identity.telegram_link_code` (0057) | code_hash, user_id, expires_at (10 min), used_at | single use |
| `servicing.elevator_assignment` (0057) | elevator_id, user_id, assigned_by, valid during (daterange) | no overlap per pair (exclusion) |

`0057` also adds `source`/`source_ref` to `servicing.spare_part_charge`, `source_ref` to `servicing.service_log_entry`, `source` to `projects.project_file`, and extends `upload_purpose` with `telegram.media`. Cross-schema FKs are hand-written SQL. `0058` extends `notification_template_ck` (`telegram.suggestion.pending`, `telegram.chat.pending`, `files.infected`).

## Permissions

| Code | Allows | Default roles |
|---|---|---|
| `telegram.review.maintenance` | Maintenance Queries: confirm, reject, reassign lift suggestions; applying also needs the target right (`servicing.idle.confirm`, `servicing.parts.approve`, `servicing.log.write`) | servicing, management, admin |
| `telegram.review.installation` | Installation Queries: the same for project suggestions; applying also needs `projects.task.work` or `procurement.request.create` | projects, installation, management, admin |
| `telegram.users.read` | Telegram Users page | servicing, projects, management, admin |
| `telegram.chats.manage` | approve or block chats, set a group's context, unlink any user (Telegram Groups and Telegram Users pages) | admin |
| `servicing.assignment.write` | assign technicians to elevators | servicing, admin |
| `identity.self.manage` (exists) | link or unlink my own Telegram | all |

Bot users act as themselves. Creating a suggestion needs `servicing.log.write` (lifts) or `projects.task.work` (projects). `/mylifts` needs `servicing.read`; `/mytasks` uses `listMyTasks`. The worker actor `worker:telegram` holds `register.read` and `servicing.read` for matching and runs everything else on the sender's behalf.

## Jobs and events

| Job | Trigger | Does |
|---|---|---|
| `telegram.process-update` | `telegram.update.received.v1` (webhook inbox) | serialized per chat (advisory lock): chat check and context, link check, commands, callbacks, conversation step, target resolution, burst inheritance; button suggestions; queues fetch and replies |
| `telegram.fetch-media` | message with media, linked sender | `getFile`, streams to storage (cloud ≤ 20 MB, local ≤ 200 MB), then `verifyUpload`; concurrency 2 |
| `files.scan` | `documents.file.verified.v1` | clamd INSTREAM from storage; `clean` or `infected` (bytes deleted, audit, bell `files.infected` to admins); clamd down = retry, file stays undownloadable |
| `files.rescan` | admin "Rescan files" or first M5 deploy | every `skipped` file in batches of 50, resumable |
| `telegram.transcribe` | voice file `clean` | `Transcriber`; `telegram.transcript.ready.v1`; concurrency 2 |
| `telegram.structure` | text message ready, or transcript ready | `FieldReportStructurer` with text plus candidate labels only; Zod; suggestions `pending` |
| `telegram.notify-reviewers` | `telegram.suggestion.created.v1` | bell to `telegram.review.maintenance` holders for lifts, or to the project manager and `telegram.review.installation` holders for projects |
| `telegram.reply` | `telegram.suggestion.created.v1`, `telegram.suggestion.decided.v1` | writes `outbound` rows: "sent for review", "saved to …", "rejected: …" |
| `telegram.send` | `outbound` row | gateway `sendMessage`, honours 429 `retry_after` |
| `telegram.idle-reminder` | cron `0 9 * * *` Europe/Chisinau | confirmed open stops older than 24 h: ask the assigned or last reporter with a "Back in service" button; at most 3 reminders |

Emitted: `telegram.update.received.v1`, `telegram.transcript.ready.v1`, `telegram.suggestion.created.v1`, `telegram.suggestion.decided.v1`, `documents.file.scanned.v1`.

## Phases

Each phase is test-first, ends green on lint, types, i18n and its tests in GitHub Actions, audits every mutation in the same transaction and extends the permission coverage test. Reviewers: database on 2, 3 and 8; security on 1, 2, 3, 5, 6 and 8; TypeScript/React on every phase.

| # | Phase | Tests/gates | Notes |
|---|---|---|---|
| 0 | **Gate S.** ECC check, `search-first` pins, `architect` review of ADR-063. | S1 to S5 ticked in PROGRESS | No code. |
| 1 | **ClamAV.** `MalwareScanner` port, `integrations/clamav` INSTREAM client, fake; `files.scan`, `files.rescan`; downloads need `clean` (`skipped` allowed until the rescan finishes, then refused); `clamav` in `docker/compose.yml` and on Railway (private, port 3310). | EICAR refused end to end on real clamd in CI; fake socket: chunking, size cap, timeout, `FOUND`; rescan resumable and idempotent | Mergeable alone. **Criterion 5 (scanning).** |
| 2 | **Foundation.** `0056`, module skeleton, permissions, ports and fakes, env schema; webhook `POST /api/telegram/webhook` (secret-token header compared in constant time, 1 MB cap, Zod, inbox insert plus outbox in one transaction, always 200); `/admin/telegram` (approve or block chats, set Maintenance or Installation). | same `update_id` twice gives one row and one job; bad secret 401; unapproved group stores only the chat as `pending` (bell to admins); blocked chat drops all; approval without a context refused | **Criterion 1 (part).** |
| 3 | **Linking, Telegram Users and assignments.** `0057`; profile "Link Telegram" (code, deep link, unlink); `/start <code>`; `/admin/telegram/users` (F12, teams, admin unlink); `elevator_assignment` service plus a section on the elevator page and a bulk assign. | expired, used or foreign codes refused; one account per user; unlink immediate; unlinked sender gets `unlinked`, no media fetch, at most one "link your account" hint a day | **Criterion 1.** |
| 4 | **Target resolution.** Pure `engine/target.ts`: QR link (`/e/{token}` to `resolveQrToken`), lift code, burst inheritance, named address. New register `matchElevators(ctx, {q, userId, limit 5})` with assigned lifts first. Ask dialog with mention in groups, directly in private chat; buttons, "Other", "Not a lift" with active projects and stages; group context sets the first offer. Locale choice. | property: a burst never inherits across senders or chats; revoked sticker answers "sticker replaced"; callbacks from another user refused; expired conversation asks again; Installation group offers projects first; ro and ru texts | F1 to F5, F10. |
| 5 | **Media.** `telegram.fetch-media`; `telegram-bot-api` image with the file endpoint in Compose and on Railway (`TELEGRAM_API_ID`/`HASH`, question 4); switch `TELEGRAM_API_BASE` from cloud to local (`logOut` from cloud first). | 25 MB video through the local server in an integration test; over the cap gives a polite refusal; duplicate `file_unique_id` stored once | **Demo checkpoint 1. Criterion 5.** |
| 6 | **Voice and structuring.** ElevenLabs Scribe adapter (fetch, language auto, RO/RU), Claude adapter (fetch, `ANTHROPIC_MODEL` default `claude-sonnet-5-5`, JSON-schema output plus Zod, no tools), prompt with candidate labels only (no client names, IDNO, IBAN or contacts); rule-based stub until the key exists. | adapters against recorded HTTP fixtures; malformed LLM output gives no suggestion and a "please review" item; prompt-injection fixtures produce only suggestions; transcript language feeds the reply locale | **Criterion 2 (suggestions).** |
| 7 | **Quick actions and commands.** Buttons Visit done, Lift stopped (reason, "since" time, default now), Back in service (time), Need part (name, quantity, unit); Installation: Stage progress, Need materials; `/mylifts`, `/mytasks`, `/help`; commands registered with `setMyCommands` in ro and ru. | each action asks only for missing fields; `/mylifts` only own assignments; `/mytasks` equals `listMyTasks`; group commands answered by reply | F6, F9. |
| 8 | **Maintenance Queries and Installation Queries, apply.** `/servicing/queries` and `/projects/queries` (one shared review component; message, transcript, player, clean media only; edit fields and target; confirm or reject with reason); `confirmSuggestion` calls `recordIdlePeriod` plus `confirmIdlePeriod`, `endIdlePeriod`, `recordSparePart` plus the procurement event, `addServiceLogEntry` with files, or `attachProjectFiles`/`createRequest`; replies via `telegram.reply`. | nothing changes before confirm; overlap refused with the reason shown; confirm twice gives one record; reviewer lacking the target right refused; history shows `source = telegram`; confirmed part gives one purchase request | **Criteria 2, 3, 4.** F7, F11. |
| 9 | **Reminders and bake-off.** `telegram.idle-reminder`; `scripts/stt-bakeoff.ts` (Scribe against Whisper where available; WER against typed references; audio outside Git); report in `.claude/prds/research/stt-bakeoff.md`. | reminder once a day, stops after "Back in service" or 3 sends; bake-off script on fixtures | F8. Bake-off waits for question 1. |
| 10 | **Demo data and hardening.** `scripts/seed/demo-telegram.ts` (two approved demo groups, one per context, linked demo users, assignments, 6 suggestions in every state); 90 % lines for `engine/`; reviews; docs; PROGRESS; ROADMAP. | CI green; seed idempotent; crm.lift.md with demo data only | **Demo checkpoint 2.** |
| 11 | **Gate C.** `verification-loop`, final code and security review, architecture check, ECC compliance audit, PROGRESS with open issues and tech debt. | C1 to C7 ticked | M5 complete only if all pass. |

**PRs:** A = 1; B = 2 and 3; C = 4 and 5; D = 6 and 7; E = 8 to 10; F = 11 (audit and status docs).

## Demo checkpoints

1. **After phase 5:** Max adds the bot to a test group, approves it as Maintenance on `/admin/telegram`, links his account from the profile, and sends three photos and a 40 MB video with no text. The bot replies with a mention and five lift buttons; he picks one and the burst follows. A sticker link in private chat is recognised. The files show as scanned. The same in a test Installation group offers projects first.
2. **After phase 10:** a Russian voice note says "the lift at Str. X 12 has been stopped since 10:30 and needs a contactor". It shows up as two suggestions; the Head of Servicing confirms both. The bot answers "Saved to Str. X 12, lift B: stopped since 10:30", procurement sees the request, and the elevator history shows `telegram`. A rejected visit shows its reason in the chat, and the next day's reminder offers "Back in service".

The real work groups are approved only after question 2 is answered; until then the demo uses test groups.

## Docs that move with the code

- **0:** PROGRESS (gate S).
- **1:** SECURITY file uploads, ADR-023 note, DEPLOYMENT (clamav service, env), ARCHITECTURE 3.7.
- **2:** DATABASE telegram (section 8 outline replaced), API webhook, SECURITY permissions, ARCHITECTURE 4.2 and 3.5, ADR-063.
- **3:** SECURITY 5, DATABASE identity and servicing, FRONTEND routes.
- **4 and 7:** UI-COMPONENTS (none new expected), FRONTEND i18n (`telegram` namespace).
- **5:** DEPLOYMENT (telegram-bot-api, Railway), LOCAL-DEMO.
- **6:** SECURITY LLM and STT row.
- **8:** DATABASE servicing and projects sources, ARCHITECTURE events.
- **9 and 10:** TESTING, PROGRESS, ROADMAP, DECISIONS (OQ-15 result).
- **11:** PROGRESS (gate C, open issues, tech debt), audit report.

## Verification per acceptance criterion

| ROADMAP M5 criterion | Proved by |
|---|---|
| Group messages only from allow-listed chats and linked users; duplicates ignored | phase 2 webhook and inbox integration; phase 3 link tests; e2e admin approves a chat |
| Voice transcribed; suggestions (idle, part, visit) confirmed or rejected by a human; nothing automatic | phase 6 adapters and structurer; phase 8 "no change before confirm" across every kind; e2e review queue in ro and ru |
| Confirmed part request creates a procurement request | phase 8 integration (lift and project paths, one request per confirm) |
| Confirmed media in elevator or project history with `source = telegram` | phase 8 integration; e2e elevator page and project history |
| Videos over 20 MB via local Bot API; every file scanned before download | phase 5 container test; phase 1 EICAR and download gate; rescan test. **Real 40 MB video checked by hand at demo 1.** |
| Max's functions F1 to F13 | phases 4, 7, 8 and 9 tests as listed; bot dialogs in a scripted fake-gateway e2e (`tests/e2e/telegram.spec.ts`) |

## Risks

- **Wrong lift chosen by the LLM:** it only suggests. The picker and the reviewer decide, and the reviewer can reassign.
- **Prompt injection in messages:** the model has no tools, its output is Zod-checked and every result needs a click.
- **Personal data abroad:** only transcript text and lift labels go to the LLM. Real staff voices wait for question 2.
- **ClamAV RAM and signature updates:** about 1.5 to 2 GB on Railway. While clamd is down, files stay undownloadable and are retried, never passed.
- **Local Bot API:** needs Max's `api_id`/`api_hash`, and the file endpoint must stay private. Until then the cloud API runs with the 20 MB limit.
- **Telegram limits:** roughly 20 messages a minute per group. The send job queues, groups replies and honours `retry_after`.
- **Concurrent updates in one chat:** an advisory lock per chat keeps burst and dialog order.
- **Bot token shared by dev and later production:** a token serves only one webhook, so production gets its own bot (or the dev webhook is removed) at Phase 5.

## Decided

Inbox webhook plus worker, ElevenLabs Scribe and Claude, human click on everything (ADR-015); direct uploads and scanning (ADR-022, ADR-023); upload limits (ADR-018); in-app bell (ADR-053); technicians see assigned lifts (OQ-26, ADR-037); one bot for the maintenance and installation groups (Max, 2026-12-13); bot functions F1 to F11, Telegram Users page (F12) and separate Maintenance and Installation Queries (F13) (Max, 2026-12-13); mandatory ECC quality gates per milestone (Max, 2026-12-13).

**Proposed ADR-063:** one bot; groups admin-approved with a Maintenance or Installation context; privacy mode off; private chats allowed; the target dialog with picker, QR, code and burst rules; confirmation applies through the target modules' services in one transaction with the reviewer's rights; Telegram parts become `requested` spare parts sent to procurement at once; `servicing.elevator_assignment`; bot texts in `telegram.outbound`; fetch-based ElevenLabs and Anthropic adapters and our own clamd client; keys in env until Phase 5; the self-built `telegram-bot-api` image with a private file endpoint.

## Questions for Max (default in brackets)

Answered 2026-12-13: groups (one maintenance, one installation, one bot), bot token (set on Railway), STT key (set on the worker), plan approved, **question 2 yes** (audio, video and text may go to ElevenLabs and Anthropic), **question 3 done** (privacy mode disabled), question 1 voice samples being sent. Question 4 being explained to Max.

1. Can you send 5 to 10 real RO/RU voice notes (with what was said) for the bake-off? OQ-15 asks for 30 to 50 eventually. (The build proceeds on fakes and the bake-off phase waits; Whisper is the fallback if Scribe is weak on technical terms.)
2. Is it OK to send audio and text to ElevenLabs and Anthropic (OQ-10 processors)? (Required before real staff data; test groups and test voices only until then; zero-retention settings where the plans offer them.)
3. Privacy mode? (**Off** in BotFather (/setprivacy, Disable), then re-add the bot to both groups. With it on, the bot sees only commands, replies to itself and mentions, so plain photos and voice notes would be missed. Making the bot a group admin also works but gives it more rights than it needs.)
4. `api_id`/`api_hash` from my.telegram.org for the local Bot API server? (Until provided, the cloud API with the 20 MB limit; bigger videos get "please upload from the QR page".)
5. Who assigns technicians to lifts, and does the picker show only assigned lifts? (The Head of Servicing assigns on the elevator page. The picker ranks assigned lifts first, but any lift can be reached by search, code or sticker.)
6. Who reviews? (Maintenance: Head of Servicing, the `servicing` role. Installation: the project's manager and the `projects` role. Management and admin see both.)
7. Decode the QR from a photo of the sticker? (No: the bot asks for the link under the sticker or the lift code. Decoding needs a new image library; it can be added later.)
8. Reminder timing? (09:00 the morning after 24 h, then daily, at most 3, to assigned technicians and the last reporter.)
9. Largest Telegram video? (200 MB, the same as the QR page, ADR-018.)
10. Anthropic key? (Set `ANTHROPIC_API_KEY` on the Railway worker when ready. Until then the rule-based structurer runs, and quick-action buttons work fully.)
11. ClamAV and bot-server services add Railway usage (about 2 GB RAM more). Approve? (Yes for dev; production sizing in Phase 5.)
