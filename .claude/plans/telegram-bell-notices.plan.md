# Plan: CRM notifications and tasks in Telegram

Status: proposed 2026-12-19, awaiting Max's confirmation. ADR-097 (proposed).

**Ask (Max, 2026-12-19, in the MTender thread):** "Надо бы еще писать в телеграм когда приходит новая задача юзеру или уведомление" — when a user gets a new task or a notification in the CRM, also write to them in Telegram.

## What exists today (checked on `main` at 12778b0)

- **The bell** (`notifications` module, M2 phase 9): modules call `notifyUsers` / `notifyPermissionHolders` inside their own transaction; one row per recipient in `notifications.notification`. 27 templates in `service/inbox.ts` (billing, projects, procurement, tenders, tasks, printing, sales, documents, reporting, Telegram, outbox). The bell turns each into a title, a body and a link in `ui/bell.tsx` (`useBellItems`), on the client only.
- **General tasks already reach Telegram** (ADR-089, ADR-093): a task given to someone else, a roster task and every task reminder emit `tasks.task.notice.v1`; `telegram/service/task-notice.ts` sends it to the person's private chat with ✅ Done, 🛠 Take it on and 👤 Reassign. A visit auto-closed at 20:00 also messages the Head Of Servicing (ADR-091 PR D).
- **What does not reach Telegram:** every other bell notice. That includes project board tasks (`projects.task.assigned`, `projects.task.department`), a general task done (to its giver) or moved away from you, purchase requests and goods received, offers waiting for approval or decided, milestones due, tender suggestions, deadlines and changes, billing problems, print failures and the technical alerts.

## Scope

1. **Every bell notice also goes to Telegram.** When a bell row is written for a user who is linked to the bot, active, and still holds the template's permission when it is sent, the bot writes to their private chat: the same title and text as the bell, in the language of their Telegram link (ro or ru), with an **Open in CRM** button to the same page the bell opens.
2. **No double messages.** The three notices that already have their own richer Telegram message (`tasks.task.assigned`, `tasks.task.reminder`, `telegram.visit.auto_closed`) are skipped by the new path; they keep their buttons. Every place that writes a `tasks.task.assigned` bell also emits the task notice (checked: `createTask`, `reassignTask`); a test pins this.
3. **Project board tasks** get the task treatment in words (title, project number) through the generic path. They have no Done button in Telegram, because board tasks are done on the board (stage rules); Open in CRM goes to the task on the board.
4. **A switch per person.** Profile > Telegram card gets "Send my CRM notifications to Telegram" (on by default). Tasks keep reaching Telegram even when it is off (they are work given to the person, as today).
5. **Quiet hours.** A notice written between 20:00 and 08:00 Chisinau time waits and is sent at 08:00, like the visit and task reminders (ADR-088, ADR-083). The bell shows it at once as today.
6. **Bursts.** At most 5 notices per person are sent in any 10 minutes; past that, one message "N more notifications in the CRM" with a button to the CRM, so a bulk action (for example 40 purchase requests) can't flood a phone.

**Not in scope:** reading or marking the bell from Telegram (a Telegram message does not mark the bell row read; known limit), notices to people not linked to the bot, SMS or email copies, per-category switches, group chats (private chat only).

## Design

