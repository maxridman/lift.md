# Telegram bot v2: two separate logics, maintenance and installation

Status: draft, waiting for Max's confirmation (CLAUDE.md workflow step 1). Nothing is built until he confirms.
Source: Max's 44 suggestions in the doc "Логика Telegram-бота lift.md" (2026-12-17), his doc comment of 2026-12-16 (the address question names location, QR sticker and voice; PR #138), and his messages in the thread "Describe the Telegram bot's full logic": "Важно понимать что логика работы для группы монтажа и группы сервиса - это две разные логики и два разных начальника" and "Запускай" (2026-12-17 21:21 UTC), which takes the default answer to each of the 15 questions asked before it (listed in "Decisions taken by default").
Checked on `main` e9ed0c7. Next free numbers: ADR-091, migration 0090 (check `main` again before each PR).

The two group contexts already exist (`telegram` chat context `maintenance` / `installation`). From now on they are two logics with two owners: the **maintenance group** belongs to the Head Of Servicing, the **installation group** to the Head Of Installation (`installation_head`, ADR-081). Code paths split by context where behaviour differs; shared parts (linking, language, transcription, tasks) stay shared.

## Decisions taken by default (Max: "Запускай" = the bracketed defaults)

| # | Question | Default taken |
| --- | --- | --- |
| 1 | Card buttons removed: how is "lift stopped" reported? | The model reads it from the words (text or voice), as today; the card keeps only Close visit |
| 2 | One red state: billing default | Stopped days stay billed; only the Head Of Servicing excludes them in Stops To Confirm |
| 3 | Extra status from the model | Written into the lift's history at once; the office can reject it |
| 4 | Notes | Written at once, the office can reject; parts still wait for approval |
| 5 | Messages without a lift code | Go to the sender's latest open visit in that chat, no question |
| 6 | Auto close at 20:00 | Bell and Telegram to the Head Of Servicing; the 30-minute reminders stay |
| 7 | Delete messages after close | Yes; the bot must be a group admin with "Delete messages"; Telegram's 48-hour limit applies |
| 8 | Where the voice transcript shows | On the card, under its item |
| 9 | QR photo | Decode QR codes on photos (new dependency, needs Max's approval: see "Dependency") |
| 10 | Installation: "always find the lift number" | The project number, then the lift of that project when it has more than one |
| 11 | Split lifts by contract type | Maintenance group searches lifts with a live servicing contract only; installation group searches installation projects only |
| 12 | Task reassign | Assignee or creator may reassign; the new person is picked from linked staff with `tasks.work` |
| 13 | Task to oneself by @mention | Allowed |
| 14 | "All lifts assigned by default" | No mass assignment: `/mylifts` lists assigned lifts plus lifts the person reported on in the last 30 days; the idle reminder goes to whoever reported the stop |
| 15 | Personal card | Only ✏️ stays; 🗑 goes |

## Part S. Maintenance group (Head Of Servicing)

### S1. Finding the lift
1. A lift is named by: the lift code (L-000123), the QR sticker link, **a photo of the QR sticker** (new, S1.3), an address with entrance (text or voice, understood by the model as today), or a shared location (ADR-087).
2. Only lifts with a live **servicing** contract are offered or matched (default 11). A lift without one gets "this lift is not under our maintenance".
3. QR photo: the worker decodes QR codes on stored photos through a `QrReader` port. A `/e/<token>` found names the lift like a typed link.
4. The "which lift?" questions name every way to answer (PR #138, already open, folds into PR A).

### S2. Visit and inheritance
1. Lift known: the visit opens (or is joined) as today, one open visit per chat and lift.
2. **New:** a later message from the same sender in the same chat that names no lift joins **the sender's latest open visit** in that chat, without a question, until the visit is closed by the sender, by the Head Of Servicing, or at 20:00 (default 5). A message that names another lift opens or joins that lift's visit, which becomes the latest. With no open visit, the bot asks "which lift?" as today. This reverses the 2026-12-14 rule "no silent inheritance" (ADR-063 amendment); the risk is a report landing on the wrong lift when a technician forgets to close a visit, which the 20:00 close bounds.
3. The 2-minute burst rule stays for messages before any visit exists.
4. The flood limit (15 asks in 10 minutes) is removed. The daily paid-call limits stay (cost guard).

### S3. Voice and tone
1. Every voice note is transcribed (unchanged); the transcript, tidied into short structured text in the sender's language by the model, shows on the card under its item (default 8).
2. The bot "talks like a person": replies stay templates (so a message can't make the bot say anything), but every template is rewritten in plain conversational RO/RU/EN, and the card quotes what the bot understood. Free model-written replies are not proposed: they would let a message steer the bot (ADR-063 safety rule).

### S4. The card
1. Shows: the lift (code, address), its state **🟢 Работает** or **🔴 Не работает с {время}** (one red state, no "confirmed by the office" mark), the numbered items with 📨 sent to the office, ☑️ confirmed, ❌ rejected with reason, the transcripts, the photo count, the last update.
2. "Нужна деталь", "заметка" and 📌 "recorded in the CRM" lines go; a part shows only as its request item.
3. **Buttons:** only **Закрыть визит** in the group (the report buttons, Breakdown sub-buttons and Back in service go). The private card from `/problems` keeps ✏️ N, drops 🗑 N.
4. "Lift stopped" and "back in service" during a visit come from the words, as today, and set the state at once with the technician's rights.

### S5. Closing a visit
1. **Закрыть визит** asks "Лифт в работе или не работает?" with **🟢 В работе** / **🔴 Не работает**.
2. **В работе**: the lift goes In Service at once (ends any open stop, also one the office confirmed), then "Нужны запчасти?" **Да** / **Нет**.
   - Да: "Пришлите фото детали и напишите или скажите, что именно нужно купить". The answer becomes a part request waiting for the Head Of Servicing's approval; then the visit closes.
   - Нет: the visit closes.
3. **Не работает**: the lift goes Out of Service at once (🔴), then "Нужны запчасти?".
   - Да: as above, then the visit closes.
   - Нет: "Почему лифт не работает? Напишите или скажите голосом." The answer is the stop's reason; then the visit closes.
4. After close, the model reads the whole visit (words and transcripts) and sets one **extra status**: Поломка, Плановое обслуживание, Ложный вызов, Другая проблема. It is written into the lift's history at once, authored by the technician, source telegram (default 3); the office can reject it in Maintenance Queries. A rescue said in words still records Rescue at once (ADR-087).
5. Close reasons stored: `in_service`, `out_of_service`, `auto`; older values stay readable.
6. **Reopen** stays as today.

### S6. Automatic close and reminders
1. Reminders every 30 minutes from 08:00 to 20:00 stay (ADR-088), now with the close button.
2. At **20:00 Chisinau** every visit still open closes as `auto`; the Head Of Servicing gets a bell and a private Telegram message: "Визит на {лифт} закрыт автоматически: техник не указал причину" (default 6).

### S7. Cleaning the chat
After a visit closes, the bot deletes the visit's messages from the group, the technician's and its own, and leaves only the card (default 7). Rules: only after every file of the visit is stored in the CRM (or failed for size); only messages under 48 hours (Telegram's limit); needs the bot to be a group admin with "Delete messages" (the group's row in `/admin/telegram` warns when it isn't). Office replies and task messages are not deleted.

### S8. What is recorded at once and what waits

| Event | Recorded at once | Waits for the office |
| --- | --- | --- |
| Out of Service (words or close) | State 🔴, stop recorded | Whether the days leave billing: Head Of Servicing in Stops To Confirm; default billed (default 2) |
| In Service (words or close) | State 🟢, stop ended | Nothing |
| Extra status | History entry | The office may reject |
| Note | History entry | The office may reject |
| Part request | Nothing | Approval by the Head Of Servicing, then procurement |
| Rescue | History entry | Nothing |

Billing change: a Telegram stop is recorded with Exclude from billing **off** whatever its reason (today a breakdown is excluded by default, ADR-077). The Head Of Servicing switches it on when he approves the exclusion.

### S9. Photos and parts
1. Photos without words: the bot asks at once (not after a minute) "📷 Какой это лифт и что случилось?" or, with the lift known, "📷 Что на {лифт}?". Once per album.
2. A part item without a photo: one ask for a photo **and** what exactly to buy.

### S10. Lists and reminders
1. `/mylifts`: assigned lifts plus lifts the person reported on in the last 30 days (default 14).
2. Idle reminder at 09:00 goes to the person who reported the stop (was: the first assigned technician).

## Part M. Installation group (Head Of Installation)

1. **Target = project, then lift.** The bot always makes sure the report names a project: by project number or name, or the "which project?" question listing open installation projects. When the project has more than one elevator, the bot then asks "which lift?" among them; one elevator is taken at once; none registered keeps the project alone (default 10).
2. Only installation projects are offered (default 11).
3. **Three buttons** under a report: **🏗 Ход этапа** ("Что сделано?"), **⚠️ Есть проблема** ("Какая проблема? Напишите или скажите голосом"), **📦 Нужны материалы** ("Какие материалы и сколько?"). Problem and materials then ask "Это мешает запуску лифта?" as today (ADR-090).
4. Voice transcription, language per message and the conversational texts are shared with Part S.
5. No visits, cards, auto close or message deletion in the installation group (those are maintenance rules).
6. Review stays in Installation Queries (`telegram.review.installation`).

## Part T. Tasks (both groups)

1. Task messages (from an @mention or from the CRM) carry **✅ Готово**, **🛠 Взять в работу**, **👤 Переназначить**.
2. Взять в работу: new task status `in_progress` (tasks module; CRM lists, filters and `/mytasks` show it).
3. Переназначить: assignee or creator (or `tasks.manage`); the bot lists linked active staff with `tasks.work` as buttons (8 per page, then "Ещё"); the new assignee gets the task message; both get a bell; audited.
4. An @mention of oneself creates a task (default 13).

## PRs (each with its own tests, reviews and docs)

1. **PR A: finding the lift.** PR #138 texts; contract-type filter for both groups; QR photo decoding (after dependency approval).
2. **PR B: maintenance visit v2.** Inheritance, card v2, close flow with parts question, extra status by the model, flood limit removed, photo asks at once.
3. **PR C: maintenance billing and history.** Telegram stops billed by default, notes and extra status written at once with office reject, `/mylifts` and reminder recipient.
4. **PR D: auto close and cleanup.** 20:00 close with Head Of Servicing notice, message deletion, admin-rights warning.
5. **PR E: installation group v2.** Project then lift, three buttons.
6. **PR F: tasks.** `in_progress`, reassign, self-mention.
7. **PR G: docs and audit.** PROGRESS, ROADMAP criteria ticked, ECC compliance audit (`docs/audits/TELEGRAM-BOT-V2.md`), update of the bot logic doc.

Migrations (from 0090): visit close reasons and extra status; task status `in_progress`; message `deleted_at`. ADRs: ADR-091 (maintenance bot v2, amends ADR-063/087/088), ADR-092 (installation bot v2, amends ADR-090), ADR-093 (task statuses and reassign, amends ADR-076/089).

## Dependency (needs Max's approval)

QR decoding from a photo: **`zxing-wasm`** 3.1.9 (MIT, actively maintained, decodes JPEG/PNG bytes itself, so no image library is needed; worker only). Alternative `jsqr` 1.4.0 (Apache-2.0, last change 2025-11, needs separate JPEG decoding, so a second package). Without approval, item 9 is dropped and a photo of the sticker still gets "which lift?".

## Acceptance criteria (go into docs/ROADMAP.md)

1. Integration test: a maintenance-group message with a lift code opens a visit; three later messages without a code from the same sender join it without a question; a message from another sender without a code is asked "which lift?".
2. Integration test: Close visit, Не работает, Нужны запчасти? Нет, reason: the lift is Out of Service, the stop has the reason and Exclude from billing off, the visit is closed `out_of_service`.
3. Integration test: Close visit, В работе, Да, photo + words: one part request pending approval, the open stop ended, visit closed `in_service`.
4. Unit test (fake model): the closed visit's extra status lands as the right history kind; the office's reject removes it from the lift history.
5. Integration test: at 20:00 Chisinau an open visit closes `auto` and the Head Of Servicing has a bell and a queued Telegram message.
6. Integration test: after close, delete requests are queued for every visit message under 48 hours except the card, only once all its files are stored.
7. Integration test: a maintenance group never matches a lift without a live servicing contract; an installation group lists only installation projects.
8. Unit test: a QR photo fixture decodes to its sticker token (if the dependency is approved).
9. Integration test: an installation report on a project with two elevators asks "which lift?" with both; the three buttons create progress, problem and materials suggestions.
10. Integration test: Взять в работу sets `in_progress`; Переназначить by the creator moves the task and messages the new assignee; a self-mention creates a task.
11. All gates of `.claude/rules/quality-gates.md` pass: lint, format, typecheck, i18n, sql check, unit, integration, build, e2e; code and security review recorded; ECC audit saved.

## Risks

- Silent inheritance can put a report on the wrong lift if a visit is left open; bounded by the 20:00 close and the reminders.
- Deleting messages removes the group's own record; everything stays in the CRM, but people who read the chat later see only cards.
- Model-written history entries appear before the office checks them; the reject path must be visible in Maintenance Queries.
- One red state changes the billing default for Telegram stops (ADR-077); the Head Of Servicing must act on each exclusion.
- The bot's admin right in the group is a manual Telegram step for Max or a group owner.
