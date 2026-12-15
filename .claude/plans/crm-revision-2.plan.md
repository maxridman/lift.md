# CRM revision 2: leads, offers, project stages, permits, rosters and fixes

Status: proposed 2026-12-15, waiting for Max's confirmation. No code before that.
Revision 3 (2026-12-15 08:22 UTC): Max split the Telegram bot work out: every bot change is now in [crm-revision-2-telegram.plan.md](crm-revision-2-telegram.plan.md), built after this plan. This plan is the web platform only.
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

## What changes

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
- **Every recorded check appears automatically.** When a maintenance technician records a visit on a lift in the CRM (the phone field view `/m`, or the elevator page), an entry appears in their roster for that day and lift, marked Visited, with the time and a link to the visit. One entry per person, lift and day. The servicing module emits an outbox event when a visit is recorded; the roster's worker handler writes the entry. Checks reported through Telegram join the roster in the Telegram plan.
- **Assign a visit.** The Head of Servicing picks technician, day, lift (search by address or code) and an optional note. That creates a Planned entry and a general task for the technician, due that day, linked to the lift, with the bell notification (the Telegram message comes in the Telegram plan). The roster emits `roster.visit.assigned` so the bot can pick it up later without changing the roster.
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

- **Three states only:** **In Service** (green), **Out of Service** (orange: stopped, days still billed), **Broken** (red: stopped, days excluded from billing). "No Power / Other" is renamed Out of Service everywhere in the CRM (board chips and legend, elevator page, Stops To Confirm, phone field view, ro/ru/en). The bot's buttons and cards follow in the Telegram plan.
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

## Pull requests, in order

| PR | Scope | Migration |
| --- | --- | --- |
| A | Lead required fields, project and building stage, client elevator specification, vendor request removed from the UI | 0078 |
| B | Shaft Construction, Installation Design, Prepayment Confirmation stages; prepayment check; Permits board; milestones and procurement on the new stages; reporting views | 0079 |
| C | `roster` module, both rosters, assign visit as a CRM task, CRM visits into the roster, Head Of Installation role, Crew Assignment stage | 0080 |
| D | Back in Service fix, three elevator states, board alignment | none expected |
| E | Offer for any lead, prospect to client on contract, manual sales contract, milestones on the contract page, links between SoW, invoice, contract, milestone and project | 0081 |
| F | One task list, Billing Months always listed with Generate | none expected |

Order: **D first** (it blocks closing stops today), then A, B, C, E, F. E and A both touch the opportunity page and are built one after the other.

Each PR: tests first (engine rules and services), screens with loading, empty, error and disabled states, ro/ru/en strings, docs in the same PR (DATABASE, API, SECURITY, UI-COMPONENTS, FRONTEND-ARCHITECTURE, ARCHITECTURE for the new module, DECISIONS ADR-079, PROGRESS).

## Files and modules touched

- `sales`: `engine/pipeline.ts` (`spec_required`), `schemas.ts`, `db/schema.ts` (`opportunity.project_stage`, `building_stage`; new `elevator_spec`), `service/opportunities.ts`, `service/specs.ts`, `ui/sales-screen.tsx`, `ui/opportunity-screen.tsx`, `ui/offers-panel.tsx`, `engine/milestones.ts`.
- `projects`: `engine/stages.ts` (eight stages, prepayment and permits guards), `db/schema.ts` (new `permit`, `permit_file`; stage check lists), `service/projects.ts`, new `service/permits.ts`, `ui/project-screen.tsx` (Permits tab).
- `billing`: a read function for "prepayment paid" on a contract (through `@/modules/billing`).
- `roster` (new): `db/`, `engine/` (status rules), `service/`, `ui/`, worker handler on the servicing visit event.
- `servicing`: emits a visit-recorded event; phone field view shows the technician's roster.
- `telegram`: not touched by this plan (see the Telegram plan).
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
15. Standard gate green on each PR (lint, format, typecheck, i18n, sql, unit, component, integration, build, e2e); code, security and database reviews recorded; ECC verification-loop and a compliance audit in `docs/audits/CRM-REVISION-2.md`.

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

- **Q1 (decision card):** where the three new stages go. Recommended: first, before Configuration (above). Alternative: after Configuration.
- **Q2:** the Project stage and Building stage lists above are my proposal; the PM may want other values.
- **Q3:** Head of Installation as a new role. Alternative: give the roster rights to the Project Manager role.
- **Q4:** Broken and Out of Service decide billing by themselves (the separate switch goes). Alternative: keep the switch, defaulting from the state.
- **Q5:** a prospect becomes a client when its offer is approved (default). Alternative: when the contract is registered by Legal.
- Until answered, the defaults above are used.
