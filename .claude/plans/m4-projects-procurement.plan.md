# M4 · Project management workspace (+ procurement requests)

Status: **posted to Max on 2026-12-13 and being built** under his instruction "Keep going including m4" (continue without waiting; post each plan as it starts). Plan questions use their defaults until Max answers. The one item that needs his approval is the `@dnd-kit` packages (see Dependencies). Building does not wait for it: phase 3 ships a keyboard and mouse "Move to…" menu first.

- **Branch:** `claude/m4-projects` off `claude/project-thread-uvz78f` (M0 to M3 merged). PRs go to that branch, one every 2 to 3 phases.
- **Sources:**
  - [ROADMAP M4](../../docs/ROADMAP.md#m4-project-management-workspace--procurement-requests): scope, deliverables and acceptance criteria (the contract).
  - ARCHITECTURE: section 4.2 `projects` and `procurement` rows, 3.6 event registry.
  - DATABASE: section 8 outline (`projects`, `procurement`), section 4 `servicing.spare_part_charge.procurement_request_id`, section 6 `documents.file`, notifications.
  - ADR-022 and ADR-047 (direct uploads, worker on the user's behalf), ADR-032 (dnd-kit), ADR-037 (project payment milestones are decided by the administration manager), ADR-043 and ADR-045 (roles are data), ADR-053 (in-app notifications).
  - UI-COMPONENTS: `KanbanBoard` (planned, M4); `SortableList` stays unbuilt.

## What M0 to M3 already give us (not rebuilt)

- **Kernel and worker:** `authorize`, `can`, `runAction`, problem+json, outbox `emit` with relay and deterministic job ids, actors on someone's behalf, `useIdempotencyKey`, pg-boss, static `SUBSCRIPTIONS`.
- **Register:** client, building and elevator lookups and search for pickers.
- **Identity:** built-in roles `projects`, `installation`, `procurement`, `sales`, `legal`, `accounting`, `servicing`, `management`, `admin` and custom roles (ADR-045); `listPermissionHolders`. `projects.read` already exists.
- **Files:** direct uploads (`beginUpload`, `completeUpload`, `verifyUpload`, `assertAttachable`, `describeFiles`), the `UPLOAD_PURPOSES` registry, `FileAccess`; UI `FileUploader`, `FilePicker`, `FileList`, `MediaGallery`.
- **Servicing:** spare-part request, approve and reject queue; `procurement_request_id` column exists (unused).
- **Notifications:** bell, `notifyPermissionHolders` in the caller's transaction (ADR-053).
- **UI:** `DataTable`, `FilterBar`, `Tabs`, `SchemaFormDrawer`, `ConfirmDialog`, `StatusBadge`, `SearchableSelect`, `DateInput`, `Timeline`, `DescriptionList`, `EntityHistoryCard`.

## Scope

**In scope:**
- `projects` module: projects linked to a client and a building; four fixed stages (configuration, ordering, procurement, installation); a per-project board whose columns are the stages; tasks with an assignee (a user and/or a department = role), due date, comments and files; an append-only project history; "My tasks".
- A portfolio board of projects by stage, and `KanbanBoard` in `src/ui/`.
- `procurement` module: minimal suppliers; purchase requests with lines from a project stage, from an approved spare part, or by hand; tracked `new → ordered → partially_received → received` (or `cancelled`).
- In-app notifications on assignment, new request and goods received. Screens in ro, ru and en; deterministic demo data.

**Out of scope:**
- Project payment milestones and amounts: M6 sales contracts, set by the administration manager (ADR-037).
- Projects created from approved offers (M6) and requests from Telegram (M5): only a nullable `sales_contract_id` and an `origin` union are left as hooks.
- A purchase-order table, supplier invoices, costs and stock (M8): ordering is a status step on the request.
- An approval step for requests (question 5), email or Telegram notifications, due-date reminders, custom board columns.

## Docs and code that disagree (fixed in the phase named)

1. **Board columns (1):** DATABASE 8 lists `board_column`. The stages are fixed, so the columns are the four stages; `task.stage` plus `task.position` replace the table.
2. **Assignees (1):** `task_assignee` becomes `task.assignee_id` plus `task.department_role` (FK `identity.role(code)`). Question 3.
3. **History (1):** `EntityHistoryCard` needs `audit.read`, which the `projects` role lacks. New append-only `projects.project_event`, written in the same transaction as the audit row and readable with `projects.read`.
4. **Spare part to procurement (6):** `servicing.spare_part.approved.v1` is emitted only for billable parts and carries no part data. A new event `servicing.spare_part.procurement_requested.v1` carries name, code, quantity, unit and requester; the billing event is unchanged.
5. **Procurement API (5):** ARCHITECTURE 4.2 names `approveRequest`, `placeOrder` and `purchase_order`. M4 builds `markOrdered` on the request and no approval step.
6. **Notifications (2):** only permission holders can be notified today. New `notifyUsers` sends to named users who hold the template's permission.
7. **Names (1):** `identity.userNames` needs `audit.read`. New `identity.listStaff(ctx, { permission })` for pickers and history, where the caller must hold that permission.
8. **Navigation (4):** Projects and Procurement nav entries are added.

## Dependencies

`@dnd-kit/core` 6.3.1, `@dnd-kit/sortable` 10.0.0, `@dnd-kit/utilities` 3.2.2 (MIT; checked on npm 2026-12-13: latest stable, peer `react >=16.8`, so React 19.3 is fine). **Max's approval is needed to add them**; ADR-032 already chose dnd-kit. The newer `@dnd-kit/react` is still 0.x and is not used. Until approval, the board works through the "Move to…" menu.

## Data model (migrations `0033_projects`, `0034_procurement`, `0035_notifications_m4_templates`)

| Table | Key columns | Guards |
|---|---|---|
| `projects.project` | number `PRJ-NNNN` unique, title, client_id, building_id, manager_id, current_stage, status `active \| on_hold \| completed \| cancelled`, planned start/end, description, sales_contract_id (nullable, FK in M6), version | `completed` only after installation is complete |
| `projects.project_stage` | project_id, kind, started_at, completed_at, completed_by; unique (project_id, kind) | four rows created with the project |
| `projects.task` | project_id, stage, position, title, description ≤ 5000, assignee_id, department_role, due_on, status `open \| done \| cancelled`, version | moves lock the project row; positions dense per column |
| `projects.task_comment` | task_id, author_id, body 1..5000, deleted_at | no edit; author can soft-delete (audited) |
| `projects.project_file` | file_id PK, project_id, task_id | one file, one owner |
| `projects.project_event` | project_id, task_id, type, data (ids and display values), actor, at | triggers refuse UPDATE, DELETE, TRUNCATE |
| `procurement.supplier` | name, idno (unique when set), phone, email, note, archived_at | minimal |
| `procurement.purchase_request` | number `CA-NNNN`, origin_type `manual \| project_stage \| spare_part`, origin_id, project_id, elevator_id, note, needed_by, status, supplier_id, order_reference, ordered by/on, expected_on, received_at, cancel_reason, requested_by, version | one live request per spare part (partial unique); status forward only |
| `procurement.purchase_request_line` | request_id, position, name, code, quantity > 0, unit, quantity_received ≤ quantity | frozen once ordered |

Cross-schema FKs are hand-written SQL. Migration 0035 extends `notification_template_ck`.

## Permissions

| Code | Allows | Default roles |
|---|---|---|
| `projects.read` (exists) | projects, boards, tasks, history, files | all staff roles except `technician` (question 7) |
| `projects.task.work` | comment, attach files, mark done tasks assigned to me or my role | as `projects.read` |
| `projects.task.write` | create, edit, assign and move any task | projects, installation, management, admin |
| `projects.manage` | create and edit projects, advance or step back a stage, hold, complete | projects, management, admin |
| `procurement.read` | requests and suppliers | procurement, projects, servicing, installation, accounting, management, admin |
| `procurement.request.create` | create a request, send an approved part | procurement, projects, servicing, installation, management, admin |
| `procurement.manage` | order, receive, cancel; suppliers | procurement, admin |

## Jobs and events

| Job | Trigger | Does |
|---|---|---|
| `procurement.from-spare-part` | `servicing.spare_part.procurement_requested.v1` | creates the request on behalf of the sender (their permissions at run time); idempotent |
| `servicing.link-procurement` | `procurement.request.created.v1` (origin spare part) | sets `procurement_request_id` as the worker, audited |
| `projects.procurement-history` | `procurement.request.created.v1`, `procurement.goods.received.v1` with a project | appends a `project_event` |

Emitted: `projects.project.created.v1`, `projects.task.assigned.v1`, `projects.stage.completed.v1`, `procurement.request.created.v1`, `procurement.goods.received.v1`, `procurement.request.cancelled.v1`.

## Phases

Each phase is test-first, ends green on lint, types, i18n and its tests, audits every mutation in the same transaction and extends the permission coverage test. Reviewers: database on 1 and 5; security on 2, 5 and 6; TypeScript/React on every phase.

| # | Phase | Tests/gates | Notes |
|---|---|---|---|
| 1 | **Projects foundation.** `0033`, `projects.*` and `procurement.*` permissions, module skeleton, pure `engine/stages.ts`; `createProject`, `updateProject`, `advanceStage`, `stepBackStage` (reason), `setProjectStatus`; `project_event` writer; `identity.listStaff`. | one step forward only (`stage_skip`); step back needs a reason; completing installation completes the project; events immutable; `stale_project`; coverage. | **Acceptance 1** (service). |
| 2 | **Tasks, comments, files, notifications.** `createTask`, `updateTask`, `assignTask`, `moveTask`, `setTaskStatus`, `commentTask`, `deleteComment`, `attachFiles`; `notifyUsers`, templates, `0035`. | concurrent moves keep positions dense; assignee without `projects.read` refused; no self-notification; department notice reaches its members; `task.work` only on own or department tasks; files only own verified uploads; one `project_event` per change. | **Acceptance 2 and 3** (service). |
| 3 | **`KanbanBoard`.** Columns, cards, "Move to…" menu first; then dnd-kit pointer, touch and keyboard sensors with announcements in ro/ru/en; optimistic move with rollback. Registry row, `/ui-preview`. | component tests: menu move, keyboard drag, escape, rollback; axe light and dark. | drag waits for dependency approval. |
| 4 | **Projects UI.** `/projects` (board by stage + list), `/projects/[id]` (board, task drawer with assignee/department, due date, comments, files; History tab on `Timeline`; Details), `/projects/tasks`, nav. | e2e ro and ru: create, add and assign a task, bell and My tasks, keyboard move, comment, file, history. | **Demo checkpoint 1.** |
| 5 | **Procurement foundation.** `0034`, suppliers, pure `engine/receipt.ts`; `createRequest` (origin union), `markOrdered`, `receiveLines`, `cancelRequest`. | property: received ≤ ordered, status follows lines; no going back; lines frozen once ordered; notifications on create and receipt. | |
| 6 | **Servicing and projects bridges.** "Order through procurement" switch on approval (default on), "Send to procurement" for approved parts, new event, three jobs. | approve twice gives one request; lost permission creates nothing (audited); link set once; project history shows request and receipt. | **Acceptance 4** (service). |
| 7 | **Procurement UI.** `/procurement/requests` (status tabs, filters), request page (order, receive lines, cancel), `/procurement/suppliers`, "Request materials" on a project stage, status chips on spare parts and stages. | e2e ru: approved part → request → ordered → received, shown on the elevator page; axe; i18n. | |
| 8 | **Demo data and hardening.** `scripts/seed/demo-projects.ts` (3 projects, about 15 tasks, 2 suppliers, 4 requests) in `pnpm db:seed`; 90 % lines for both engines; reviews; docs; PROGRESS; ROADMAP. | CI green; seed idempotent; demo on crm.lift.md with fake data only. | **Demo checkpoint 2.** |

**PRs:** A = 1 and 2; B = 3 and 4; C = 5 and 6; D = 7 and 8.

## Demo checkpoints

1. **After phase 4:** the project manager creates a project for a demo client and building, adds tasks (one for the accountant, one for Legal; the accountant's bell shows it), moves a task by keyboard and mouse, comments, attaches a PDF, advances the project to Ordering; History lists every step.
2. **After phase 8:** the head of servicing approves a demo spare part with "Order through procurement"; procurement orders it, receives 1 of 2, then 2 of 2; the requester is notified and the elevator page shows "Received"; a stage request on a project does the same and shows in its history.

## Docs that move with the code

1: DATABASE (projects section, section 8 corrected), SECURITY (`projects.*`, `procurement.*`), ARCHITECTURE 4.2, ADR-058. 2: DATABASE notifications, API problem codes, ARCHITECTURE events, SECURITY file purpose. 3: UI-COMPONENTS, FRONTEND-ARCHITECTURE 9. 4: FRONTEND routes and nav, TESTING journeys. 5–6: DATABASE procurement, ARCHITECTURE 3.6 and 4.2. 7: FRONTEND routes. 8: TESTING, PROGRESS, ROADMAP, LOCAL-DEMO.

## Verification per acceptance criterion

| ROADMAP M4 criterion | Proved by |
|---|---|
| A project links to a client and building and moves through the four stages | phase 1 integration (links, transitions, `stage_skip`); phase 4 e2e |
| Tasks created, assigned to a user or department, moved by mouse and keyboard, commented, given files; assignees notified | phase 2 integration; phase 3 component tests; phase 4 e2e. **Touch drag checked by hand on a phone at demo 1.** |
| Every change appears in the project history | phase 2 "one `project_event` per mutating call" across every service; phase 6 procurement events; phase 4 e2e |
| Procurement receives requests from project stages and approved spare parts, tracked to "goods received" | phases 5 and 6 integration; phase 7 e2e |

## Risks

- dnd-kit approval delay: the "Move to…" menu meets keyboard and mouse moves without it.
- Concurrent board edits: project row lock plus task `version` give `stale_task` instead of lost moves.
- Cross-module coupling: servicing and procurement talk only through events and jobs; the app layer composes status chips.
- A request created for someone who lost the right: the job runs on their behalf with current permissions and writes nothing.
- History drifting from audit: both written by the same call in one transaction, enforced by a test.

## Decided

Fixed four stages as columns; dnd-kit (ADR-032); direct uploads (ADR-022, ADR-047); in-app notifications in the transaction (ADR-053); payment milestones in M6 (ADR-037). **Proposed ADR-058:** no `board_column`; one assignee plus a department per task; `project_event` as history readable with `projects.read`; no `purchase_order` and no approval step in M4; an explicit "Order through procurement" step and event; `notifyUsers` and `listStaff`; the pinned dnd-kit packages after approval.

## Questions for Max (default in brackets)

1. May the three dnd-kit packages be added? (Yes; until then moves go through the "Move to…" menu.)
2. Fixed four stages, or own columns per project? (Fixed four.)
3. One person per task, or several? (One person and/or one department.)
4. Does every approved spare part go to procurement? (A switch on approval, on by default; untick parts in stock.)
5. Must management approve a purchase request before ordering? (No; every step is audited.)
6. Prices or supplier invoices on requests in M4? (No; costs come with M8.)
7. Who sees projects? (All office staff and installation; technicians do not.)
8. Email or Telegram for assignments, due-date reminders? (Bell only; Telegram in M5; overdue tasks highlighted in My tasks.)
9. Project payment milestones? (M6 with sales contracts, ADR-037; not in M4.)
