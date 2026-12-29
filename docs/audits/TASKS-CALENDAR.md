# Calendar in Tasks: ECC compliance audit

| | |
|---|---|
| **Audited commit** | branch `claude/project-thread-iifrd2` before its PR to `main`, 2026-12-29 |
| **Date** | 2026-12-29 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **Scope** | Max's request (2026-12-20): "a calendar where meetings and tasks can be planned with reminder and so on". Plan [tasks-calendar.plan.md](../../.claude/plans/tasks-calendar.plan.md), approved 2026-12-29 ("Approve, use FullCalendar", "Colleagues as Busy blocks", "Private link, one way"), [ADR-099](../DECISIONS.md#adr-099), migration `0128` |
| **ECC** | plugin `ecc` 2.2.3; skills `search-first`, `plan`, `tdd-workflow`, `verification-loop`; agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` |
| **Result** | **in review**: criteria 1 to 7 verified; criterion 8 (Max plans a meeting with a colleague on crm.lift.md and both get the Telegram reminder) waits for the merge |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors; the 2 warnings in changed files are already on main)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit 3,000, component 650; integration 1,092 passed, 2 fail only in this
           sandbox (backup: pg_dump 16 vs server 17), CI runs them; e2e 31 passed
           (tasks-calendar, help, news, and the public suite on desktop and mobile)
           After the review fixes: tasks unit 765, component 20, calendar and Telegram integration 28
Coverage:  tasks module services, engine and db plus the feed route (UI excluded):
           86.3% statements, 89.6% lines, 77.4% branches, 87.8% functions
Security:  PASS no secrets, no console.log in the change
Diff:      130 files against main (most of the line count is the Drizzle snapshot and messages)
Overall:   READY for PR
Target:    NOT PERFORMED (crm.lift.md deploys from main after the merge)
Next permitted step: after Max's merge go, Max plans a meeting with a colleague and checks the Telegram reminder
```

## 2. Acceptance criteria

Criteria 1 to 6 are ticked in [ROADMAP.md, Calendar in Tasks](../ROADMAP.md#calendar-in-tasks-meetings-and-reminders-adr-099), each with its test. Criterion 7 is this audit. Criterion 8 is Max's live check.

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PASS | plugin 2.2.3; skills and agents above available in the session |
| PRD, architecture and ADRs read | PASS | plan cites ADR-076, ADR-083, ADR-089, ADR-093, ADR-097; `tasks`, `telegram` and `notifications` boundaries kept |
| Search first, plan first, Max's confirmation | PASS | plan compares FullCalendar 7, Schedule-X, react-big-calendar and an own grid; Max approved FullCalendar 7 and its peer `temporal-polyfill` 2026-12-29 |
| Measurable acceptance criteria | PASS | ROADMAP section, 8 criteria |
| TDD | PASS | engine `calendar.test.ts` (repeats, both clock changes) and `ical.test.ts`; integration `tasks-calendar.test.ts` (22 cases, fixed clock); route, component and e2e tests |
| Code review | PASS | `ecc:typescript-reviewer`: no critical. Fixed: a split series lost its cancelled occurrences; the reminder cap counted reminders already sent; the busy hint used +02:00 all year; a split could overlap the earlier part; the reminder task query had no order |
| Security review | PASS | `ecc:security-reviewer`: no critical or high. Fixed: `findBusy` span unbounded; Busy blocks counted people who are not going; the update audit missed description, guests and links; concurrent link creation (advisory lock). Recorded: Railway's HTTP log keeps the link path (accepted, SECURITY.md) |
| Database review | PASS | `ecc:database-reviewer`: no critical; grants, FKs, PK guard for reminders, version locking and snapshot checked. Fixed the two high items above; the rest recorded |
| Architecture compliance | PASS | cross-module only through `@/modules/<m>`; `authorize` first (permission-coverage test, `readCalendarFeed` listed as actorless by design); FullCalendar only inside `@/ui`; tokens only (CSS guard test); next-intl strings; Docker unchanged |
| Docs and status | PASS | ADR-099 accepted; DATABASE, API, SECURITY, ARCHITECTURE, FRONTEND-ARCHITECTURE, TESTING, UI-COMPONENTS, ROADMAP, PROGRESS; help articles Tasks and Profile in ro, ru, en; News 2026.12.29.14 |
| Tech debt recorded | PASS | PROGRESS row lists the known limits |

## 4. Findings left open

- **LOW** A link of a deactivated person stays stored (it answers 404) and works again if they come back; an admin cannot stop someone else's link.
- **LOW** Fields hidden in a form keep their values until saved (validation then asks).
- **LOW** A weekdays series may start on a weekend day, which is then not shown.
- **LOW** The cancel notice to a removed participant may name an already cancelled date; a bell link clicked while on the calendar does not open the meeting.
- **LOW** The reminder job reads up to 5,000 meetings a run and the timed-task reminder query has no dedicated index (small tables today).
- **LOW** `meeting_repeat_ck` lets a non-repeating row have no `last_ends_at` (the service always sets it).
