# CRM revision 2, Telegram bot part

Status: proposed 2026-12-15, split out of [crm-revision-2.plan.md](crm-revision-2.plan.md) by Max (08:22 UTC: "separate telegram bot plan apart from it"). Built after the web platform plan's PR C (roster) and PR D (states). Needs Max's confirmation; no code before that.

## What the bot gets

1. **Telegram checks in the maintenance roster.** When a maintenance team member reports on a lift in Telegram (shared location, typed or spoken address, QR code or lift number), an entry appears in their roster for that day and lift, marked Visited, with a link to the visit's query. Each person who reports on the visit gets an entry (today `telegram.visit` stores only the first reporter); one entry per person, lift and day even across two chats. Telegram emits `telegram.visit.reported` from the worker (`joinVisit`, `service/visits.ts`, only when the report really joins); the roster's handler writes the entry and marks a Planned entry Visited.
2. **Assigned visit as a Telegram task.** On `roster.visit.assigned` (and installer assignments), the telegram worker sends the person a private message: lift address (or project), day, note, Done button (`tk:` as for @mention tasks). A person with no linked Telegram keeps the bell, and the roster shows "not on Telegram". Telegram already imports tasks, so this goes through the outbox, not a direct call from tasks.
3. **`/myday`** lists the person's roster for today (private chat, like `/mytasks`).
4. **Three states in the bot.** Buttons and cards say Out of Service (orange, billed) and Broken (red, excluded), matching the CRM (web plan section 6).

## Acceptance criteria

1. A Telegram report by a technician creates a Visited roster entry for that person, lift and day within one worker run; a second chat the same day adds nothing (integration test).
2. Assigning a visit queues exactly one private outbound message to a linked technician, none to an unlinked one; Done closes the task and the entry stays Visited only after a report (integration test).
3. `/myday` answers in the private chat with today's entries only (`telegram-picker.test.ts`).
4. Bot buttons and cards use only In Service, Out of Service, Broken (ro, ru).
5. Standard gate green; code and security review recorded.

Migration: none expected (`tasks.task_source_ref_ck` widened in the web plan's PR C).
