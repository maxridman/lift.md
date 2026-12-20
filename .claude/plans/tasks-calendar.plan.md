# Plan: a calendar in Tasks, with meetings and reminders

Status: proposed 2026-12-20, awaiting Max's confirmation. ADR-099 proposed. No code until confirmed.

**Ask (Max, 2026-12-20):** "Also in my task it would be a good idea to have a calendar where meetings and tasks can be planned with reminder and so on."

## What exists today (checked on `main` at f07ec5f)

- **General tasks** (`tasks` module, [ADR-076](../../docs/DECISIONS.md#adr-076), [ADR-083](../../docs/DECISIONS.md#adr-083), [ADR-093](../../docs/DECISIONS.md#adr-093)): `tasks.task` with a title, description, assignee, **due day only** (`due_on date`, no time), status open/done/cancelled, in progress, priority, one elevator or project, notes. Overview > Tasks (`/tasks`) is a list with the tabs Given to Me, Given by Me and All, and also lists the reader's open project board tasks.
- **Reminders** (`tasks.task_reminder`): a bell every N hours or days, 08:00 to 20:00 Chisinau, until the task closes; worker job `tasks.reminders` every 15 minutes.
- **Telegram**: new tasks and reminders reach the person's private chat with Done, Take it on and Reassign ([ADR-089](../../docs/DECISIONS.md#adr-089)); every other bell notice goes there too, following each person's Profile settings (kinds, quiet hours, burst limit; [ADR-097](../../docs/DECISIONS.md#adr-097)).
- **Rosters** (ADR-081): a planned visit or crew day already becomes a general task with a due day, so it shows on the calendar with no extra work.
- **No meetings and no calendar.** `docs/UI-COMPONENTS.md` lists a planned `Calendar` component ("TailAdmin's FullCalendar is tried first when a workflow needs it"); `@fullcalendar/*` was pruned from the TailAdmin template in M0 until then.
- **External calendars:** the company uses Google Workspace. The own-mail-server plan (ADR-098) was parked by Max on 2026-12-20: Workspace stays for go-live, so Google Calendar is the external calendar to sync with if two-way sync is wanted.

## Scope

1. **Calendar view in Tasks.** Overview > Tasks gets a **List | Calendar** switch (`/tasks?view=calendar`, remembered per person like table views). The calendar has **Month, Week, Day and Agenda** views, Monday first, Chisinau time, in ro, ru and en. Phones open on Agenda.
2. **What it shows** (the reader's own by default):
   - general tasks given to me with a due day (and, on "Given by Me", the ones I gave), coloured by priority, overdue in the danger colour, done ones faded;
   - my open project board tasks with a due day (read only here; they open on their board);
   - meetings I organise or am invited to.
   A task without a due day stays in the List only.
3. **Tasks get an optional due time.** New Task and Edit keep the due day and add an optional time (`due_at`, 15-minute steps). A task with a time sits in the time grid at that time (30 minutes tall); without one it is an all-day item.
4. **Plan by dragging.** Dragging a general task to another day (or time) changes its due day (and time) for those who may edit it today (the giver, `tasks.manage`), with the usual version check and audit row. Dragging or stretching a meeting moves it for its organiser. Everyone else's items are fixed. Clicking an empty slot offers New Meeting or New Task with that day and time filled in.
5. **Meetings (new).** Fields: title, description, start and end (or all day), location (free text, for example "Office, room 2" or a client's address), an optional link to **one elevator, project or client** (the same lookup as tasks, extended with clients), **participants** (active staff with `tasks.work`), and free-text **other guests** (client people; the CRM sends them nothing). The organiser is a participant. States: scheduled or cancelled (never deleted). Each participant answers **Going / Not going / Maybe**; the organiser sees the answers.
6. **Repeats** (Q4, default yes). A meeting can repeat daily, on weekdays, weekly, every two weeks or monthly (same day of the month), until a date or N times. An edit changes the series from that occurrence on; one occurrence can be cancelled on its own.
7. **Reminders before a meeting or timed task.** Each participant has their own reminders: at the start, 5, 15 or 30 minutes, 1 or 2 hours, or 1 day before (up to 3, or none). The organiser's choice is everyone's starting value (default **15 minutes before**, Q5); each participant changes their own. A task with a due time gets the same "before" choice for its assignee; the existing repeating task reminders stay as they are.
8. **Notices.** Bell, and Telegram through ADR-097 in the kind **Tasks** (so each person's switches, quiet hours and limit apply): invited, changed (time or place), cancelled, reminder, and the organiser hears answers. The Telegram invitation has **Going** and **Not going** buttons; a reminder has **Open in CRM**. Meeting reminders are not moved to 08:00 like repeating task reminders: they come at the chosen time, silently in the person's quiet hours if that is their setting (ADR-097 default).
9. **Busy check.** When a meeting's time and participants are picked, the form warns (does not block) about participants who already have a meeting then, by name and time only.
10. **Colleagues' calendars** (Q2, default B): a "People" picker overlays colleagues' meetings as **Busy** blocks without titles, unless the reader is invited too; `tasks.manage` (Global Admin) sees everything in full. Colleagues' tasks follow the List's rules (unchanged).
11. **External calendars** (Q3, default B): **a private subscription link** per person (`/api/v1/calendar/<secret>.ics`, iCalendar RFC 5545, one way, read only). Google Calendar, Apple Calendar, Outlook, phones and Stalwart can subscribe to it, so CRM meetings and tasks show next to private appointments. The person makes, copies and replaces the link in Profile; replacing it kills the old one. **Two-way sync is not in this plan**: a later plan can add the Google Calendar API (Workspace stays, ADR-098 parked) through the outbox and worker.

**Not in scope:** room or resource booking; invitations by email to people outside the company (no external sends here; "other guests" is a note); video call links (the future in-CRM calls feature can add one); department-wide meetings (pick the people); other modules' dates on the calendar (sales milestones, tender deadlines, contract ends), a good next step once this works; drag in the Agenda view.

## Design

### Library (needs Max's approval, Q1)

`search-first` result (npm registry, 2026-12-20):

| Option | Licence, version | Fit | Cost |
|---|---|---|---|
| **FullCalendar 7** (`@fullcalendar/react` 7.2.0, which bundles daygrid, timegrid, list and interaction) | MIT; 7.0 stable since 2026-06-19, 7.2.0 on 2026-12-17 | Month, week, day, agenda; drag and resize; overlapping meetings laid out; ro and ru locales; the calendar TailAdmin ships, which UI-COMPONENTS already names | New dependencies `@fullcalendar/react` and its peer `temporal-polyfill` 1.0.9 (MIT). Loaded only on the calendar view (own chunk, like pdf.js and MapLibre). Styled with our tokens through its CSS variables |
| Schedule-X 4 (`@schedule-x/react`) | MIT | similar views | brings Preact and signals into a React app; drag is a separate plugin |
| react-big-calendar 1.20 | MIT | month, week, day, agenda | pulls in moment, luxon, globalize and lodash; last release 2026-06 |
| Our own grid in `@/ui` | none | month and agenda are simple | week and day time grids with overlapping meetings, drag and resize, keyboard and phone gestures are where calendars get hard: more code to own and test |

Recommended: **FullCalendar 7**, pinned exactly and wrapped once as `Calendar` in `@/ui` (the only file that imports it), so screens never touch the library and it can be swapped. No iCalendar library: the feed is plain text written by a small, unit-tested function (`ics` and `ical-generator` add yup, dayjs or luxon for little).

### Data (tasks module, the next free migration, `0104` on main on 2026-12-20; schema `tasks`)

- `tasks.task.due_at time NULL`, 15-minute steps, only with `due_on` (checks).
- `tasks.meeting`: id, title (1 to 200), description (to 5000), `starts_at`, `ends_at` (timestamptz, end after start, at most 14 days), `all_day` (then whole Chisinau days), location (to 300), at most one of `elevator_id`, `project_id`, `client_id` (ids only, no cross-schema keys), guests (to 500), organiser, status `scheduled|cancelled`, repeat (`repeat_kind` none/daily/weekdays/weekly/biweekly/monthly, `repeat_until` date or `repeat_count` 2 to 365), version, created and updated by and at.
- `tasks.meeting_participant`: meeting, user, answer `pending|going|not_going|maybe`, answered at; unique (meeting, user).
- `tasks.meeting_skip`: meeting and occurrence date: one cancelled occurrence of a series.
- `tasks.item_reminder`: a meeting or a task (exactly one), user, minutes before (0 to 1440); unique per item, user and minutes.
- `tasks.reminder_sent`: item, occurrence start, user, minutes; unique, so a reminder rings once per occurrence even if the job runs twice.
- `tasks.calendar_feed`: user, token hash (SHA-256 of a 32-byte random secret, shown once, never stored), created, revoked, last read.
- Indexes: meetings by time range, participants by user, reminders by due time.

### Pure engine (`tasks/engine/calendar.ts`: no I/O, no clock)

- `expandOccurrences(meeting, skips, from, to)` in Chisinau wall time (a weekly 09:00 meeting stays at 09:00 across daylight saving changes); zone helpers passed in, as `nextReminderAt` does today.
- `dueReminders(items, now, since)`: reminders that fall due since the job's last turn.
- `overlaps(a, b)` for the busy check; `toICalendar(items)` for the feed (VEVENT with RRULE and EXDATE for series, TZID Europe/Chisinau, folded lines, escaped text).
- Tests first (TDD): DST weeks (end of March, end of October), monthly on the 31st (short months skipped), until and count, skipped occurrences, all-day spans.

### Services (each takes `ActorContext`, `authorize` first, audit row in the same transaction)

- `createMeeting`, `updateMeeting` (series from an occurrence), `cancelMeeting` (series or one occurrence), `answerMeeting`, `setMyReminders`, `listCalendar(range, people?)`, `findBusy(participants, range)`, `createFeedToken`, `revokeFeedToken`, `readFeed(token)`.
- Who: `tasks.work` makes meetings and sees the ones they are in; the organiser (or `tasks.manage`) edits and cancels; participants answer and set their own reminders. Busy blocks carry no title. No new permission (Q2 option C would add `tasks.calendar.team`).
- Notices: new bell templates `tasks.meeting.invited`, `.changed`, `.cancelled`, `.reminder`, `.answered`, in the Tasks kind of ADR-097, so Telegram follows by the existing path. The Telegram module adds Going / Not going buttons to the invitation (callback `mt:<id>:<answer>`, private chat only, the pattern of the task Done button).
- Worker: job `tasks.calendar-reminders` every minute (pg-boss schedule, `exclusive`), each reminder in its own savepoint like `tasks.reminders`. After a worker outage it rings only reminders whose meeting or task time has not passed.
- Feed: `GET /api/v1/calendar/{token}.ics` (route handler, no session; token looked up by hash, rate-limited, `Cache-Control: private, max-age=300`): 60 days back to 365 ahead, the person's own meetings and the tasks given to them with a due day; never colleagues' items; descriptions left out (a calendar app may copy them to a third-party cloud).

### UI (only `@/ui`, tokens, loading, empty, error, success and disabled states)

- `@/ui` `Calendar` (the wrapper): views, locale, Monday first, token colours (priority and meeting colours from DESIGN-SYSTEM), keyboard navigation, the Agenda list as the accessible view, empty state ("Nothing planned this week"); `/ui-preview` entry.
- Tasks page: List | Calendar switch, Given to Me / Given by Me and People filters, New Meeting and New Task; meeting form drawer (`SchemaFormDrawer`: date and time, participants, lookup, repeat, reminders, busy warning) and a meeting drawer (answers, Going / Not going / Maybe, my reminders, cancel this one or the series).
- Profile: a "Calendar link" card (make, copy, replace, last read, how to add it in Google and Apple Calendar).
- Elevator, project and client pages: the Open Tasks card also lists upcoming meetings about them.

## Steps (test-first, PRs into `main`)

1. **PR A, data and engine:** migration, pure engine with tests, services and integration tests (RBAC, audit, version checks, repeats, busy), due time on tasks.
2. **PR B, calendar screen:** the dependency (after approval), `@/ui` `Calendar`, Tasks List | Calendar, meeting drawers, drag, phone layout; component tests and e2e (make a meeting, drag a task).
3. **PR C, reminders and notices:** bell templates, `describeNotice` cases, worker job, Telegram buttons; integration tests with a fixed clock.
4. **PR D, calendar link** (if Q3 = B): token, feed route, Profile card; security tests (wrong, revoked and other person's token).
5. **Docs** in each PR: ADR-099, DATABASE, API (feed route), SECURITY (feed token, who sees what), UI-COMPONENTS (`Calendar` built), FRONTEND-ARCHITECTURE (view switch), ARCHITECTURE (job, templates), TESTING, ROADMAP, PROGRESS.
6. **Gates:** lint, format, typecheck, i18n, `sql:check`, unit, integration, build, e2e; `typescript-reviewer`, `security-reviewer` (feed, permissions), `database-reviewer` (migration); verification loop; audit `docs/audits/TASKS-CALENDAR.md`.

## Acceptance criteria (in docs/ROADMAP.md)

1. Tasks with a due day (and time) and my meetings appear on the right day and time in Month, Week, Day and Agenda, in Chisinau time, ro/ru/en. *(component + e2e)*
2. The giver drags a task to another day and its due day changes with an audit row; the assignee can't drag it; the organiser moves a meeting by drag. *(integration + e2e)*
3. A meeting with three participants rings each one's bell (and Telegram, per their settings) when made, changed and cancelled; answers reach the organiser; Going in Telegram sets the answer. *(integration)*
4. A 15-minute reminder rings once per occurrence at the right time, across a daylight saving change too; a cancelled occurrence rings nothing. *(engine golden tests + integration with a fixed clock)*
5. A participant sees the meeting; a colleague not invited sees only a Busy block (Q2 = B); Global Admin sees it in full; nobody sees another person's tasks beyond the List's rules. *(integration, RBAC)*
6. The calendar link returns a valid iCalendar file with the person's own items only; a replaced link answers 404. *(integration + format test)* (if Q3 = B)
7. Standard gate green; reviews recorded; verification loop and ECC audit saved.
8. Live: Max plans a meeting with a colleague on crm.lift.md and both get the reminder in Telegram. *(Max)*

## Questions for Max (the defaults let work start once the plan is confirmed)

- **Q1 Library:** **FullCalendar 7 (new dependency, MIT; recommended)** or our own simpler grid (month and agenda only, no drag).
- **Q2 Colleagues:** A) only my own calendar (Global Admin sees anyone's); **B) colleagues' meetings as Busy blocks, titles only if I'm invited (default)**; C) department heads see their team in full (new permission).
- **Q3 External calendars:** A) none; **B) one-way private subscription link now, two-way later with the mail move (default)**; C) two-way Google Calendar sync now (bigger build, Google consent per person; Workspace stays since ADR-098 was parked).
- **Q4 Repeats:** default yes (daily, weekdays, weekly, two-weekly, monthly).
- **Q5 Default reminder:** 15 minutes before; each person can change theirs.
- **Q6 Task due time:** optional; without one a task is an all-day item.

## Risks

- **FullCalendar 7 is six months old.** Pinned exactly, wrapped in `@/ui`, e2e on the views we use; Schedule-X is the fallback.
- **A leaked calendar link** shows that person's meeting titles and places: hashed, replaced in one click, read only, no descriptions, rate-limited, last read shown in Profile.
- **Time zones:** stored as instants, shown in Chisinau; repeats expanded in Chisinau wall time; DST golden tests.
- **Reminder bursts** (a series with many participants): ADR-097's burst limit applies; the job handles at most 500 reminders a minute and leaves the rest for the next turn.
