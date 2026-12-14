# CRM revision 1 (Max's 10 remarks, 2026-12-14)

Status: confirmed by Max 2026-12-14 14:35 UTC ("Approve all five" on the five rules below); building.
Source: Max's `revise_1.docx` (10 numbered remarks with screenshots), sent 2026-12-14.
Next free numbers after PR A: ADR-075, migration 0075 (PR A took 0074 after PR #102 took 0072-0073; check `main` again before each PR).

## What already exists (checked in code on `main` 229802c)

- Contracts already have a kind: `servicing`, `installation`, `supply` (`register.contract.kind`). Clients have no type of their own.
- `DataTable` already supports sortable columns (`sortable: true`) and a row link (`rowHref`), but the link sits only on the first cell.
- `LabelPicture` (the sticker preview) exists in `@/ui` but the elevator's QR sticker card does not show it.
- The map has a locality filter but does not move the map to it. There is no share link.
- A confirmed stop already leaves billing pro rata: fee x billable days / days in month (`pro_rata_calendar_days`, the default policy). That equals Max's formula (fee - fee / days x stopped days), rounded once at the end. So remark 8's formula is already the rule; what is missing is showing it and a separate "exclude from billing" choice.
- Approving a part requires a unit price (DB check `spare_part_approved_ck`), and "Order Through Procurement" creates a purchase request with no responsible person, photo or link.
- Maintenance Queries: one card per lift per day (PR #100), but each suggestion still has its own Confirm and Reject.
- Billing generation can already take a list of contracts; the Billing Months table has no checkboxes.
- Receivables are computed only from approved statements minus payments; there is no manual receivable and no type. A payment is allocated to statements only.

## Business rules to confirm with Max

1. **[confirm] Client type is derived from contracts.** A client with a maintenance (`servicing`) contract shows in the Maintenance tab, with an installation contract in the Installation tab, both if both; an All tab keeps clients without contracts. No new client field. Alternative: a manual type field on the client.
2. **[confirm] Parts approval has no price.** Approve = create a purchase request with item name, quantity, the Telegram photo, optional extra files or a URL, and a responsible person. A billable part still needs a price before it goes on a statement: the accountant adds it later on the part (Parts list, "Price needed"), and an unpriced billable part in the month is a close warning. Alternative: parts are never billed automatically; the accountant adds manual lines.
3. **[confirm] "Exclude from billing" is a separate choice per stop.** Each tile in Stops To Confirm and Stopped Now gets a Yes/No switch for the Head of Servicing. Default for a new stop: Yes (excluded), as today. It can change until the month's statement is approved; after that a change needs a correction, as for any approved statement. Only stops marked Yes reduce the fee.
4. **[confirm] One "Resolved" button per query card.** The card gathers all media, voice notes and texts for that lift and visit; what the reports say shows as status chips (Stopped, Part needed, Back in service, Note). Resolved applies all of them at once (stop, part request, back in service, log entry) and closes the card. A wrong chip can be removed with a small x before pressing Resolved.
5. **[confirm] Receivable and payment types.** One managed list, seeded with Maintenance, Installation, Project Contract, Office, Other; the Accountant and Global Admin can add or rename types (new permission `billing.receivable_type.manage`). Statements get their type from the contract kind (servicing = Maintenance, installation = Installation, project milestone = Project Contract). A manual receivable has client, type, contract (required for Maintenance, Installation and Project Contract), amount, issue date, due date and description. Recording a payment asks "Against" (type, then contract or receivable); money not allocated stays as the client's credit of that type.

## Pull requests

**PR A, lists and map (no business rule change except 1):**
- Remark 1: Clients tabs All, Maintenance, Installation (derived, rule 1).
- Remark 3: Elevators filters Agreement type (Maintenance, Installation) and Equipment type (Elevator, Travelator, Escalator, Other; new enum value `travelator`; passenger and freight elevators group as Elevator, lifting platform as Other). Every column sortable by clicking its header. Whole row is the link, blue accent on hover, in `DataTable` so every list gets it; keyboard focus stays on the real link.
- Remark 4: sticker preview (`LabelPicture`) in the QR sticker card.
- Remark 5: picking a locality zooms the map to its pins; "Share" on the Location card copies a Google Maps link (`https://www.google.com/maps?q=<lat>,<lng>`), no API key, nothing sent to Google by us.
- Remark 8, UI part: checkboxes on Billing Months to generate statements for chosen clients only; idle days and the affected amount in blue bold when a lift lost billable days.

**PR B, servicing (rules 2, 3, 4):**
- Remark 6: `billing_excluded` on `servicing.idle_period` (migration), switch on each stop tile, billing reads only excluded stops; audit row on each change.
- Remark 2: approve without price -> purchase request with responsible person (`procurement.purchase_request.assignee_id`), quantity, media from the Telegram report, optional upload or URL; "Price needed" for billable parts; close warning.
- Remark 7: aggregated query card with status chips and a single Resolved button.

**PR C, finance (rule 5):**
- Remark 9: receivable types table and screen; "Add receivable" drawer; period calendar (from and to) on Receivables; type column and filter.
- Remark 10: "Against" on Record payment and bank review; allocation to a statement or a manual receivable.

## Acceptance criteria (added to ROADMAP under "CRM revision 1")

1. Clients tabs show the right clients for the demo data (component and integration test).
2. Elevators: both filters work, every column sorts, a click anywhere on a row opens the lift (e2e).
3. Sticker preview visible on the elevator page; locality pick zooms; Share copies a valid Google Maps URL (component tests).
4. Billing: golden test for a 30-day month with 6 excluded days (fee 1,500.00 lei -> 1,200.00 lei); a stop marked "not excluded" leaves the fee whole (engine and integration tests); generation for 2 ticked clients creates only their statements.
5. Parts: approve without price creates a purchase request with responsible person and media; unpriced billable part gives a close warning (integration tests).
6. Queries: Resolved applies every chip in one transaction with audit rows (integration test).
7. Receivables: add, list by period and type; payment against a manual receivable lowers it (integration tests); RBAC tests for the new permission.
8. All gates in `.claude/rules/quality-gates.md` pass on each PR (lint, format, typecheck, i18n, sql check, unit, integration, build, e2e as relevant); code, security (money, files) and database reviews recorded in the PR and PROGRESS.

## Docs per PR

DATABASE (idle_period, purchase request, receivable tables), API, SECURITY (new permission), UI-COMPONENTS (`DataTable` row link), DECISIONS (ADR-074 for rules 2 to 5), ROADMAP, PROGRESS.

## Risks

- PR #102 (field photo and voice) touches servicing; rebase PR B after it merges.
- Changing the parts price rule touches an approved-statement path; corrections stay the only way to change an approved month.
- Whole-row links must not break buttons inside rows (row actions keep their own click).
