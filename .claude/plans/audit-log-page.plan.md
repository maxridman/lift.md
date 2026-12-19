# Plan: Administration > Audit (one place for the audit log)

Status: confirmed by Max 2026-12-19 (decision card "Что построить для раздела «Audit and Logs»?", option "Страница Audit в Administration"). Amends [ADR-067](../../docs/DECISIONS.md#adr-067) (Administration menu gets a sixth link).

## Ask (Max, 2026-12-19)

A bell notice said "Someone downloaded the database backup of 2026-12-19. Open Audit to see who." Max: "Где находится аудит?" and asked for a topic "Audit and Logs".

## Today (checked on `main` c84ea6b)

- Every business change writes `audit.audit_log` (append-only, docs/SECURITY.md section 6).
- The log is only visible as the History card on five entity pages (user, client, contract, elevator, bank transaction), through `history()` (`audit.read`).
- There is no page that lists the whole log, so rows on any other entity (for example `backup_dump`) are visible nowhere, and the notice's "Open Audit" points at nothing.
- Server logs live in Railway only (out of scope: Max chose the audit page alone).

## Scope

1. **Service** `searchAudit(ctx, input, db)` in the audit module: `authorize(ctx, "audit.read")` first; Zod input: person (`actorId` uuid, or `system`), module (first segment of `action`, from a fixed list), period (Chisinau days, from/to), search text (entity id or reason, ILIKE with escaped wildcards), `cursor`, `limit` (25 to 200). Newest first by `id` (keyset cursor on the primary key). Rows on payroll entities or `payroll.*` actions only with `payroll.read` (as `history()`, ADR-061). Returns action, entity type, entity id, actor, on-behalf-of, reason, time. Never `before`/`after`, IP or user agent (same as the History card).
2. **People filter options** `auditActors(ctx, db)`: distinct actor ids in the log (`audit.read`), named through identity `userNames`.
3. **Page** `/admin/audit` (Administration > Audit, permission `audit.read`; 404 without it): `DataTable` with columns When, Who, Action (existing `audit.actions.*` labels, raw code otherwise), Object (entity type label; a link for user, client, contract, elevator, project, bank transaction, task, tender), Note (reason). `FilterBar` with search, Person, Module and Period; URL state, so a filtered view is a link. Loading, empty and error states from `@/ui`; phone cards.
4. **Notice link**: the "Backup Downloaded" bell (and its Telegram copy) opens `/admin/audit?f.module=backups` instead of `/admin/backups`.
5. **Docs**: SECURITY.md section 6 (who sees the page), FRONTEND-ARCHITECTURE routes, ADR-067 amendment (6 links), ROADMAP criteria, PROGRESS row.

## Not in scope

Technical/server logs, export to Excel, showing before/after values, a link from each History card to the page (follow-up if wanted).

## Steps (test-first)

1. Integration test `tests/integration/audit-search.test.ts` (RED): filters, paging, payroll hidden without `payroll.read`, refused without `audit.read`, wildcards literal.
2. Service and query (GREEN), export from `@/modules/audit`.
3. Component test for `AuditScreen` (rows, labels, links, empty state), then the screen and the page; menu item; i18n ro/ru/en.
4. Notice href and its unit test.
5. Reviews: `typescript-reviewer`, `security-reviewer` (permissions, data shown), `database-reviewer` (query, no migration expected).
6. Checks: lint, format, typecheck, i18n, sql:check, unit, audit integration tests, build.

## Acceptance criteria

1. A Global Admin opens Administration > Audit and sees the newest entries first, 50 a page (integration and component tests).
2. Filters by person, module and period narrow the list; the URL keeps them (integration test).
3. A user without `audit.read` gets 404 and no menu link; payroll entries appear only with `payroll.read` (integration test).
4. The "Backup Downloaded" notice opens the Audit page filtered to backups, showing who downloaded (unit test and Max's live check).
5. lint, format, typecheck, i18n, sql:check, unit, integration and build pass in CI.
