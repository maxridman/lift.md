# API

*Owner of: internal server-action contracts, the `/api/v1` HTTP contract, the error format and webhooks. How requests are authenticated and which permission each call needs is defined here per endpoint; the role and permission model itself is in [SECURITY.md](SECURITY.md). Integration ports (e-Factura, BankFeed) are internal contracts and live in [ARCHITECTURE.md](ARCHITECTURE.md) section 7. Status: designed, not yet implemented.*

## Authentication and authorization at the edge

| Caller | Authenticates with | Notes |
|---|---|---|
| Staff browser or webview | Better Auth session cookie (`__Secure-`, `HttpOnly`, `SameSite=Lax`) | Same origin only; mutating requests with a foreign `Origin` are rejected |
| Service account (M3+, for example 1C export) | `Authorization: Bearer <api key>`, key stored hashed | Explicit grants only, no role defaults |
| Telegram (M5) | `X-Telegram-Bot-Api-Secret-Token` header | Webhook only, see section 4 |
| Anonymous | none | Only `/api/v1/health` (no details), `/e/{token}` (redirects to login), `/api/auth/*` |

Rate-limit classes (defined in [SECURITY.md](SECURITY.md) section 7): `session` for everything authenticated, `anonymous` for `/api/v1/health` and `/api/auth/*`, `qr` for `/e/*`, `webhook` for `/api/telegram/webhook`. Built in M1 phase 9: `session` for every `/api/v1` route (one in-memory bucket per user in `createApiRoute`, 429 `rate_limited` with `Retry-After`), plus a `search` bucket of 30 a minute per user for `searchRegisterAction`; other server actions are not limited yet (phase 12).

