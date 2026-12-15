# CRM revision 2: one plan for the web platform and the Telegram bot

Status: proposed 2026-12-15, waiting for Max's confirmation. No code before that.
Revision 4 (2026-12-15 13:57 UTC): Max sent `revise_3.docx` (web) and `revise_telegram1.docx` (bot) and asked for one plan. Part 1 is the web platform (sections 1 to 14), Part 2 the Telegram bot (sections T1 to T8); the earlier separate bot plan is folded into Part 2.
Revision 3 (2026-12-15 08:22 UTC): Max asked to keep the bot work apart from the web work (now Part 2).
Revision 2 (2026-12-15 07:25 UTC): Max asked to add the remarks of `revise_2.docx` (eight remarks, five screenshots); they are sections 5 to 8 and PRs D to F.
Source: the project manager's remarks sent by Max on 2026-12-15 (06:45 UTC) and Max's answers (07:02 UTC): fixed stages in the order shaft, design, prepayment; one roster per technician; two rosters (installation team run by the Head of Installation, maintenance team run by the Head of Servicing); a maintenance check made in Telegram appears in the roster; the Head of Servicing can assign a visit and the technician gets a Telegram task; "roadmap" means Kanban-style tasks.
Next free numbers on `main` 165122c: ADR-079, migration 0078 (check `main` again before each PR).

## What already exists (checked in code on `main` 165122c)