- **Notifications module.** `notifyUsers` and `notifyPermissionHolders` also emit one outbox event `notifications.notice.created.v1` per row, in the same transaction: `{ notificationId, userId, template }`, ids only. The text-and-link mapping moves out of `ui/bell.tsx` into a pure function `describeNotice(template, data, t)` in `notifications/service/describe.ts`, used by the bell and by the worker, so the two never drift. A query `getNoticeForDelivery(db, ctx, id)` returns the row's template and data to a system actor.
- **Telegram module.** New subscriber `telegram.bell-notice` (worker, like `telegram.task-notice`): marks the event processed, skips the three templates above, finds the live link, checks the person's switch, rebuilds the person's rights with `actorOnBehalfOf` and checks the template's permission (a person who lost the right since hears nothing), renders with next-intl in the link's language, applies quiet hours and the burst limit, and `queueMessage`s it with cause `["bell", notificationId]` (once only). Held notices sit in a small table `telegram.held_notice` that the existing one-minute sweep sends at 08:00.
- **URL buttons.** `InlineKeyboard` gains `{ text, url }` buttons (Telegram's `url` field); the link is `APP_URL` + `/<locale>` + the bell's path. Telegram accepts only https links, so a local `http://localhost` setup puts the link in the text instead.
- **Migration** (one, `telegram` schema): `telegram.link.notify_bell boolean NOT NULL DEFAULT true` and table `telegram.held_notice (notification_id PK, user_id, send_after, created_at)`. The switch is the person's own preference (no audit row, CLAUDE.md exception); holding and sending are worker state.
- **Module boundaries.** Telegram imports `@/modules/notifications` (describe, query, template permissions); notifications imports nothing from Telegram. No external call in a request: the send stays in the worker through the outbox.

## Steps (test-first, one PR)

1. `describeNotice` extracted from the bell with a unit test per template (same output as today's bell); bell uses it. No visible change.
2. Outbox event from `notifyUsers` / `notifyPermissionHolders`; integration test: one event per row, none when no one is notified.
3. Migration, `notify_bell` switch on the Profile Telegram card (server action, Zod, i18n ro/ru/en), component test.
4. `telegram.bell-notice` subscriber with quiet hours, burst limit, skip list, permission re-check; URL buttons in the gateway. Integration tests on the fake gateway.
5. Docs: ADR-097, ROADMAP section with the criteria below, ARCHITECTURE (event and subscriber), DATABASE (column and table), FRONTEND-ARCHITECTURE (profile switch), TESTING, PROGRESS.
6. Gates: lint, format, typecheck, i18n, sql check, unit, integration, build, e2e for the profile switch; code, security (permission re-check, link building) and database reviews; verification loop; audit `docs/audits/TELEGRAM-BELL-NOTICES.md`.

## Acceptance criteria (go into docs/ROADMAP.md)

1. Every bell template has a `describeNotice` case, and the bell renders the same text and link as before. *(unit, one case per template; a test fails if a template is added without one)*
2. A bell row for a linked user with the switch on queues exactly one Telegram message with the bell's words and an Open in CRM link; a repeated event queues nothing. *(integration)*
3. Nothing is sent to an unlinked or deactivated user, a user without the template's permission at send time, or a user who switched it off. *(integration, RBAC cases)*
4. `tasks.task.assigned`, `tasks.task.reminder` and `telegram.visit.auto_closed` reach Telegram once only (their own message), and every `tasks.task.assigned` bell comes with a task notice. *(integration)*
5. A notice written at 22:00 Chisinau is sent at 08:00; the sixth notice within 10 minutes becomes one "N more" message. *(integration with a fixed clock)*
6. Standard gate green; reviews recorded; verification loop and ECC audit saved.
7. Live: Max gets a project task and a tender notice in Telegram on crm.lift.md. *(Max)*

## Questions for Max (defaults used if unanswered)

1. **Which notices?** Default: all bell notices, including technical alerts (only Global Admin gets those). Alternative: only tasks and business notices, no technical alerts.
2. **Quiet hours?** Default: night notices (20:00 to 08:00) wait until 08:00. Alternative: send at any hour.
3. **Off switch?** Default: one switch per person in Profile, on by default; tasks still come. Alternative: no switch.
4. **Burst limit?** Default: 5 per 10 minutes, then one "N more" message.

## Risks

- Noise: people may mute the bot and miss field questions. Mitigated by quiet hours, the burst limit and the personal switch.
- The title of a task or tender can name a client or an address; it goes only to the person's private chat, the same as task notices today (ADR-089).
- Outbox volume: one event per bell row; the bell writes at most a few hundred rows a day.

## ECC

ECC plugin skills and agents are active in this session (`search-first`, `tdd-workflow`, `verification-loop`, `code-reviewer`, `security-reviewer`, `database-reviewer`). Search-first: no new dependency; Telegram URL buttons are part of the Bot API already used, and next-intl already renders worker texts (`notifications/service/render.ts`).