**Mutations through `/api/v1`** ([ADR-016](DECISIONS.md#adr-016)): the UI mutates through server actions. The few `POST` routes below exist for clients that need plain HTTP: direct uploads (`/uploads`), the mobile page's offline retry queue (`/log-entries`), file imports, and future integration clients (`/payments`). They call the same service functions as the actions.

Every handler and server action resolves an `ActorContext` and the service it calls runs `authorize(ctx, permission)` first. The permission named in the tables below is the one the service checks. A caller without it gets `403 forbidden`; a caller asking for an id it may not see gets `404 not_found`, so existence is never revealed.

## 1. Server actions (internal)

Each action lives in `modules/<m>/actions.ts`, parses input with a Zod schema exported from the module, and returns:

```ts
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; problem: Problem };        // same shape as RFC 9457 body (section 3)
```

MVP actions (permission in brackets):

| Module | Action | Permission |
|---|---|---|
| identity | `createUserAction`, `updateUserAction`, `setUserRoleAction`, `setPermissionOverrideAction` (grant or revoke, optional reason, optional last day), `removePermissionOverrideAction`, `deactivateUserAction`, `reactivateUserAction`, `resendSetPasswordLinkAction` (built M1 phase 6, `modules/identity/actions.ts`; problem codes `email_taken`, `phone_taken`, `last_admin`, `self_change`, `user_deactivated`, `password_already_set`, field `expiry_in_past`); `resetUserTwoFactor` returns with 2FA | `identity.user.manage` |
| identity | `createRoleAction` (names ro/ru/en, sign-in class, permissions; returns the new code), `updateRoleAction` (names for custom roles only), `deleteRoleAction` (built M1, ADR-045, `modules/identity/actions.ts`; problem codes `role_locked`, `role_builtin`, `role_in_use`, `self_change`, `last_admin`). `createUserAction` and `setUserRoleAction` take any role code and answer `unknown_role` on the `role` field for one that does not exist | `identity.role.manage` |
| identity | `setShellPreferencesAction`, `setThemePreferenceAction`, `setTablePreferencesAction`, `saveViewAction`, `deleteViewAction`, `setOwnLocaleAction` (built M1 phase 7, `modules/identity/preference-actions.ts`; the signed-in user's own rows only, no user id in the input; problem codes `too_many_views` (20 per table), `too_many_preferences` (200 table and view rows per user)) | `identity.self.manage` |
| register | `createClient` and `updateClient` (return `warnings: ["idno_check_digit"]` when the IDNO check digit doesn't match, OQ-07), `archiveClient` (reason; refused with `has_active_contracts`), `addBankAccount`, `setPrimaryBankAccount`, `archiveBankAccount`, `addContact`, `updateContact`, `archiveContact` (services built M1 phase 8; server actions with the UI in phase 9; problem codes `idno_taken`, `iban_taken`, `external_ref_taken`, `already_archived`, `client_archived`, `primary_iban_conflict`, field errors `errors.idno`, `errors.iban`, `errors.bic`) | `register.client.write` |
| register | `createBuilding`, `updateBuilding`, `setBuildingType` (reason; `unchanged`) | `register.building.write`, `register.building.set_type` |
| register | `createElevator` (returns the `L-000123` code), `updateElevator` | `register.elevator.write` |
| register | `createContract`, `updateContract` (number, signing date, payment terms, idle policy), `attachElevatorToContract`, `endCoverage`, `cancelContractUnitEntry`, `terminateContract`; `setMonthlyFee` (from a month, integer bani) needs `register.fee.write`; since M2 phase 1 its action lives in `app/[locale]/(app)/register/contracts/[id]/actions.ts` (it needs billing's period lock), is idempotent, and is refused with `period_locked` (409) when that month or a later one is closed. Problem codes `number_taken`, `coverage_overlap`, `contract_terminated`, `already_terminated`, `elevator_decommissioned`, `fees_after_end`, `fee_overlap`; field errors `outside_contract`, `outside_coverage`, `before_start`, `after_end` | `register.contract.write`, `register.fee.write` |
| register | `uploadImportAction` (FormData `file`, XLSX up to 10 MB, 10 uploads a minute per user; stores the file, creates a `queued` batch and emits `register.import.requested.v1` for the worker's dry run) and `commitImportAction` (`{batchId}`; refused with `import_not_ready` or `import_has_errors`; the worker commits on the user's behalf). Built M1 phase 10 in `app/[locale]/(app)/register/import/actions.ts` (the upload needs the storage adapter from the composition root). Problem codes `file_too_large` (413), `file_type_not_allowed` (415), `file_empty`, `file_archive_unsafe` (422), `rate_limited` (429) | `register.import` |
| bank | `createBankAccountAction`, `archiveBankAccountAction` (own accounts; problem codes `bank_account_exists`, `already_archived`; built M3 phase 1, `app/[locale]/(app)/bank/actions.ts`) | `bank.settings.write` |
| bank | `archiveExpenseRuleAction` (`{id}`; archives a remembered counterparty rule, 404 if not active; M3 phase 8); query `listExpenseRules` needs `bank.read` | `bank.settings.write` |
| bank | `uploadBankStatementAction` (FormData `file`, FinComBank XML up to 5 MB, 10 uploads a minute per user; refused with `duplicate_file` when the same bytes were imported or are being imported; stores the file, creates a `queued` import and emits `bank.import.requested.v1`) and `commitBankImportAction` (`{importId}`; `import_not_ready` unless the check passed; the worker commits on the user's behalf). Queries `listBankImports`, `getBankImport` (with the preview) need `bank.read`. Built M3 phase 4. Import failure codes: `unknown_bank_account`, `bank_account_archived`, the parser's `unsupported_format`, `statement_too_large`, `statement_empty`, `statement_invalid` (with row and field), `statement_mixed_accounts`, `statement_duplicate_line`, and `user_inactive`, `forbidden`, `ingest_failed`, `commit_failed` | `bank.import` |
| bank | Server actions (M3 phase 7, `app/[locale]/(app)/bank/actions.ts`): `confirmSuggestionAction`, `rejectSuggestionAction`, `matchManuallyAction`, `assignCategoryAction`, `reverseMatchAction`; queries `listBankTransactions` (`{tab}`) and `getBankTransaction` (`{id}`) need `bank.read`. Services (M3 phase 6): `confirmSuggestion` and `rejectSuggestion` (`{suggestionId}`), `matchManually` (`{transactionId, clientId, allocate: "oldest" \| "none" \| [{statementId, amountBani}]}`), `reverseMatch` (`{transactionId, reason}`), `assignCategory` (`{transactionId, categoryId, remember}`; `remember` also needs `bank.settings.write`). A client decision also needs `billing.payment.write`, a category `bank.expense.assign`. Problem codes `already_matched`, `suggestion_closed`, `not_matched`, `not_a_credit`, `category_not_applicable`, `category_archived`, `nothing_to_remember`; billing `voidPayment` gives `bank_payment` for a payment from a bank line | `bank.match`
| projects | Services (M4 phase 1, ADR-058): `createProject` (`{title, clientId, buildingId, managerId?, plannedStart?, plannedEnd?, description?}`), `updateProject` (`{id, version, ...}`), `advanceStage` and `stepBackStage` (`{id, from, reason}` for back), `setProjectStatus` (`{id, status: active \| on_hold \| cancelled, reason}`; reason needed to cancel); queries `listProjects` (filters include `overdueOn`, M7: active or on-hold projects with an open task due before that day), `getProject`, `listProjectHistory` need `projects.read`. M7 phase 6 also added `servicing.listOngoingIdlePeriods({today})`, bank `listTransactions` `category` and `month`, and procurement `listRequests` `expectedBefore`. Problem codes `building_not_of_client`, `client_archived`, `manager_no_access`, `stage_changed`, `project_not_active`, `no_previous_stage`, `status_unchanged`, `status_not_allowed`, `stale_project` | `projects.manage` |
| procurement | Services (M4 phase 5, ADR-058): suppliers `createSupplier`, `updateSupplier` (`{id, version, ...}`), `archiveSupplier` with `procurement.manage`, `listSuppliers`, `getSupplier` (`procurement.read`); requests `createRequest` (`{origin: manual \| project_stage, projectId?, stage?, note?, neededBy?, lines: [{name, code?, quantity, unit}] 1..50}`, `procurement.request.create`; a project stage also needs `projects.read` and an open project), `markOrdered` (`{id, version, supplierId?, orderReference?, expectedOn?}`), `receiveLines` (`{id, version, lines: [{lineId, quantity}]}`), `cancelRequest` (`{id, version, reason}`; the requester may withdraw their own new request) with `procurement.manage`; `listRequests`, `getRequest` (`procurement.read`). Quantities are text with up to 3 decimals. Problem codes `supplier_idno_taken`, `stale_supplier`, `supplier_archived`, `already_archived`, `stale_request`, `request_not_new`, `unknown_supplier`, `not_ordered`, `over_receipt`, `unknown_line`, `nothing_received`, `request_not_cancellable`, `project_not_active`, `part_already_requested` | `procurement.*` |
| projects (tasks) | Services (M4 phase 2): `createTask` (`{projectId, stage, title, description?, assigneeId?, departmentRole?, dueOn?}`), `updateTask` (`{id, version, title, description?, dueOn?}`), `assignTask` (`{id, version, assigneeId?, departmentRole?}`) with `projects.task.write`; `moveTask` (`{id, stage, position}`, past the end means last), `setTaskStatus` (`{id, status: open \| done \| cancelled}`; cancelled needs `projects.task.write`), `commentTask`, `hideTaskComment` (author or `projects.task.write`), `attachProjectFiles` (`{projectId, taskId?, fileIds}`; project-level files need `projects.task.write` or `projects.manage`) with `projects.task.work` on one's own or department's task; queries `getBoard`, `getTask`, `listProjectFiles` (`projects.read`), `listMyTasks` (`projects.task.work`, at most 200). Register query `describeBuildings` (`register.read`; `{ids?}` up to 2000, without ids the active buildings of active clients, as `{id, clientId, clientName, addressLine, locality}`) labels project sites (M4 phase 4). Problem codes `project_not_active`, `stale_task`, `assignee_no_access`, `unknown_role`, `status_unchanged`, `already_hidden`, `file_already_attached` | `projects.task.write` or `projects.task.work` |
| servicing | `recordIdlePeriod`, `endIdlePeriod`, `deleteIdlePeriod` | `servicing.idle.write` |
| servicing | `confirmIdlePeriod`, `rejectIdlePeriod` | `servicing.idle.confirm` |
| servicing | `recordSparePart`, `approveSparePart` | `servicing.parts.write`, `servicing.parts.approve` |
| servicing | `sendPartToProcurement` (approved part without a request; `part_not_approved`, `part_already_requested`), `linkProcurementRequest`, `unlinkProcurementRequest` (worker) | `sendPartToProcurement` needs both `servicing.parts.approve` and `procurement.request.create`; the worker ones `servicing.parts.approve` |
| servicing | `getOpenIdlePeriod`, `listReportedIdlePeriods`, `listRequestedParts` (prices only with `billing.read` or `servicing.parts.approve`), `getElevatorHistory` (with verified file summaries) | `servicing.read` |
| servicing | `addServiceLogEntry`, `editServiceLogEntry` (author, within 24 h), `deleteServiceLogEntry` | `servicing.log.write` |
| register | `issueQrTagsAction` (every serviced elevator without a live sticker; returns `{issued}`), `rotateQrTagAction` (`{elevatorId, tagId, reason}`: revokes `tagId` and issues a new one; `tagId: null` issues the first; `qr_tag_changed` if another rotation won, `elevator_decommissioned`). Built M1 phase 11 | `register.qr.manage` |
| register | `searchRegisterAction` (the shell global search: up to five clients by name, short name or IDNO and five elevators by code, address, client or serial number; fewer than two characters find nothing) | `register.read` |
| billing | `generatePeriod`, `approveVersions`, `discardDraft` | `billing.statement.generate`, `billing.statement.approve` |
| billing | `createCorrection`, `addManualLine` | `billing.statement.correct`, `billing.statement.manual_line` |
| billing | `requestEfacturaUpload`, `syncEfacturaStatus` | `billing.efactura.upload` |
| billing | `recordPayment`, `allocatePayment`, `reverseAllocation`, `voidPayment` | `billing.payment.write` |
| billing | `closePeriod`, `reopenPeriod` | `billing.period.close`, `billing.period.reopen` |
| billing | `createVatRule` | `billing.vat_rule.write` |
| billing | `approveStatementsAction` (month, optional statement ids, optional issue date; idempotent; built M2 phase 8, `app/[locale]/(app)/billing/actions.ts`; returns approved and refused statements with reasons `contract_missing`, `engine_refused`, `correction_required`, `needs_regeneration`, `inputs_changed`, `blocking_warning`; problem codes `company_profile_missing`, `period_not_ready`, `not_draft`, `period_locked`; field errors `issueDateBeforeMonth`, `issueDateTooLate`) | `billing.statement.approve` and `billing.statement.generate` |
| billing | Built M2 phase 10 ([ADR-054](DECISIONS.md#adr-054)) in `app/[locale]/(app)/billing/actions.ts`: `issueInvoicesAction` (month, optional invoice ids; returns issued, plus `toCancel` drafts to cancel by hand in e-Factura; `efactura_upload_pending`, `period_locked`) needs `billing.statement.approve`; `sendToEFacturaAction` (month, optional invoice ids; returns queued and refused with problems; `efactura_not_configured`, `invoice_not_found`, `not_sendable`) needs `billing.efactura.upload`; `markInvoicesExportedAction` (`not_exportable`) needs `billing.efactura.upload` since M2 phase 12 (ADR-056); `saveEFacturaSettingsAction` (username, password optional after the first save, endpoint; `efactura_password_required`, field error `efacturaEndpoint`) needs `admin.integrations.manage`. All idempotent. M2 phase 11 ([ADR-055](DECISIONS.md#adr-055)), with `billing.payment.write`: `recordPaymentAction` (client, received on from 2020-01-01, amount in bani, method, reference, allocate `oldest`/`none`/list; idempotent; `received_in_future`, `allocation_refused` with field codes `statement_not_open`/`over_outstanding`, `over_allocated`, `404` unknown client), `allocatePaymentAction` (idempotent; also `payment_voided`, `payment_unidentified`), `reverseAllocationAction` (optional reason; `already_reversed`), `voidPaymentAction` (reason 5 to 500; `payment_voided`). Amounts come back as strings | see each action |
| billing | `closePeriodAction` (problem codes `period_not_closable`, `already_closed`, `period_not_generated`, `not_found`), `reopenPeriodAction` (reason 5 to 500 characters; `not_closed`) (built M2 phase 9) | `billing.period.close`, `billing.period.reopen` |
| billing | `createCorrectionAction` (statement id, reason; `period_locked`, `not_approved`, `draft_exists`, `contract_not_billed`) (built M2 phase 9) | `billing.statement.correct` and `billing.statement.generate` |
| billing | `addManualChargeAction` (statement, elevator, description, quantity, unit price, reason; regenerates the month after; `elevator_not_on_contract`, `period_locked`), `removeManualChargeAction` (reason; `already_removed`) (built M2 phase 9) | `billing.statement.manual_line` and `billing.statement.generate` |
| notifications | `markNotificationsReadAction` (optional ids, at most 50; the user's own rows only) (built M2 phase 9, `modules/notifications/actions.ts`) | `identity.self.manage` |
| billing | `saveCompanyProfileAction` (built M2 phase 8; field error `errors.idno`) | `billing.vat_rule.write` |
| billing | `issueMilestoneAction` (`{milestoneId, issueDate?}`, idempotent; built M8 phase 2, [ADR-061](DECISIONS.md#adr-061)): issues once a due milestone's approved statement and approved invoice; a repeat returns the same documents with `alreadyIssued`. Problem codes `contract_not_registered`, `contract_cancelled`, `milestone_not_due`, `period_locked`, `company_profile_missing`, `building_missing`, `no_vat_rule`, `vat_changed_since_offer`, `contract_missing`, `issue_date_in_future`, `issue_date_too_old` (before the previous month). `createCorrection` and `addManualCharge` refuse a milestone statement with `milestone_statement` | `billing.statement.approve`, `billing.statement.generate` and `sales.contract.read` |
| billing | `sendDocumentsAction` (`{month, clientIds?}`, idempotent; returns counts `{queued, skipped}`) and `sendStatementDocumentsAction` (`{statementId}`, idempotent; problem codes `invoice_not_issued`, `invoice_not_sent`, `pdf_pending`, `no_address`, `company_profile_missing`) (built M8 phase 4, [ADR-061](DECISIONS.md#adr-061)): one email per live invoice to each document recipient, queued for the worker (the month's send skips invoices already emailed, `already_sent`; the statement's send is a resend; `too_many_emails` over 1000); notifications' `requestDocumentEmail` refuses `attachment_missing` and `attachments_too_large`. Reads `previewDocumentSend` (also `billing.email.send`) and `listDocumentEmails` (`billing.read`) | `billing.email.send` and `billing.read` |
| sales | `updateMilestonesAction` (`{contractId, reason, milestones: [{id, version, label, amountBani, dueOn?}]}`; built M8 phase 2): changes milestones not yet due or invoiced; problem codes `milestone_fixed`, `milestone_not_dated`, `milestone_date_past`, `milestones_total`, `stale_milestone`, `contract_cancelled`. Services `getMilestoneForBilling` and `linkMilestoneStatement` (`milestone_already_billed`, `stale_milestone`) serve billing's issue, in its transaction | `sales.milestone.write` and `sales.contract.read`; billing's calls `sales.contract.read` |

Example:

```ts
// modules/servicing/schemas.ts
export const recordIdlePeriodInput = z.object({
  elevatorId: z.uuid(),
  from: z.iso.date(),
  to: z.iso.date().nullable(),                       // return-to-service date (exclusive), null = still idle
  reason: z.enum(['breakdown','awaiting_parts','client_request','power_outage',
                  'modernisation','inspection','other']),
  affectsFee: z.boolean().default(true),
  note: z.string().max(2000).optional(),
}).refine(v => v.to === null || v.to > v.from, { path: ['to'], message: 'to_after_from' });

// modules/servicing/actions.ts
'use server';
export async function recordIdlePeriod(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(raw, recordIdlePeriodInput, (ctx, input) => servicing.recordIdlePeriod(ctx, input));
}
```

`runAction` (platform) resolves the session into `ActorContext`, maps Zod errors to `validation` problems, maps domain errors (`OverlappingIdlePeriod`, `PeriodLocked`, `Forbidden`) to problem types, logs with request id, and calls `revalidatePath` for affected routes.

## 2. HTTP route handlers (`/api/v1`)

Conventions: JSON, camelCase, money as integer bani in fields ending `Bani` (plus `currency: "MDL"` on money objects in list views), dates `YYYY-MM-DD`, instants RFC 3339 UTC. Authentication by Better Auth session cookie (same origin) or, for service accounts, `Authorization: Bearer <token>` (API keys, M3+). All mutating endpoints accept `Idempotency-Key`. Versioning: path prefix `/api/v1`; breaking changes go to `/api/v2` with the old version kept for one milestone. `/api/auth/*` belongs to Better Auth and is not versioned (route `src/app/api/auth/[...all]/route.ts`). Exposed: `sign-in/email`, `sign-in/phone-number`, `sign-out`, `get-session`, `request-password-reset`, `reset-password`; sign-up, self-service account changes, email verification and the phone OTP routes are disabled (`DISABLED_AUTH_PATHS`) and answer 404; `/api/telegram/webhook` is fixed by Telegram's contract.

| Method | Path | Purpose | Request | Response | Permission |
|---|---|---|---|---|---|
| GET | `/api/v1/health` | liveness + DB, storage, queue lag | none | `{status, db, storage, queueLagSeconds, version}` | public (no details unless authenticated) |
| GET | `/api/v1/clients` | search clients (built in M1 phase 9; keyset by legal name) | `?q&archived&cursor&limit` | `Page<ClientSummary>` (`id, legalName, shortName, idno, archived, buildingCount, elevatorCount`) | `register.read` |
| GET | `/api/v1/clients/{id}` | client detail (not built: the pages read `getClient` directly; added when a non-browser client needs it) | | `ClientDetail` (buildings, contracts) | `register.read` |
| GET | `/api/v1/elevators` | elevator list (built in M1 phase 9; keyset by internal code; `idleOn` from M2) | `?q&buildingId&clientId&status&idleOn&cursor&limit` | `Page<ElevatorSummary>` with the current contract and fee; `monthlyFeeBani` (a digit string) is null without `billing.read` or `register.fee.write` | `register.read` |
| GET | `/api/v1/idle-periods` | idle periods | `?from&to&elevatorId&status&cursor&limit` | `Page<IdlePeriod>` | `servicing.read` |
| GET | `/api/v1/billing/periods/{month}` | period status + checklist | `month=YYYY-MM` | `{month, status, checklist:{unconfirmedIdle, unitsWithoutFee, missingVatRule}, counts}` | `billing.read` |
| POST | `/api/v1/billing/periods/{month}/generate` | start generation | `{}` + `Idempotency-Key` | `202 {jobId}` | `billing.statement.generate` |
| GET | `/api/v1/billing/periods/{month}/statements` | statements of month | `?status&paymentStatus&overdue&clientId&cursor&limit` | `Page<StatementSummary>` | `billing.read` |
| GET | `/api/v1/statements/{id}` | statement + live/draft version + lines | | `StatementDetail` | `billing.read` |
| GET | `/api/v1/billing/receivables.xlsx?locale=` | receivables per client (outstanding, overdue, oldest overdue, credit) as XLSX with headers in the given locale (built M2 phase 11, session class) | | `200` xlsx attachment | `billing.export` |
| GET | `/api/v1/billing/periods/{month}/statements.xlsx?locale=` | the month's statements line by line (newest version of each: client, contract, number, status, elevator, address, line, days, quantity, prices, VAT) for the parallel-run comparison; client names only with `register.read` (built M2 phase 12, session class) | | `200` xlsx attachment, `422` bad month | `billing.export` |
| GET | `/api/v1/billing/periods/{month}/efactura.xml` | e-Factura XML of the month's issued invoices that may be exported (built M2 phase 10, session class) | | `200 application/xml` attachment, `404` when none | `billing.export` |
| GET | `/api/v1/statements/{id}/versions/{n}/pdf` | PDF download | | `302` to presigned URL (5 min) | `billing.read` |
| GET | `/api/v1/receivables` | unpaid/overdue | `?clientId&overdueOnly&cursor&limit` | `Page<Receivable>` | `billing.read` or `billing.receivables.read` (amounts and status only) |
| POST | `/api/v1/payments` | record payment | `{clientId, receivedOn, amountBani, method, reference, allocations:[{statementId, amountBani}]}` + `Idempotency-Key` | `201 Payment` | `billing.payment.write` |
| GET | `/api/v1/exports/statements.xlsx` | accountant export | `?month` | XLSX stream | `billing.export` |
| GET | `/api/v1/imports/register/template` | blank import template (Clienti, Cladiri, Ascensoare, Contracte, Unitati) | | XLSX attachment | `register.import` |
| GET | `/api/v1/imports/{id}` | batch status and summary (built M1 phase 10; the upload itself is the `uploadImportAction` server action, not a `POST` route, ADR-047) | | `{id, status, rowCount, okCount, errorCount, summary, failureCode, ...}` | `register.import` |
| GET | `/api/v1/imports/{id}/rows` | rows of a batch | `?onlyErrors&cursor&limit` (cursor `sheet:rowNo`, limit up to 200) | `Page<{sheet, rowNo, outcome, errors:[{field, code}], entityId}>`; 404 for an unknown batch | `register.import` |
| GET | `/api/v1/imports/{id}/file` | the uploaded file | | XLSX attachment (RFC 6266 file name) | `register.import` |
| GET | `/api/v1/jobs/{id}` | job progress | | `{state, progress, result?, problem?}` | owner or `admin.jobs.read` |
| GET | `/api/v1/files/{id}` | file download (built M2 phase 3) | | `302` to a 10-minute presigned GET of a verified file; images and video `inline`, PDF `attachment` (RFC 6266 name); 404 when pending, rejected, or owned by a module the actor can't read | the owning module's read permission (`fileAccess` in `src/composition`: servicing `servicing.read`, register `register.import`) |
| GET | `/e/{token}` (route handler, not JSON; built M1 phase 11) | QR scan entry | | `302` to `/{locale}/m/elevators/{id}` and a `servicing.qr_scan` row; no session: `302 /{locale}/login?next=/e/{token}`; revoked: `/{locale}/m/scan/replaced`; unknown: `/{locale}/m/scan/unknown`; no `register.read`: `/{locale}/m/scan/forbidden`; `qr` class, 429 with `Retry-After` | `register.read` (page); `servicing.read` for history (M2) |
| GET | `/api/v1/elevators/{id}/history` | elevator timeline | `?kinds&cursor&limit` | `Page<HistoryItem>` (`kind`, `occurredAt`, `summary`, `files[]`, `author`) | `servicing.read` |
| POST | `/api/v1/elevators/{id}/log-entries` | add visit/note with files (the service `addServiceLogEntry` takes `fileIds` since M2 phase 3: up to 20, the author's own `servicing` uploads, pending or verified; `409 file_already_attached` if one is on another entry; the route or action comes with phase 4) | `{kind, occurredAt, body?, fileIds[], idlePeriodId?, sparePartChargeId?}` + `Idempotency-Key` | `201 ServiceLogEntry` | `servicing.log.write` |
| POST | `/api/v1/uploads` | start a direct upload (built M2 phase 3, ADR-022; `Origin` must be the app's) | `{purpose:'servicing.media', originalName, sizeBytes, sha256}`; the type comes from the extension (jpg, jpeg, png, webp, heic, heif, pdf 20 MB; mp4, m4v, mov 200 MB) | `200 {fileId, uploadUrl, headers:{'Content-Type'}, expiresAt}`: PUT the bytes with exactly these headers within 15 minutes (type and length are signed); `413 upload_too_large`, `415 upload_type_not_allowed`, `429 upload_too_many_pending` (30 waiting per user) | the purpose's permission (`servicing.media`: `servicing.log.write`; `projects.files` (M4 phase 2): `projects.task.work`; `sales.files` (M6 phase 2): `sales.write`, pdf and images) |
| POST | `/api/v1/uploads/{fileId}/complete` | the PUT finished: queue the check once (built M2 phase 3; `Origin` must be the app's) | `{purpose}` | `200 {fileId, status, originalName, mimeType, sizeBytes}` | uploader with the purpose's permission (404 for anyone else) |
| GET | `/api/v1/uploads/{fileId}` | poll the check (built M2 phase 3) | `?purpose` | same as complete; `status` `pending`, `verified` or `rejected` | uploader with the purpose's permission |
| POST | `/api/v1/qr-labels.pdf` | printable sticker sheet (built M1 phase 11; a form post because it marks tags printed; `Origin` must be the app's) | form fields `elevatorId` (repeatable) or `buildingId` or `unprinted=true`; at most 600 labels | PDF attachment (A4, 24 labels of 70 x 37 mm), sets `printed_at`; `409 no_labels` when nothing matches | `register.qr.manage` |
| GET | `/api/v1/audit` | entity history | `?entityType&entityId&cursor&limit` | `Page<AuditEntry>` | `audit.read` |
| action | `loadHistoryAction` (`src/app/[locale]/(app)/_history/actions.ts`, built M1 phase 12) | "Show older" on an entity's history card | `{entityType, entityId, also?, cursor}` (`also`: up to 4 related types, 500 ids each) | `{items: {id, at, by, onBehalfOf, action, reason}[], nextCursor}`, 20 a page, no before/after values | `audit.read` |

Later: `GET /api/v1/bank/consents/callback` (M3, SCA redirect return, validates `state`), `POST /api/telegram/webhook` (M5), `GET /api/v1/reports/*` (M7).

Pagination: keyset cursors. `limit` default 50, max 200 (a larger value is clamped; a non-number or a tampered cursor is a 422). Route handlers are built with `createApiRoute` (`src/platform/http/api.ts`): the actor from the session first (401), then the handler, whose service authorizes (403) and validates (422); bigint values are sent as digit strings and every response is `Cache-Control: no-store`. The register handlers live in `src/app/api/v1/register-lists.ts` so the integration tests run them with a stubbed session. Response shape:

```ts
type Page<T> = { items: T[]; nextCursor: string | null };  // cursor = base64url(JSON of last sort key + id)
```

Idempotency: for `POST` with `Idempotency-Key`, the handler inserts `(actor_id, key)` with `in_progress`; a concurrent duplicate gets `409 idempotency_in_progress`; a completed duplicate with the same `request_hash` replays the stored response; a different body with the same key gets `422 idempotency_key_reused`. A key shorter than 8 or longer than 128 characters gets `422 idempotency_key_invalid`. The key is claimed in its own short transaction; the work and the stored response commit together, and a failed run releases the key so the client can retry. A claim left `in_progress` by a crashed process is taken over after 10 minutes. Keys expire after 48 hours. Server actions use the same helper (`idempotent()` in `src/platform/idempotency`) through `runAction`'s `idempotency: { scope }` option (built M2 phase 1): the form sends `idempotencyKey` next to its fields (made on the first submit), a missing key is `422 idempotency_key_invalid`, and the scope is `action <name>`. A replay returns the stored result without calling the service again, so it does not re-check permissions: it can only return what the same user already did with that key, within 48 hours. Results must be JSON values (`null` for none); bigints in the request body hash as tagged strings.

## 3. Error format (RFC 9457)

`Content-Type: application/problem+json`

```json
{
  "type": "https://ops.lift.md/problems/period-locked",
  "title": "Billing period is locked",
  "status": 409,
  "detail": "March 2027 is closed. Reopen it to change idle periods dated in that month.",
  "instance": "/api/v1/idle-periods",
  "code": "period_locked",
  "requestId": "0193f1c2-...",
  "errors": [{ "path": "from", "code": "in_locked_period" }]
}
```

Problem `code` values are stable and translated client-side through next-intl (`problems.period_locked`). Standard codes: `validation` (422), `unauthenticated` (401), `forbidden` (403), `not_found` (404), `conflict` / `period_locked` / `overlapping_idle_period` / `invalid_transition` (409), `idempotency_in_progress` (409), `idempotency_key_reused` (422), `idempotency_key_invalid` (422), `rate_limited` (429, `Retry-After`), `integration_unavailable` (503), `internal` (500, no details).

## 4. Webhooks

- **Telegram (M5)**: `POST /api/telegram/webhook`. Verifies `X-Telegram-Bot-Api-Secret-Token` (constant-time compare), rejects bodies > 1 MB, inserts the update into `telegram.inbound_update` keyed by `update_id` (duplicate = no-op), writes an outbox event, returns `200` within milliseconds. All processing is asynchronous. Bot privacy mode is disabled so it sees group messages; the bot only accepts updates from allow-listed chat ids.
- **Bank**: Berlin Group AIS has no push webhooks; the only inbound call is the browser redirect back after SCA (`/api/v1/bank/consents/callback?state=...`), validated against a single-use `state` stored with the pending consent.
- **e-Factura**: no webhooks; status is polled.