- **Leads** are `sales.opportunity` rows in the Lead column (ADR-059). The New Lead form (`createLeadFormSchema`, rule `someoneOrSite`) requires a **title** and a **source**, plus a prospect name or a site ("clientId:buildingId"). Phone and email are optional. Source defaults to "other" in the service schema and "phone" in the form. The edit form (`updateOpportunityFormSchema`) has the same rules.
- The pipeline is Lead > Qualified > Specification > Offer > Won/Lost (`sales/engine/pipeline.ts`). The Specification step today means **vendor specification requests** (`sales.vendor_spec_request`, "Request specification" button on the opportunity page). There is no structured elevator specification from the client. Submitting an offer already requires a received vendor specification (`spec_required` in `submitOffer`, `sales/service/offers.ts`, `countReceivedSpecs`); the hand move to the Offer column (`checkMove`) does not check specs.
- **Projects** have four fixed stages that are also the board's columns: Configuration > Ordering > Procurement > Installation (`projects/engine/stages.ts`, ADR-058). One `project_stage` row per stage. Payment milestones can be due when a stage completes; the stage list is copied in `sales/engine/milestones.ts` (`DUE_STAGES`).
- **General tasks** (`tasks` module, ADR-076) can link to a lift or a project and show in Overview > Tasks and in the bot's `/mytasks`. A task given in the CRM sends only a bell notification today. Notification delivery sends email and SMS only; private Telegram messages exist only inside the telegram module, and telegram already imports tasks (so tasks can't call telegram directly).
- **Telegram visits** (`telegram.visit`, PR #100): one visit per chat, lift and Chisinau day, created in `joinVisit` (`telegram/service/visits.ts`) inside the worker. `opened_by` is the reporter's CRM user id. Only the first reporter is stored, and the same person can have visits in two chats (group and private) on one day.
- **Roles:** Head Of Servicing (`servicing`), Project Manager (`projects`), Technician (`technician`), Installation (`installation`, the installers). There is **no Head of Installation role**.
- **No calendar component.** UI-COMPONENTS lists `Calendar` as planned ("TailAdmin's FullCalendar tried first").

## Part 1. Web platform

### 1. Adding a lead (PR A)

1. Required: **name**, **contact details** and **source**; everything else optional.
   - Name = the prospect's name, or an existing client picked from the register.
   - Contact details = a phone or an email (at least one). For an existing client, a client contact counts.
   - Source has no default any more; the person must pick one.
   - The title becomes optional; when empty it is filled from the name and the building, for example "Ion Popescu, str. Ismail 12".
2. Two new fields in the lead description, both optional dropdowns:
   - **Project stage** (the client's construction project): Idea, Design in progress, Design approved, Construction permit issued, No design needed (replacement).
   - **Building stage**: Planned, Under construction, Shaft built, Finished, Existing building.
   The lists are fixed and translated (ro, ru, en). See question Q2.
3. **Elevator specification from the client** replaces the vendor request. A "Specification" card on the opportunity lists one block per elevator the client wants: quantity, type (passenger, freight, bed, panoramic, other), load (kg), speed (m/s), stops, travel height, shaft width x depth, pit depth, headroom, machine room (yes/no), door type and width, cabin finish, notes, plus files the client sent. The person fills it in during the call or from the client's documents. The offer form shows it beside the lines.
4. **Remove "Request specification from suppliers".** The button, the dialog and the bell notification go. Requests already recorded stay readable in the opportunity history (data is not deleted).
5. The existing `spec_required` gate on submitting an offer switches from "a received vendor specification" to "at least one client specification block", and the hand move to the Offer column checks the same (`PipelineState` gains `hasSpec`). Without this switch no new offer could be submitted once the vendor button is gone.
6. Existing leads without phone or email: they keep working; the edit form asks for a contact only when the lead is saved again.

### 2. Project stages (PR B)

New fixed stage list, in this order (see question Q1 on where the three new stages go):

**Shaft Construction > Installation Design > Prepayment Confirmation > Configuration > Ordering > Procurement > Crew Assignment > Installation**

- **Shaft Construction:** the builder's shaft is ready for the elevator. Tasks on the board as today.
- **Installation Design:** the installation design project, with its own **Permits board** (section 3).
- **Prepayment Confirmation:** the stage shows the contract's prepayment milestones (due on signing) and how much is paid (from billing). It can be completed when they are paid in full. Without full payment only a holder of `billing.statement.generate` (the accountant) or Global Admin can complete it, with a reason that goes in the history.
- **Crew Assignment:** the PM's request "add a step for assigning to installation". It is added in PR C together with the roster, because it completes once the Head of Installation has put at least one installer on the project there. PR B ships seven stages, PR C adds the eighth.
- New projects start in Shaft Construction; the Legal "Register Contract" task made from a won offer moves to the first column. Existing projects keep their current stage; the migration backfills `project_stage` rows for the new stages, marked "not tracked" (no start or completion).
- Payment milestones can be due on the new stages too (`DUE_STAGES` is taken from the projects module, so the two lists can't drift again).

### 3. Permits board for the installation design (PR B)

- A **Permits** tab on the project page: a Kanban board like the project board, with columns **To Prepare > Submitted > Approved**, plus Rejected.
- Each card is one permit (aviz): authority (**CTSiC**, **INST**, Other with a name), responsible person, submitted date, document number, received date, files (application, scan of the aviz), comments.
- Every new project starts with two cards, CTSiC and INST. More can be added.
- Installation Design can be completed only when every permit is Approved or cancelled with a reason.

### 4. Two rosters, one per technician (PR C)

New module `roster` (ADR-079). One table of roster entries, each for one person and one day (installation entries can span several days).

**Maintenance Roster** (Servicing > Maintenance Roster, run by the Head of Servicing):
- A week view: one row per maintenance technician, one column per day, with a day view on phones. Filters: technician, locality, status.
- **Every recorded check appears automatically.** When a maintenance technician records a visit on a lift in the CRM (the phone field view `/m`, or the elevator page), an entry appears in their roster for that day and lift, marked Visited, with the time and a link to the visit. One entry per person, lift and day. The servicing module emits an outbox event when a visit is recorded; the roster's worker handler writes the entry. Checks reported through Telegram join the roster in Part 2 (T4).
- **Assign a visit.** The Head of Servicing picks technician, day, lift (search by address or code) and an optional note. That creates a Planned entry and a general task for the technician, due that day, linked to the lift, with the bell notification (the Telegram message comes in Part 2 (T4)). The roster emits `roster.visit.assigned` so the bot can pick it up later without changing the roster.
- When the technician opens a visit on that lift that day, the planned entry becomes Visited and the task is closed. Planned entries not visited by the end of the day show as Missed.
- Technicians see their own roster (today and the week) in the phone field view, and the task in Overview > Tasks.

**Installation Roster** (Projects > Installation Roster, run by the Head of Installation):
- The same week view with one row per installer. An entry is a project and a date range, with an optional note.
- Assigning installers to a project gives each one a general task linked to the project, with the bell; it also completes the Crew Assignment stage (section 2).

**New built-in role "Head Of Installation"** (question Q3): manages the installation roster and the installation team, sees projects and Installation Queries. New permissions: `roster.maintenance.manage` (Head Of Servicing, Global Admin), `roster.installation.manage` (Head Of Installation, Global Admin), `roster.read` (office roles that see projects or servicing).

Team membership: maintenance team = users with the Technician role; installation team = users with the Installation role (the same split the Telegram Users page uses).

The week grid is built in `@/ui` (a `RosterGrid` on `DataTable` cells and design tokens), with **no new dependency**. FullCalendar was considered (UI-COMPONENTS note) and not proposed: a per-person week grid is simple, and FullCalendar would be a new dependency to approve.

### 5. Back in Service fails with "This idle period already has a return date" (PR D, bug)

- Seen by Max on the Elevator Board and Stops To Confirm: Save in "Back in service" shows the error every time, so the stop can't be closed.
- Cause (checked in code): the board counts a stop as current while its return date is still ahead (`servicing/board.ts`, `until > today`), so it offers Back in Service; `endIdlePeriod` (`servicing/service/idle.ts`) refuses any stop that already has a return date (`idle_already_ended`). A stop recorded with a planned return date can therefore never be closed earlier.
- Fix: Back in Service on a stop with a later planned return date moves that date to the chosen day (same audit row and billing refresh as today). A stop whose return date has passed is no longer offered Back in Service. Each refusal shows one toast, not one per click.

### 6. Elevator Board and states (PR D)

- **Three states only:** **In Service** (green), **Out of Service** (orange: stopped, days still billed), **Broken** (red: stopped, days excluded from billing). "No Power / Other" is renamed Out of Service everywhere in the CRM (board chips and legend, elevator page, Stops To Confirm, phone field view, ro/ru/en). The bot's buttons and cards follow in Part 2 (T4).
- The state decides billing: choosing Broken excludes the days, Out of Service keeps them billed. The separate "Exclude from billing" switch from revision 1 becomes this choice (Broken / Out of Service) on Stops To Confirm and Stopped Now. See question Q4.
- **Alignment:** fixed column widths in the board list so the day strips start at the same place on every row, the action buttons (Set Out of Service, Back in Service) have the same width, and the stopped/excluded counts line up. Visual test in `test:visual` for the list on desktop and phone.

### 7. Offers and sales contracts (PR E)

- **An offer for any lead.** The Offers card is on every open opportunity, also a lead with only a prospect name (today an offer needs a client and building, `offers.ts` `client_required`). Each lead can have its offer (versions as today).
- **Offer > contract > client.** Approving the offer creates the sales contract as today. If the lead is still a prospect, that step asks for the client: pick an existing one or create it from the company directory (state register lookup), with the building. The lead then becomes that client and moves to Won.
- **Create a Sales Contract by hand.** A "New Sales Contract" button on Sales > Contracts and on the opportunity and client pages: client (or lead, converted as above), kind (installation, supply), number, date, total, signed scan, and payment milestones. For deals agreed outside an offer.
- **Payment milestones come from the agreement.** Milestones are set and edited on the sales contract page (not only at offer approval), until the first one is billed. Every contract page shows its milestones; each milestone links to its statement of works and invoice once issued, and each statement links back to its contract and milestone. The project page links to its contract and milestones, and the contract to its project.
- The menu text explains the order: Sales Board (leads and offers) > Offer Approvals > Contracts.

### 8. Tasks and billing months (PR F)

- **One task list.** Projects > My Tasks and Overview > Tasks become one page, Overview > Tasks, with both general tasks and project tasks, filters (Source: General, Project, Telegram, Roster; Project; Due) and the same drawer. Projects > My Tasks opens that page filtered to project tasks.
- **Billing months.** Today a month appears in Billing Months only after statements are generated for it, which is why December is missing. Change: the current month (and every month back to the first one) is always listed; a month never generated shows "Not generated" with a Generate button. A daily job opens the new month on the 1st (Chisinau time) so it is listed at once; generating stays a person's action.

### 9. Maintenance Queries: search and media gallery (PR G)

- A search box over all problems: any text from the messages and transcripts, the building or client name, the elevator code, the assigned technician.
- A **Media** tab: every photo and video of all problems as a grid, filtered by the same search and day; clicking one opens its query card.
- Each voice note shows who sent it and when; starting one voice note stops the one playing.
- Both query pages (Maintenance and Installation) refresh on their own when the bot stores a new message (the page re-reads every 15 seconds while open; no new dependency).

### 10. A separate Installation section in the menu (PR G)

- New left-menu section **Installation** (between Servicing and Finance) with: **Installation Schedule** (the installation roster of section 4), **Material Requests** (purchase requests for projects), **Installation Queries** (moved from Projects; the same bot, the installation Telegram group).
- Projects keeps the projects, the board and the permits.

### 11. Purchase requests: a "for whom" field (PR G)

- Parts To Approve and purchase requests get a **Recipient** field: the person the part or material is for (who receives it), next to the existing "For" (service lift or project). See question Q7.

### 12. Tasks: priority, reminders and notes (PR F)

- Three priorities: **Urgent**, **Important**, **Standard** (default). Sorted and coloured on the list.
- **Reminders:** on any task, for yourself or the assignee: remind every N hours or days until the task is closed or the reminder is stopped. Sent as a bell notification (and Telegram from Part 2).
- Overdue tasks change colour (past their due date and still open).
- **Notes** on each task (a running log); the latest note shows on the task card.

### 13. Debtors and payment terms (PR H)

- **Receivables** and the overview **Debtors** card split overdue amounts by **Servicing**, **Projects** and **Installation** (from the contract kind and the receivable type), with tabs and a sort by contract type.
- **Renegotiated terms:** when a client asks for new payment terms, the contract's responsible person records a **deferral** (new due date or terms, reason, the client's request as a file). It needs approval by the contract's responsible person (or Accountant, Global Admin); the history shows every renegotiation, and the aging uses the approved due date.
- **Debtor reminders** by SMS, email or both, from a template, one client or many at once; each one is logged on the client. SMS needs the sms.md contract (Phase 5, ADR-069), email needs the outgoing mail service.

### 14. Client notifications for project payments and stages (PR H)

- **Templates:** Administration > Settings > Notification Templates: name, channel (SMS, email or both), text with fields (client, project, stage, amount, due date), ro and ru.
- **After a stage completes** and its milestone falls due, the platform asks the person "Send the client a payment notice now?": **Now** (choose SMS, email or both, preview, send) or **Not now** (a task "send payment notice" is created for them). When the bank match marks the milestone paid, the project shows it as received; a notice for the remaining amount can be sent the same way.
- **Stage notifications:** a template can be linked to a project stage, so the client is told when the stage starts or completes (asked each time, same Now / Not now).

### Points in revise_3 that confirm the plan

- Lead > Qualified > Specification > Offer > Won/Lost, and Won leads to the contract and the lead becomes a client: as in section 7.
- "Prepayment is mandatory to start ordering, per the agreement's conditions": the prepayment check of section 2. revise_3 also lists the four current stages; see question Q1.
- **M2M SIM remote relay to restart a controller** is hardware work and is not in this plan; see question Q8.

## Part 2. Telegram bot

Built after Part 1's PRs C and D, as PRs T1 to T3. What exists today: one bot in two groups (maintenance and installation contexts) and private chat; visits per chat, lift and Chisinau day, closed by a Close visit button or at day end; quick-action buttons Lift stopped (Broken / No power or other), Back in service, Part needed, Visit; `/language` sets a fixed reply language; a shared location offers elevators within 150 m (up to 500 m on a poor GPS fix); the installation group's reports go to Installation Queries but a shared location there is ignored.

### T1. Language, media and the four report buttons (PR T1)

- **Reply in the language of each message.** Every new request is answered in the language it was written or spoken in (ro or ru), detected per message; `/language` becomes only the fallback for buttons and reminders.
- **Media needs words.** A photo or video with no text or voice within a minute gets one question: address (or entrance and street) or elevator number, and the problem, by text or voice.
- **Four buttons on every lift report:**
  - **Breakdown** (action needed): asks "is the elevator working or stopped?", "is a part needed?" and "describe the problem by voice or text" (photo or video optional).
  - **Planned Maintenance**: recorded, no action.
  - **False Call**: recorded, no action.
  - **Other Problem**: describe by voice or text (photo or video optional).
- **Rescue (evacuation) calls.** When the technician says they came to free people (duty call by Telegram or phone), the bot records a Rescue visit for statistics and closes it; nothing goes to the office queue.
- **Requests received by phone:** the technician reports them in Telegram like any other check (rule for the team; the bot treats them the same).
- **Location radius 500 m** for a shared location (today 150 m).
- **Bug: an address given as the answer to "which elevator?"** is stored as a note on the breakdown card. The answer only picks the elevator and is never a note.

### T2. Visits that stay open (PR T2)

- A visit not closed after **30 minutes** gets a reminder to the technician every 30 minutes until they close it with a reason (Done, Needs parts, Will return, Other).
- While a visit is open, everything the sender writes about that elevator is added to its card; after it is closed, the next message opens a new visit (no longer "one visit per day").

### T3. Installation queries and blocking problems (PR T3)

- Every message in the installation group becomes an item in **Installation Queries**, like the maintenance ones, linked to its project.
- **Installation can't be completed** (a missing part, a part that doesn't fit): the bot asks the installer which elevator or project, links the problem to the project, and asks "does this block the launch?". The query shows **Blocks launch** or **Doesn't block**, and the project page shows open blocking problems.
- **Three buttons on every query card** (maintenance and installation):
  1. **Ask**: send a question in Telegram to the sender (default) or to a person you pick. It stays on the card after a task is made, so the conversation continues.
  2. **Make Task**: create a task for yourself or someone else (for example a purchase), linked to the elevator or project.
  3. **Close and Archive**.

### T4. Rosters and states in the bot (PR T3)

- A Telegram report on an elevator puts a Visited entry in the technician's maintenance roster (each reporter, one entry per person, elevator and day; event `telegram.visit.reported` from the worker).
- An assigned visit or installation reaches the person as a private message with a Done button (outbox event `roster.visit.assigned`; an unlinked person keeps the bell).
- `/myday` lists today's roster. Task reminders (Part 1 section 12) also arrive in Telegram.
- Buttons and cards use the three states: In Service, Out of Service (orange, billed), Broken (red, excluded).

## Pull requests, in order

| PR | Scope | Migration |
| --- | --- | --- |
| A | Lead required fields, project and building stage, client elevator specification, vendor request removed from the UI | 0078 |
| B | Shaft Construction, Installation Design, Prepayment Confirmation stages; prepayment check; Permits board; milestones and procurement on the new stages; reporting views | 0079 |
| C | `roster` module, both rosters, assign visit as a CRM task, CRM visits into the roster, Head Of Installation role, Crew Assignment stage | 0080 |
| D | Back in Service fix, three elevator states, board alignment | none expected |
| E | Offer for any lead, prospect to client on contract, manual sales contract, milestones on the contract page, links between SoW, invoice, contract, milestone and project | 0081 |
| F | One task list with priority, reminders and notes; Billing Months always listed with Generate | 0082 |
| G | Queries search, media gallery and voice notes, live refresh, Installation menu section, Recipient field | none expected |
| H | Debtors by Servicing / Projects / Installation, deferrals, debtor reminders, notification templates, client payment and stage notices | 0083 |
| T1 | Bot: language per message, media needs words, four report buttons, rescue calls, 500 m, address bug | 0084 |
| T2 | Bot: open visits, 30-minute reminders, new visit after close | 0085 |
| T3 | Bot: installation queries, blocking problems, Ask / Make Task / Close buttons, rosters in Telegram, `/myday`, states | 0086 |

Order: **D first** (it blocks closing stops today), then A, B, C, E, F, G, H, then T1 to T3. A and E both touch the opportunity page and are built one after the other. Migration numbers are indicative; each PR takes the next free one on `main`.

Each PR: tests first (engine rules and services), screens with loading, empty, error and disabled states, ro/ru/en strings, docs in the same PR (DATABASE, API, SECURITY, UI-COMPONENTS, FRONTEND-ARCHITECTURE, ARCHITECTURE for the new module, DECISIONS ADR-079, PROGRESS).

## Files and modules touched

- `sales`: `engine/pipeline.ts` (`spec_required`), `schemas.ts`, `db/schema.ts` (`opportunity.project_stage`, `building_stage`; new `elevator_spec`), `service/opportunities.ts`, `service/specs.ts`, `ui/sales-screen.tsx`, `ui/opportunity-screen.tsx`, `ui/offers-panel.tsx`, `engine/milestones.ts`.
- `projects`: `engine/stages.ts` (eight stages, prepayment and permits guards), `db/schema.ts` (new `permit`, `permit_file`; stage check lists), `service/projects.ts`, new `service/permits.ts`, `ui/project-screen.tsx` (Permits tab).
- `billing`: a read function for "prepayment paid" on a contract (through `@/modules/billing`).
- `roster` (new): `db/`, `engine/` (status rules), `service/`, `ui/`, worker handler on the servicing visit event.
- `servicing`: emits a visit-recorded event; phone field view shows the technician's roster.
- `telegram`: Part 2 only.
- `notifications`: templates with channel SMS/email/both, client notices (PR H).
- `billing`: deferrals, aging by contract kind, debtor reminders (PR H).
- `tasks`: `source` gains `roster`; closing a task from the roster.
- `identity/catalog.ts`: Head Of Installation role, roster permissions.
- `src/app/[locale]/(app)`: `/servicing/roster`, `/projects/roster`; menu items (Servicing, Projects).
- `@/ui`: `RosterGrid`.

## Acceptance criteria (go into docs/ROADMAP.md when confirmed)

1. A lead with only name, phone and source saves; without a phone and email, or without a source, it is refused with `errors.required` (`sales-opportunities.test.ts`).
2. Project stage and building stage save and show on the lead; the title is filled from the name when empty.
3. Moving to Offer without a specification is refused (`spec_required`, engine test); with one it passes. "Request specification" is gone from the page (component test).
4. A new project starts in Shaft Construction with CTSiC and INST permit cards; stages advance only in the fixed order (engine test; seven stages after PR B, eight after PR C).
5. Installation Design can't complete while a permit is not Approved or cancelled; Prepayment can't complete with an unpaid prepayment except by the accountant with a reason (integration tests with audit rows).
6. A visit a technician records in the CRM creates a Visited roster entry for that person, lift and day within one worker run (integration test).
7. Assigning a visit creates a Planned entry, a general task and a bell notification; recording a visit on that lift that day marks it Visited and closes the task (integration test).
8. Assigning installers to a project creates their entries and tasks and completes Crew Assignment (integration test).
9. RBAC: only `roster.maintenance.manage` assigns maintenance visits, only `roster.installation.manage` assigns installers; technicians see only their own entries (permission tests).
10. PR D: Back in Service on a stop with a later planned return date saves and moves the date; a past return date offers no Back in Service (`servicing-records.test.ts`, `board.test.ts`); board list columns align (visual test).
11. PR D: only In Service, Out of Service and Broken appear in the CRM; Broken excludes the days and Out of Service bills them (billing integration test).
12. PR E: an offer is created on a prospect-only lead; approving it with a new client from the company directory creates the client, building and sales contract and wins the lead (`sales-offers.test.ts`); a sales contract created by hand with milestones that add up is saved, and wrong totals are refused (`checkMilestones`).
13. PR E: a billed milestone links to its statement and back (`sales-contracts.test.ts`).
14. PR F: Overview > Tasks lists general and project tasks together with the source filter; December shows in Billing Months before any statement exists (`billing-screens.test.tsx`).
15. PR F: a task with priority Urgent and a reminder every 2 hours gets bell reminders until done or stopped; an overdue task shows in the overdue colour; the latest note shows on the card (`tasks.test.ts`, `tasks-screen.test.tsx`).
16. PR G: searching a technician's name, an elevator code or a word from a transcript finds the query; the media grid opens the right card; one voice note plays at a time (`queries-screen.test.tsx`).
17. PR H: the Debtors card and Receivables split overdue by Servicing, Projects, Installation; an approved deferral moves the due date and is in the history; "Not now" on a payment notice creates a task; a sent notice is logged (integration tests).
18. T1: a message in Russian gets a Russian reply and the next one in Romanian a Romanian reply; a photo alone gets the question; Planned Maintenance and False Call need no office action; a rescue report is recorded and closed; the address answer is not stored as a note (`telegram-picker.test.ts`, `telegram-understand.test.ts`).
19. T2: an open visit gets a reminder at 30 and 60 minutes and none after closing; a message after closing opens a new visit (`telegram-visits.test.ts`).
20. T3: an installation group message becomes an Installation Query linked to its project; a blocking problem shows on the project; Ask sends one private message to the chosen person; Make Task links the task (integration tests).
21. Standard gate green on each PR (lint, format, typecheck, i18n, sql, unit, component, integration, build, e2e); code, security and database reviews recorded; ECC verification-loop and a compliance audit in `docs/audits/CRM-REVISION-2.md`.

## Other code that changes with the stage list (found in review)

- `procurement/schemas.ts` (its own copy of the four stages) and `procurement/ui/request-drawer.tsx`.
- `projects/db/schema.ts` default `current_stage`, `task_stage_ck`, `project_stage_kind_ck`; `service/projects.ts`; `db/projects.ts` `insertProject`; `service/from-offer.ts`.
- `sales/db/schema.ts` `contract_milestone` check; `sales/db/opportunities.ts` open stages.
- Reporting: `mv_sales_pipeline`, `mv_project_stage` and the `v_public_*` views (migrations 0043, 0046) are recreated; `overview-screen.test.tsx`.
- `scripts/seed/demo-projects.ts`, `tests/integration/demo-projects.test.ts`, `tests/integration/sales-offers.test.ts`, `sales-screens.test.tsx`, `tests/e2e/kanban.spec.ts`.
- `tasks/db/schema.ts` `task_source_ref_ck` (allows `source_ref` only for telegram) widens to `roster`.

## Risks

- Changing the project stage list touches the board columns, milestones and billing triggers. Mitigation: one list in `projects`, sales imports it; migration widens the check constraints and keeps existing rows.
- The visit → roster link goes through the outbox event and the worker, so recording a visit stays fast.
- Missed is computed at day end (Chisinau time) by the existing daily cron, not live.

## Questions for Max

- **Q1 (decision card):** revise_3 lists the four current stages (Configuration > Ordering > Procurement > Installation) with prepayment required before Ordering, while the PM's remarks add Shaft Construction, Installation Design and Prepayment as stages. Which one?
- **Q2:** the Project stage and Building stage lists above are my proposal; the PM may want other values.
- **Q3:** Head of Installation as a new role. Alternative: give the roster rights to the Project Manager role.
- **Q4:** Broken and Out of Service decide billing by themselves (the separate switch goes). Alternative: keep the switch, defaulting from the state.
- **Q5:** a prospect becomes a client when its offer is approved (default). revise_3 says "if won it goes to contract generation": the same moment.
- **Q6:** reminders and notices to clients by SMS need the sms.md contract signed and its sender name registered (Phase 5). Until then only email is sent.
- **Q7:** "Нужно кому добавить поле" on Parts To Approve and purchase requests: read as "who it is for" (a Recipient person). Alternative: the supplier to order from, or the person responsible for buying.
- **Q8:** M2M SIM remote relay to restart a controller: which device (make or model), and should the CRM send the restart (button on the elevator page) or only keep a list of SIMs and relays? Not planned until answered.
- **Q9:** the 30-minute visit reminder: also at night and weekends, or only 08:00 to 20:00 Chisinau time (default: 08:00 to 20:00)?
- Until answered, the defaults above are used.
