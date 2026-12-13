# M6 · Sales pipeline and contracts

Status: **posted to Max on 2026-12-13 and being built** under his instruction "Skip m5 and move up to m8 incl" (M5 deferred; build M6 to M8 without waiting; post each plan as it starts). Plan questions use their defaults until Max answers. No new dependencies.

- **Branch:** `claude/m6-sales` off `claude/project-thread-uvz78f` (M0 to M4 merged). PRs go to that branch, one every 2 phases.
- **Sources:**
  - [ROADMAP M6](../../docs/ROADMAP.md#m6-sales-pipeline-and-contracts): scope, deliverables and acceptance criteria (the contract).
  - PRD: Sales, Lawyer and Administration personas; 10+ prospects a month, each needing a vendor specification; the sales-to-legal handoff is manual today.
  - ARCHITECTURE: 4.1 rules, 4.2 `sales` row, 3.5 jobs, 3.6 event registry.
  - DATABASE: section 3 `register.contract` (`kind` already allows `installation` and `supply`), section 6 Projects (`project.sales_contract_id`, no FK yet), section 8 `sales` outline row.
  - ADR-037 (project payment milestones are decided by the administration manager; residential VAT exempt, commercial plus VAT), ADR-049 (VAT per line), ADR-052 (PDF through Gotenberg in the worker), ADR-053 (notifications in the caller's transaction), ADR-058 (`project_event` history pattern).

## What M0 to M4 already give us (not rebuilt)

- **Kernel and worker:** `authorize`, `runAction` with idempotency, problem+json, outbox `emit`, deterministic job ids, `processed_event`, jobs on someone's behalf (the `procurement.from-spare-part` pattern).
- **Register:** `createClient` (sales holds `register.client.write`), `createContract` (legal holds `register.contract.write`), `describeBuildings`, client and building pickers.
- **Projects:** `createProject`, `createTask` with `department_role`, department bell, `project_event` history, `KanbanBoard` with drag and a "Move to…" menu.
- **Billing:** dated `vat_rule` per building type and line kind; the Gotenberg `PdfRenderer` via documents.
- **Files:** direct uploads, `UPLOAD_PURPOSES`, `FileAccess`, `FileUploader`, `FileList`.
- **Notifications:** `notifyUsers`, `notifyPermissionHolders`.
- **UI:** `KanbanBoard`, `SchemaFormDrawer` (with the `rows` kind for line items), `DataTable`, `FilterBar`, `Tabs`, `Timeline`, `StatusBadge`, `ConfirmDialog`, `DescriptionList`, `SearchableSelect`, `DateInput`.

## Scope

**In scope:**
- `sales` module: opportunities on a sales board (a lead is an opportunity in the first column).
- Vendor specification requests with the specification attached as a file.
- Offers with frozen versions and lines; prices in bani with VAT per building type.
- Submit for approval; the administration manager approves (setting payment milestones) or returns the offer.
- An approved offer creates, through events, a project linked to the sales contract and a "Register Contract" task for the Legal department.
- Legal registers the contract, which creates a `register.contract` (kind `installation` or `supply`) in the same transaction.
- Milestone payments listed for accounting, due on signing, on a project stage or on a date.
- Offer PDF in ro and ru, opportunity history, screens in ro/ru/en, demo data.

**Out of scope:** statements or invoices from milestones (M8; a nullable `statement_id` hook only); email to clients or vendors; e-signature (MSign, M8); leads report (M7); client portal; CRM imports; currencies other than MDL.

## Docs and code that disagree (fixed in the phase named)

1. **`lead` table (1):** one `opportunity` with stage `lead` instead of separate `lead` and `opportunity` tables.
2. **`offer_approval` (4):** one decision per frozen version, so the decision columns live on `offer`.
3. **`sales_contract.milestones jsonb` (4):** becomes table `contract_milestone` (accounting lists it; M8 links statements to it).
4. **`sales.contract.signed.v1` consumed by register (7):** `registerContract` calls `register.createContract` in its own transaction; the event becomes `sales.contract.registered.v1`, consumed by projects and sales.
5. **SALES → PROJ (6):** projects consumes `sales.offer.approved.v1`; sales gets VAT through a port (billing will read sales in M8, so no import cycle).
6. **Notification templates (2):** `notification_template_ck` is a pattern; templates are listed in code; no template migration.
7. **`0035` (1):** the M4 plan's `0035_notifications_m4_templates` was never created; M6 starts at `0035`.
8. **Installation contracts would bill monthly (7):** `register.attachElevatorToContract` accepts any kind; register refuses units on non-`servicing` contracts (`contract_kind`).
9. **VAT line kinds (4):** `vat_rule.line_kind` gains `project_work` (`0036`).
10. **Projects event payloads (6):** `projects.project.created.v1` and `projects.stage.completed.v1` gain an optional `salesContractId` (additive).
11. **SECURITY section 2 (1):** `sales.*` filled in.
12. **Service signature:** code uses `fn(db, ctx, input, deps)`; M6 follows the code.

## Data model (migrations `0035_sales_foundation`, `0036_billing_project_work_vat`, `0037_projects_sales_link`)

| Table | Key columns | Guards |
|---|---|---|
| `sales.opportunity` | number `OP-NNNN`, title, stage `lead \| qualified \| specification \| offer \| won \| lost`, position, prospect name/phone/email, source, client_id, building_id, owner_id, estimated_bani, lost_reason, version | `qualified` and later need client and building (building of that client); `won` only through approval; `lost` needs a reason; dense positions per column |
| `sales.vendor_spec_request` | opportunity_id, vendor_name, requirements ≤ 5000, needed_by, status `requested \| received \| cancelled`, received_at/by, requested_by | `received` needs at least one file; final states fixed |
| `sales.sales_file` | file_id PK, opportunity_id, spec_request_id, purpose `spec \| contract_scan \| other` | one owner per file |
| `sales.offer` | opportunity_id, number `OF-NNNN`, version, status `draft \| submitted \| approved \| returned \| superseded`, spec_request_id, building_type snapshot, valid_until, notes, net/vat/gross_bani, submitted_*, decided_*, decision_note, pdf_file_id | UNIQUE (opportunity_id, version); one live (draft or submitted) per opportunity; non-draft immutable (trigger); totals equal line sums |
| `sales.offer_line` | offer_id, position, description, quantity `numeric(12,3)`, unit, unit_price_bani, net_bani, vat_rate_bp, vat_bani, vat_treatment | frozen with the offer |
| `sales.sales_contract` | offer_id UNIQUE, opportunity_id, client_id, building_id, status `awaiting_registration \| registered \| cancelled`, register_contract_id, project_id, registered_*, total_gross_bani | `registered` sets register_contract_id once |
| `sales.contract_milestone` | contract_id, position, label, amount_bani > 0, due_kind `signing \| stage \| date`, due_stage, due_on, due_at, statement_id (FK in M8), version | sum equals contract total; changes only before `due_at`, with `sales.milestone.write` and a reason |
| `sales.opportunity_event` | as `projects.project_event` | append-only |

Built: `0035` holds `opportunity`, `opportunity_event`, `vendor_spec_request` and `sales_file` (phases 1-2); the offer, contract and milestone tables move to `0036` with the VAT line kind (phase 4). `0036` extends `vat_rule_line_kind_ck` with `project_work` and seeds residential exempt and commercial 20 % from 2026-01-01 (`ON CONFLICT DO NOTHING`; editable data). `0037` adds FK `projects.project.sales_contract_id → sales.sales_contract` with a partial UNIQUE index.

## Permissions

| Code | Allows | Default roles |
|---|---|---|
| `sales.read` | board, opportunities, specifications, offers, history, files | sales, legal, management, admin |
| `sales.write` | leads, moves, specification requests and files, drafting and submitting offers | sales, management, admin |
| `sales.offer.approve` (sensitive) | approve or return an offer, set milestones | management |
| `sales.contract.read` | sales contracts and milestones | sales, legal, accounting, management, admin |
| `sales.contract.register` | register a contract (also needs `register.contract.write`) | legal |
| `sales.milestone.write` (sensitive) | change milestones before they are due | management |

## Jobs and events

| Job | Trigger | Does |
|---|---|---|
| `sales.offer.render-pdf` | `sales.offer.submitted.v1` | renders the frozen version in the client's document language, sets `pdf_file_id` once |
| `projects.from-offer` | `sales.offer.approved.v1` | on the approver's behalf (needs `projects.manage`, else audited skip and a bell): project with `sales_contract_id` plus "Register Contract" task for Legal; once per event |
| `sales.link-project` | `projects.project.created.v1` with `salesContractId` | sets `sales_contract.project_id`; history |
| `projects.contract-registered` | `sales.contract.registered.v1` | project history; marks the legal task done |
| `sales.milestones-due` | `sales.contract.registered.v1`, `projects.stage.completed.v1` | sets `due_at` on signing/stage milestones; bell to `billing.read` holders; date milestones due by date at read time |

## Phases

| # | What | Exit check | Notes |
|---|---|---|---|
| 1 | **Sales foundation:** `0035`, permissions, module skeleton, pure `engine/pipeline.ts`, `createLead`, `updateOpportunity`, `qualifyOpportunity`, `moveOpportunity`, `markLost`, `reopenOpportunity`, `getBoard`, history. | guards (won only by approval, qualified needs client+building of that client), dense positions, history, coverage | Acceptance 1 (service) |
| 2 | **Specifications and files:** `requestSpec`, `cancelSpec`, `attachSalesFiles`, `receiveSpec`; purpose `sales.files`; bells. | received needs a verified upload; final states locked | Acceptance 2 |
| 3 | **Sales UI:** `/sales` board and list, `/sales/opportunities/[id]` tabs, drawers, nav group Sales. | e2e ro/ru lead → spec received; keyboard move; axe | Demo checkpoint 1 |
| 4 | **Offers and approval (service):** `0036`, `VatPolicy` port, pure `engine/offer.ts` and `engine/milestones.ts`, draft/version/submit/approve/return. | golden VAT cases, property tests, immutability, one contract on double approve, 90 % engine lines | |
| 5 | **Offer editor and PDF:** offer drawer with rows and live totals, versions, `/sales/approvals`, PDF job. | component tests, PDF unit test, e2e draft → return → v2 → approve | |
| 6 | **Handoff to projects and legal:** `0037`, jobs `projects.from-offer`, `sales.link-project`, cross links. | one project and one Legal task per approval (replay-safe); approver without rights → audited skip | Acceptance 3 |
| 7 | **Contract registration and milestones:** `registerContract` via `register.createContract`; non-servicing contracts refuse units; `updateMilestones`; due jobs; `/sales/contracts`, `/billing/milestones`, milestones card on the register contract page. | taken number 409; not billed monthly; stage completion marks due once | Acceptance 4 |
| 8 | **Demo data and hardening:** `scripts/seed/demo-sales.ts`, reviews, docs, PROGRESS, ROADMAP. | CI green, idempotent seed | Demo checkpoint 2 |

PRs: A = 1-2, B = 3-4, C = 5-6, D = 7-8. Each phase is test-first; every mutation audited in the same transaction; database review on 1, 4, 6; security review on 2, 4, 6, 7.

## Risks

- Double approval or replayed event: UNIQUE `offer_id`, partial UNIQUE `project.sales_contract_id`, `processed_event`.
- Totals drifting from lines: one pure engine plus a trigger check.
- VAT for project work unconfirmed: seeded as editable data; versions snapshot their rate.
- Installation contracts entering monthly billing: register refuses units on non-servicing contracts; tested with month generation.

## Decided (proposed ADR-059)

No `lead` or `offer_approval` tables; milestones as a table with an M8 hook; registration writes `register.contract` synchronously via register's public API; `VatPolicy` port and `project_work` VAT line kind; `sales.contract.registered.v1` replaces `signed`; register refuses units on non-servicing contracts.

## Questions for Max (default in brackets)

1. Does administration approval mean the client agreed, or is client acceptance separate? (Approval is the go-ahead; sales submits once the client agrees.)
2. Vendor specification before every offer? (Yes, at least one received.)
3. Who asks the vendor? (Sales, outside the platform; the platform records the request and file.)
4. Board columns? (Lead, Qualified, Specification, Offer, Won, Lost.)
5. Who sets payment milestones, and when? (Administration manager at approval; later changes by management with a reason, before due.)
6. VAT on installation work? (Residential exempt, commercial 20 %, editable data; accountant confirms, OQ-03.)
7. Who sees sales? (Sales, Legal, management, admin; accounting sees contracts and milestones only.)
8. Offer PDF language and validity? (Client's document language, ro or ru; 30 days, editable.)
9. Contract kind at registration? (Legal chooses Installation or Supply; Installation by default.)
10. Turn a due milestone into an invoice now? (No; M8.)
