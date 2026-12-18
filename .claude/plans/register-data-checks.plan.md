# Plan: "Data to check" page for the accountant

Status: proposed 2026-12-18, awaiting Max's confirmation. Thread "Load real clients and elevators into CRM".

## Why

Max wants the accountant to fix the open questions about the real register (duplicates, missing numbers, missing addresses) in a web page instead of an Excel file. The data is real client data, so it stays inside crm.lift.md behind sign-in, not on a separate public page.

## What

1. **Load the real register first.** Max uploads `real-register-import-v2.xlsx` (project files, never Git) via Register > Import. The accountant gets a user with the Accounting role.
2. **Optional import sheet "Verificari".** Columns: `entity` (client, building, elevator, contract), `external_ref`, `question`, `default_taken`. The import template, header mapping and `planImport` learn the sheet; each row becomes one open check linked to the entity found by its `external_ref`. A row whose ref is unknown (for example, a 1C counterparty without an act) is kept with no link. The converter writes the 111 questions into this sheet (v3 file).
3. **Table `register.data_check`** (new migration): id, entity_type, entity_id (nullable), question, default_taken, status (open, resolved), resolved_by, resolved_at, resolution_note, created_at. Owned by `register/db`. Every change writes an audit row.
4. **Page Register > Data to check** (`/register/checks`): the existing list table and filter bar (status, entity type, search). Each row shows the question and what was assumed, links to the existing client, building, elevator or contract page where the accountant edits with the existing forms, and has a "Resolved" button with an optional note. A counter of open checks sits on the Register menu entry.
5. **Permissions:** `register.check.read` and `register.check.resolve`, granted to Accounting, Admin and Head of Servicing. Global Admin has all.

## Not in scope

No new dependency. No change to billing. No public or anonymous page. Fixing the data itself uses the forms that exist today.

## Tests

Unit: template and plan for the new sheet. Integration (real Postgres): import creates checks, resolve writes audit, permission refusals. Component: list states (loading, empty, error). e2e: accountant resolves a check. i18n ro, ru, en. Docs: DATABASE, API, SECURITY, FRONTEND-ARCHITECTURE, PROGRESS.

## Size

About one working session: one migration, one service, one page, template change, tests, docs, one PR.
