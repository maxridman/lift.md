# Progress

*Owner of: current status, completed milestones, pending tasks, blockers, known issues and the delete-zone. Update it in the same change that moves a milestone, closes a blocker or removes something. Milestone definitions are in [ROADMAP.md](ROADMAP.md); decisions in [DECISIONS.md](DECISIONS.md). This file is the single owner of milestone status (the PRD's status column points here).*

**Last updated:** 2026-12-12 · **Phase:** M1 built and verified (phases 1 to 12); every M1 acceptance criterion is ticked in ROADMAP except the two that need Max (merge into `main`, the real-data import check after M8). Next: the M2 plan for Max's quick look. The company directory ([ADR-046](DECISIONS.md#adr-046)) is parked as its own milestone after Phase 5 (branch `claude/m1-company-directory`, draft PR #5)

## Milestone status

| Milestone | Status | Plan | Notes |
|---|---|---|---|
| Docs and project structure | in review | — | This documentation set, updated for Max's final development instructions; awaiting approval |
| M0 Foundation and UI (Phases 1 to 3) | done | [m0-foundation-ui.plan.md](../.claude/plans/m0-foundation-ui.plan.md), approved by Max 2026-12-11 | Built on branch `claude/project-thread-uvz78f`; brand colours changed to yellow and black, then to the stronger brand-book look (v2: black chrome, solid yellow, Space Grotesk headings) (ADR-035, PR #1 merged); Max approved the nine screens in writing on 2026-12-11; colours changed to Grey & Blue on 2026-12-12 (ADR-050) |
| M1 Access, register, QR | in review | [m1-access-register-qr.plan.md](../.claude/plans/m1-access-register-qr.plan.md), confirmed by Max 2026-12-11 | All 12 phases built on `claude/project-thread-uvz78f` (PRs #2 to #4, #6, #7 merged; phase 12 on `claude/m1-hardening`). Gates pass (build, types, lint, unit, integration, e2e desktop and phone, security review). Waiting on Max: merging into `main`; the real register Excel (after M8) for the OQ-07 row-count check |
| M2 Billing + field records | in review | [m2-billing.plan.md](../.claude/plans/m2-billing.plan.md), confirmed by Max 2026-12-12 | All 12 phases built and merged into `claude/project-thread-uvz78f` (PRs #11, #12, #14 to #19, and phase 12 hardening), deployed to crm.lift.md with demo data. Done in the sandbox: every M2 criterion that a test can prove (ROADMAP ticks). Still open before M2 is `done`: the accountant's sign-off of the golden set, the e-Factura test-server spike with the accountant's API user (OQ-04), the two-month parallel run on staging after Phase 5 (ADR-033), and Max's sign-off |
| M3 Bank matching | in progress | [m3-bank-matching.plan.md](../.claude/plans/m3-bank-matching.plan.md), posted to Max 2026-12-12 (building under "Keep going including m4") | Phases 1 to 3 built (bank schema `0030`, `bank.*` permissions, own accounts; FinComBank XML parser and dedup; matching engine). Format: FinComBank XML export (ADR-057), no new dependency |
| M4 Projects + procurement | not started | — | After M2, M3 (roadmap order confirmed by Max 2026-12-12, ADR-037) |
| M5 Telegram intake | not started | — | |
| M6 Sales and contracts | not started | — | |
| M7 Management overview | not started | — | |
| M8 Extended accounting | not started | — | |
| Phase 5 Infrastructure and production | in progress | — | Dev/demo environment live on Railway at https://crm.lift.md since 2026-12-12 (ADR-051, DEPLOYMENT.md section 11), demo data only. Production hosting, off-site backups, monitoring and SMTP still open; provider for production chosen before the M2 parallel run (ADR-033) |

Status values: `not started`, `planning`, `in progress`, `in review`, `done`, `blocked`.

## Completed

- 2026-12-12: **M3 phases 1 to 3, review fixes** (security, TypeScript and database reviews). Parser: UTF-8 byte order mark, rows with child elements or bad UTF-8 refused instead of throwing, `raw` keeps only known attributes (each ≤ 1,000 chars). Engine: deterministic ordering, a payment quoting an already paid statement is never auto-matched, Russian contract words and "б/н"/"без номера" recognised, Unicode-aware number patterns. Anonymizer: refuses unknown attributes with a value, replaces our BIC, shifts days in purposes, writes ASCII only; fixture regenerated and cross-checked against the real file (no real identifier left). `0030`: expense rules can only be archived, once (trigger). The M2 payments test now uses a real bank line (new FK).
- 2026-12-12: **M3 phase 3, matching engine** (branch `claude/m3-bank`, ADR-057). Pure `bank/engine/references.ts` (e-Factura numbers, statement and contract numbers, "f/n"), `match.ts` (`matchCredit`, rules R1 to R4, `bank-match-1`) and `expense-rules.ts` (`suggestCategory`); exported from the bank index; `statementParsers` in composition. Tests: rule tables, a property test (no automatic match 1 ban off; plans never exceed the amount or what is owed), the anonymized week through the composed parser (67 credits, 21 debits; e-Factura numbers in 25+ credits; bank fees found), the anonymizer's own test. Engine 100 % lines.

- 2026-12-12: **M3 phase 2, statement parsing** (branch `claude/m3-bank`, ADR-057). FinComBank XML parser `src/integrations/bankfeed/file/fincombank-xml.ts` (windows-1251 or UTF-8, no DTDs, 5 MB and 5,000 lines, one bad line refuses the file with `statement_invalid` and the row and field; odd IBAN/IDNO/BIC values are dropped and kept in `raw`); pure `bank/engine/dedup.ts` (`dedupHash`, `summarizeStatement`), under the engine purity lint; `pnpm bank:anonymize` and the anonymized fixture `tests/fixtures/bank/fincombank-week.xml`. Coverage floors 90 % for `bank/engine` and `integrations/bankfeed` (parser 96 % lines). Tests: unit 17 parser, 3 engine.

- 2026-12-12: **M3 phase 1, bank foundation** (branch `claude/m3-bank`, ADR-057).
  - Migration `0030`: schema `bank` (`bank_account`, `bank_import`, `bank_transaction`, `expense_category` with 11 seeded categories, `expense_rule`, `match_suggestion`, `transaction_match`), FKs (including `billing.payment.bank_transaction_id`), guard triggers (bank lines change only their status, imports only move forward, decisions only reversed once, nothing removed).
  - Permissions `bank.read` (sensitive), `bank.import`, `bank.match`, `bank.expense.assign`, `bank.settings.write` with role defaults; `actingUser` moved to `platform/actor`; IBAN helpers moved to `platform/iban` (register re-exports).
  - Services `listBankAccounts`, `createBankAccount`, `archiveBankAccount`, `listExpenseCategories`; screen `/bank/settings/accounts` (nav group "Bank").
  - Max sent FinComBank exports for 7 to 11 December (XML, TXT, XLS); the XML matches the PDF totals of 11 December and becomes the import format (no PDF library needed). Samples stay in project files, never in Git.
  - Tests: integration `bank-foundation.test.ts` (6), component `bank-screens.test.tsx` (3), permission coverage includes `bank`.

- 2026-12-12: **M2 phase 12, hardening and the M2 gate** (branch `claude/m2-hardening`, ADR-056).
  - `pnpm billing:reproduce [--month]` (engine `reviveStatementInput`, service `reproduceStatements`): 340 of 340 stored versions on the e2e database reproduce, in about 1.6 s. Month lines export `GET /api/v1/billing/periods/{month}/statements.xlsx` with a "Download lines (XLSX)" button on the month page, for the parallel run. `pnpm db:seed` gives last month confirmed stops, approved parts and draft statements (`scripts/seed/demo-month.ts`).
  - Whole-M2 security and database reviews (no critical or high). Fixed: marking invoices exported needs `billing.efactura.upload` (not `billing.export`); a priced line is at most 10,000,000 lei (manual lines, spare parts); every server action has a per-user budget (120 a minute); generation locks statements in id order like payments; migration `0029` guards paid totals, live versions, numbering, closed months and VAT rules; the PDF `lang` is fixed to ro or ru. From the Railway check: the client address now comes from `CLIENT_IP_HEADER` (Railway needs `x-real-ip`; until it is set there every login shares one rate-limit bucket).
  - Tests: unit `engine/reproduce.test.ts`, `lineWithinLimit`, action budget; integration reproduce and export, database guards, demo month, `management` refused marking exported, oversized lines refused; component month-page download. Unit and component 754 passed; integration 217 passed, 6 skipped; e2e billing and servicing passed.
  - Baselines for the PRD success metrics (before the platform, from Max on 2026-12-11): accounting spends about 3 working days a month on 214 statements of works and their invoices; the Head of Servicing spends about a week a month delivering invoices; stops and parts reach accounting by phone each month and are corrected by hand; 0 idle periods are recorded in any system. In the platform: one month of 214 contracts generates in about 0.2 s and reproduces in about 1.6 s. Targets wait for OQ-23.
  - Known (accepted at this size, listed for later): review, receivables and paid-check reads are not paged; `selectPeriodSummaries` aggregates every month before its limit; user-reference columns are not indexed; Gotenberg runs without a Chromium JavaScript/network deny-list (only escaped HTML reaches it); preview screens kept as test fixtures (delete-zone).
- 2026-12-12: **M2 phase 11, payments and receivables** (branch `claude/m2-payments`, ADR-055).
  - Migration `0028` (`billing.payment`, `billing.payment_allocation`, `statement.payment_status` generated, triggers for paid totals, guards, allocation limits and no row removal). Services `recordPayment`, `allocatePayment`, `reverseAllocation`, `voidPayment`, `listPayments`, `getPayment`, `listReceivables`, `getClientAccount`, `checkPaidTotals`, `listBilledClientIds`, `exportReceivablesXlsx`; pure `planOldestFirst`; `register.describeClients`; `chisinauHour` in `platform/dates`. Worker: nightly paid-total check (once a day from 02:00 Chisinau) with bell template `billing.payments.mismatch`.
  - UI: nav "Payments" and "Receivables" (nav permission may be a list), `/billing/payments`, `/billing/payments/[id]`, `/billing/receivables` (filter, search, XLSX), `/billing/clients/[id]`; status domains `receivable` and `paymentRecord`.
  - Tests: integration `billing-payments.test.ts` (3: oldest first with credit and overdue by the clock; refusals, too old and future dates, unknown client, reverse, void, database guards including identify-once and no removal; servicing access and drift check); component tests for the payments, payment and receivables screens; e2e billing flow extended (record a payment, client account, receivables in `ru`). Unit and component 726 passed; integration 215 passed, 6 skipped; billing e2e passed.
  - Reviews: security and database reviewers; fixed: lock order (payment, then statements) in every writer and trigger, a stale read under the payment lock, trigger races on the paid sum and the allocation limit, row removal blocked, `payment_status` used for open statements, full payment index, unknown client as 404, no payment dates before 2020, client id validated in the account query.
  - Known: a client without statements can't be picked in "Record payment"; receivables names come from the latest statement snapshot; the nightly check runs in every worker process (harmless, read only, but notifies once per process); no overdue reminders to clients yet.
- 2026-12-12: **M2 phase 10, invoices to e-Factura and XML export** (branch `claude/m2-efactura`, ADR-054).
  - Migration `0027` (`billing.efactura_submission` with guard trigger). Services `listMonthInvoices`, `issueInvoices`, `requestEFacturaUpload`, `exportInvoicesXml`, `markInvoicesExported`, `get/saveEFacturaSettings`, worker `processEFacturaUploads` and `syncEFacturaStatuses` (job `billing.efactura.post` plus a 2-minute tick, one run at a time). XML builder and stand-in XSD in `modules/billing/efactura`; adapters `integrations/efactura/{soap,fake}.ts`; `platform/credentials`; `platform/http` endpoint allowlist; `toDecimalLei` in `platform/money`. Dependency `fast-xml-parser` 5.12.1 (approved in the M2 plan). Env `EFACTURA_GATEWAY`, `EFACTURA_ALLOW_FAKE`.
  - UI: Invoices card on the month page (issue, send, download XML, mark exported), `/billing/settings/efactura`, bell template `billing.efactura.problem`; `SchemaFormDrawer` `password` field; `DataTable` scroll region focusable.
  - Tests: unit XML (validated with xmllint against the XSD), map, outgoing, SOAP envelope and parsing, env guard, money; component invoices card and settings screen; integration `billing-efactura.test.ts` (5: lost response then retry gives one draft, sign and close; refused batch isolates the bad invoice, lost request waits out the grace then posts once, buyer refusal notifies; gives up after 8 attempts; export, mark exported, correction supersedes and lists the draft to cancel; sealed password never in audit); e2e billing flow extended (issue invoices, settings drawer). Unit and component 707 passed; integration 212 passed.
  - Reviews: security, database and TypeScript reviewers; fixed: duplicate-draft risks (claim fencing, 30-minute post grace, search before retry, run budget, stale claims), send against issue deadlock (shared period lock, id-ordered locks), SSRF recheck in the adapter, fake gateway guard in production, control characters in XML, response size cap, export blocked after an unconfirmed post, worker re-entrancy.
  - Known: SOAP namespace, method and response shapes are from the guide and must be verified on `api-test.fisc.md` with the accountant's API user (OQ-04), as must the exempt VAT code (`-` for now); the statement PDF attachment and the XLSX export are deferred; a draft deleted in e-Factura is polled hourly without end; claims and `unknown` outcomes are not audited (operational state).
- 2026-12-12: **M2 phase 9, close, reopen, corrections and notifications** (branch `claude/m2-close`, ADR-053).
  - Services `closePeriod`, `reopenPeriod`, `getCloseBlockers`, `createCorrection`; `identity.listPermissionHolders`; `notifications.notifyPermissionHolders`, `listMyNotifications`, `markNotificationsRead`. Migration `0025` (`notifications.notification`). The input refresh notifies about stale approved statements; the outbox relay alerts `admin.jobs.read` holders when an event gives up.
  - Manual lines: migration `0026` (`billing.manual_charge`, engine input kind `manual`), `addManualCharge`, `removeManualCharge` with reasons.
  - UI: close and reopen on the month page, "Correct", "Add line" and remove on the statement page, the bell with real notifications.
  - Tests: engine manual-line cases (3); integration `billing-close.test.ts` (4: manual lines with VAT rule, removal and correction; close rules and journey 7, reopen and journey 6 correction keeping number and superseding, refusals and a rejected version blocking close), `notifications.test.ts` (holders by role, grant, Global Admin, revoke, expiry, deactivation; own rows only; template and data checks), worker give-up alert, stale notice in `billing-statements.test.ts`; e2e billing flow extended (correction, close disabled).
  - Reviews: security and database reviewers; fixed: template-bound recipients and strict data, rejected versions block close, guarded close and reopen updates, reopen audit keeps who closed it.
  - Known: no month can close in the app until phase 10 (e-Factura or export); give-up alerts are not deduplicated; no notification retention yet; no VAT rule for manual lines is seeded (the accountant adds one, approval is blocked until then).
- 2026-12-12: **M2 phase 8, approval, numbering, PDFs and invoices** (branch `claude/m2-approval`, ADR-052).
  - Migration `0024`: `billing.company_profile` (single row). Services `approveStatements`, `getCompanyProfile`, `saveCompanyProfile`, `renderStatementPdf`; `register.getDocumentParties`; `lastDayOfMonth`, `addDays` in `platform/dates`. Worker job `billing.statement.render-pdf` (Forma 2 HTML in `modules/billing/documents/forma2.ts`, ro and ru, through Gotenberg).
  - UI: approve buttons on the month and statement pages, company details page `/billing/settings/company`, PDF download on approved statements.
  - Tests: integration `billing-approval.test.ts` (6: profile required, gapless numbers and dates, concurrent approvals contiguous, refusals, permissions and period lock, PDF render and retry), unit `forma2.test.ts` (4), dates; e2e billing flow extended (company details, approve, number shown).
  - Reviews: TypeScript and security reviewers; fixed audit on flagging, PDF attach and audit in one transaction, `correction_required`, zero-net invoice lines, issue-date bound, HTML escaping.
  - Known: a PDF render that loses a race leaves an unused stored file (logged); corrections of approved statements come in phase 9; the worker on Railway needs `GOTENBERG_URL`.
- 2026-12-12: **M2 phase 7, billing review screens** (branch `claude/m2-statements`, PR #15).
  - Routes `/billing/periods`, `/billing/periods/[month]` (checklist, generate, review table with change vs last month and a `show` filter), `/billing/statements/[id]`, `/billing/settings/vat`; nav group "Billing". FRONTEND-ARCHITECTURE has the details.
  - Read services `listPeriods`, `listMonthStatements`, `getStatement` (billing.read) and `register.describeContracts` (register.read); `formatMonth` and `previousMonth` in `platform/dates`.
  - Tests: component `billing-screens.test.tsx` (8), integration read test in `billing-statements.test.ts` (10 in the file), e2e `tests/e2e/billing.spec.ts` (generate, review, statement, VAT rules, axe light and dark). `testIdno` now draws from a wide range (e2e databases kept colliding).
  - Known: `selectVersions` loads every version's snapshot though only the current one is used (fine at a few versions per statement).
- 2026-12-12: **M2 phase 6, statements, invoices and generation** (branch `claude/m2-statements`, ADR-049).
  - Migration `0023`: `billing.statement`, `statement_version`, `statement_line`, `invoice`, `invoice_statement`, `invoice_line`, with guard triggers (immutable non-draft versions and lines, the version state machine, number set once, live version must be live, approval totals equal line sums, invoice links only to live versions of the same client and month). DATABASE.md section 5 "Built in M2 phase 6".
  - Services: `billing.generatePeriod` (one transaction under the exclusive period lock; create, replace or keep each draft by inputs hash; approved statements only get `inputs_stale`), `requestPeriodGeneration` (worker job on the user's behalf), `refreshAfterChange` (flags after servicing and register events, audited), `getPeriodChecklist`; register `getBillableUnits`, `listUncoveredElevators`; servicing `getMonthOpenItems`. Worker queues `billing.period.generate` and `billing.inputs.refresh`.
  - Tests: `tests/integration/billing-statements.test.ts` (9: one draft per contract, same inputs write nothing, a changed idle period regenerates only its draft, approved never recomputed, immutability and state machine, one draft and one live per statement, invoice links, refusals, checklist, 214 contracts and 630 elevators generate in well under 30 s, about 0.2 s locally); unit test for the event mapping.
  - Reviews: database and security reviewers. Fixed: invoice links and the statement row were unguarded, missing `building_id` index, `FOR UPDATE` blocking FK checks (now `FOR NO KEY UPDATE`), PDF swappable after approval, approval without line-sum check, no one-draft-invoice index, refused contracts left drafts looking ready, refresh flags without audit, bad job payloads retried.
- 2026-12-12: **M2 phase 5, pure billing engine** (branch `claude/m2-engine`).
  - `computeStatement` (fees pro-rated by coverage and the contract's idle policy, parts with exact thousandth quantities, VAT per line by the rule on the month's last day, warnings, canonical inputs hash) and `buildInvoice` (ADR-049 grouping) in `src/modules/billing/engine`; no I/O, enforced by lint.
  - Tests: 16 hand-worked golden cases (`tests/golden/billing`), property tests (bounds, monotone idle, VAT, totals, determinism, order independence, invoice total = statements total), edge and error cases. Engine coverage 99.5 % lines (gate 95 % lines, 90 % branches).
  - Waiting on the accountant: sign-off of the golden set (summary sent to Max).
- 2026-12-12: **M2 phase 4, field records UI** (branch `claude/m2-billing`, PR #12). Demo checkpoint 1.
  - Phone page: open stop, servicing history with photos and videos, buttons to log a visit with files, report stopped or back in service, and request a part (price optional), each shown only with its permission. The desktop elevator page shows the history.
  - Office: `/servicing/idle-periods` (confirm or reject a stop) and `/servicing/parts` (approve with a price, or reject); nav group "Servicing".
  - Server: `getOpenIdlePeriod`, `listReportedIdlePeriods`, `listRequestedParts`, history items with verified files (`describeFiles`), register `describeElevators`; migration `0022` (two partial queue indexes).
  - `RegisterForm` became `SchemaFormDrawer` in `@/ui` with a `files` field; `FieldLayout` brings toast and tooltip providers.
  - Tests: e2e `servicing.mobile.spec.ts` (Russian phone: visit with a photo through the real storage and worker, stop, part, axe) and `servicing.spec.ts` (confirm and approve, axe light and dark, history); component tests for the buttons' permissions and the files field; integration test for the queues and history files.
  - Reviews: TypeScript and security reviewers, no critical or high security findings. Fixed: an upload field hidden mid-upload blocked the submit, a refresh wiped "show more" pages, a late "show more" answer could mix pages, back-in-service and part approval idempotent, a notice when a queue is full (200).
- 2026-12-12: **M2 phase 3, direct uploads** (branch `claude/m2-billing`, ADR-022 amended).
  - Storage port: `presignPut` (type and length signed), `presignGet`, `head`, `getStream`, `copy`, `delete`; S3 adapter with a separate signer for `S3_PUBLIC_ENDPOINT` and bucket CORS for `APP_URL`; the fake honours signed type, length and expiry. New dependency `@aws-sdk/s3-request-presigner` 3.1189.0 (same as `client-s3`, approved with the M2 plan).
  - Documents: `beginUpload`, `completeUpload`, `getUpload`, `fileDownloadUrl`, `assertAttachable`; worker `verifyUpload` (queue `documents.upload.verify`, copies `incoming/` to the final key and checks size, SHA-256 and magic bytes) and `sweepStaleUploads` (every 10 minutes, pending files older than an hour). Migration `0021`: `documents.file.verify_requested_at`, a pending-per-uploader index, `service_log_file` file unique.
  - API: `POST /api/v1/uploads`, `POST /api/v1/uploads/{id}/complete`, `GET /api/v1/uploads/{id}`, `GET /api/v1/files/{id}`; purposes in the handlers (`servicing.media` = `SERVICING_MEDIA` from servicing); `fileAccess` in composition. `addServiceLogEntry` takes `fileIds`. CSP adds the storage origin.
  - UI: `FileUploader`, `FileList`, `MediaGallery`, `formatBytes` in `@/ui` (native input, camera button, XHR progress, cancel, retry).
  - Tests: `documents-uploads.test.ts` (16: limits, signed URL, verify and reject paths, no swap after the check, queued once, cap and sweep, HTTP origin and problems), `s3-storage.test.ts` against RustFS (signed type and length refused, CORS by origin, copy, stream), `servicing-records.test.ts` (attach rules), component tests in `src/ui/files` (11), CSP unit test.
  - Reviews: TypeScript and security reviewers. Fixed: bytes could be swapped after the check with the still-valid PUT URL (now the checked copy is served), repeated "complete" amplified reads (queued once), no cap or cleanup for pending uploads, a missing object was rejected at once (now retried until the last attempt), cancel before the PUT, the stream released on early stop, RFC 8187 encoding, a file on two entries. Accepted and documented (SECURITY.md section 7): no `nosniff` from the storage, whole-file hashing in the browser, downloads not audited.
- 2026-12-12: **Railway dev environment at https://crm.lift.md** (ADR-051, branch `claude/project-thread-vo1vey`).
  - Railway project `lift-md-platform`, environment `dev`, all in EU West (Amsterdam): `app`, `worker` (migrations as pre-deploy), Postgres 17 with a volume (private only), Storage Bucket `lift-files`, Gotenberg, Mailpit (catch-all inbox behind basic auth). Secrets generated by Railway; nothing in Git.
  - `docker/Dockerfile` gains the `FINAL_STAGE` build argument (default `runtime`) because Railway cannot pass `--target`; Compose and CI unchanged.
  - Checked on Railway: both images build (`assert-no-preview` passes), migrations applied, worker started, health check passes, `crm.lift.md` verified with a valid certificate and serving the login page, the first admin (`admin@lift.md`) created and its set-password email delivered to Mailpit, the demo register loaded through the real import (objects written to the bucket).
  - Security pass on the deployment: Postgres has no public proxy; Gotenberg and the worker have no public domain; the Mailpit inbox is public but behind basic auth; preview code is excluded from the image. Open items are listed under Known issues.
- 2026-12-12: **M2 phase 2, servicing records** (branch `claude/m2-billing`).
  - Migration `0020`: `servicing.idle_period`, `spare_part_charge`, `service_log_entry`, `service_log_file` (DATABASE.md section 4).
  - Services: idle periods (record, end, confirm, reject, replace), spare parts (record, approve with a price, reject), service log entries, the merged elevator history (keyset) and `getBillingInputs` for phase 6. Events `servicing.idle_period.confirmed.v1` and `servicing.spare_part.approved.v1`.
  - Period lock now also on the register's coverage changes (attach, end coverage, cancel, terminate); their actions moved to `app/[locale]/(app)/register/contracts/[id]/actions.ts`. `baniSchema` moved to `platform/money`.
  - Reviews: database and security reviewers, no critical findings. Fixed: billing inputs need `billing.statement.generate` (they carry prices); ending or rejecting a confirmed period needs the confirm right and emits `servicing.idle_period.changed.v1`; technicians' part prices are dropped; non-billable parts skip the lock; log links must match the elevator; history cursor with microseconds, Chisinau midnight, no author ids; two-way status checks; sargable billing-parts query and indexes.
  - Tests: `servicing-records.test.ts` (overlap and open-period rules, confirm rights, replace, locked months, price on approval, late parts, billing inputs, history paging); coverage-change locks in `billing-foundation.test.ts`.
- 2026-12-12: **M2 phase 1, billing foundation and the period lock** (branch `claude/m2-billing`).
  - Migration `0019`: `billing.vat_rule` (dated, one per building type and line kind, seeded service-fee rules), `billing_period`, `doc_sequence` (DATABASE.md section 5).
  - Billing services `createVatRule` (`billing.vat_rule.write`, ends the current rule, audited), `listVatRules` (`billing.read`), and `isLockedFrom`, wired into the register as its `PeriodLock` port by `src/composition`. `setMonthlyFee` is refused with `period_locked` when that month or a later one is closed, and refuses to run without the port; its action moved to the app layer.
  - Idempotent server actions: `runAction(..., { idempotency: { scope } })` and `useIdempotencyKey` in `@/ui`; the fee form is the first user.
  - Checks: typecheck clean, lint 0 errors, unit and component 461 pass, integration 161 pass (4 skipped), new `billing-foundation.test.ts` (seeds, overlap, rights, closed months, replay); permission coverage now includes billing.
  - Reviews: database and security reviewers, no critical findings. Fixed: the lock now covers every later closed month (a change runs forward), one shared advisory key with a READ COMMITTED check and a `Tx`-typed port, fixed-id seed rows with `ON CONFLICT DO NOTHING`, a legal-basis typo, idempotency keys made with `getRandomValues` on first submit. Accepted and documented: an idempotent replay does not re-check permissions (API.md section 2).
- 2026-12-12: **M1 phase 12, hardening** (branch `claude/m1-hardening`).
  - The six M1 journeys run in e2e: admin onboarding (`auth.spec.ts`, `admin-users.spec.ts`), grant and revoke (`admin-users.spec.ts`, a revoke beats the role default), the register chain (`register.spec.ts`), an import cycle (`import.spec.ts`), a QR scan and rotation on a phone in Russian (`qr.mobile.spec.ts`), deactivating a user, whose open session ends at once (`admin-users.spec.ts`).
  - Permission coverage: `src/modules/permission-coverage.test.ts` calls every exported service of every module with an actor without permissions and a database that fails if touched; 70 services refuse first, every other export is listed with the reason. `failImportCommit` and `failImportValidation` now take the worker's actor and authorize (review finding).
  - History card (`audit.read`) on client (with its buildings, contacts and bank accounts), elevator, contract (with its units) and user pages: newest first, 20 at a time, names resolved through `identity.userNames`; action labels in ro, ru and en (`audit.actions.*`).
  - `pnpm db:seed`: a deterministic fake register (210 clients, 243 buildings, 628 elevators, `DEMO-` refs) loaded through the real import as the first Global Admin; a second run changes nothing; refused with `NODE_ENV=production`.
  - M1 security pass: no critical or high findings. Fixed: the worker-only import functions authorize; SECURITY.md's CSRF row corrected (Next compares Origin with the forwarded host; `allowedOrigins` only adds origins). Left for Phase 5: the proxy must overwrite `X-Forwarded-For`; require `APP_URL` and refuse the example S3 key in production.

- 2026-12-12: **M1 phase 11, QR stickers** (merged via PR 7, ADR-048, migration `0018`).
  - Tags: issued with every new elevator and in bulk for serviced elevators without one; rotation with a reason, atomic (two at once conflict); `/e/{token}` with the `qr` rate limit; scan log `servicing.qr_scan` (append-only).
  - Phone page `/{locale}/m/elevators/[id]` with register data; "sticker replaced", "unknown" and "no access" pages; the login page shows a sticker hint and the service phone to a logged-out scan.
  - Elevator page: sticker card (issued, printed, URL for managers, print, replace); elevators list: issue missing stickers, print unprinted. Label sheet: A4, 24 labels of 70 x 37 mm via Gotenberg (`qrcode` 1.5.4, approved in ARCHITECTURE section 2). Screens: `/mnt/project-files/m1-phase11-screens/`.
  - Checks: unit (token, label HTML), integration `qr.test.ts` (7), e2e `qr.spec.ts` (desktop, PDF through Gotenberg) and `qr.mobile.spec.ts` (phone scan, login, replaced sticker, axe).
  - Open for Max: sticker size (24, 12 or 8 per A4), the real service phone (`SERVICE_PHONE`), and qr.lift.md as the final domain before the first print.

- 2026-12-12: **M1 phase 10, files and XLSX import** (branch `claude/m1-files-import`, ADR-047).
  - `documents` module: `storeFile` (type sniffed from bytes, SHA-256, key `{module}/{yyyy}/{mm}/{uuid}`, audit) and `readStoredFile` over an `ObjectStorage` port; S3 adapter tested against RustFS (ADR-038). Migrations `0015`, `0016`, `0017`.
  - Register import: template with five sheets (Clienti, Cladiri, Ascensoare, Contracte, Unitati), pure parse and plan engine, dry run in the worker, commit on the user's behalf in one transaction (re-planned under a lock; nothing written if the register changed or a permission is missing). Re-importing gives "unchanged"; one changed cell gives one update; files may refer to records already in the register.
  - Screens `/register/import` and `/register/import/{id}` (summary per sheet, error rows, confirm before commit, live status with back-off). Screens: `/mnt/project-files/m1-phase10-screens/`.
  - Safety: 10 MB, 5 000 rows a sheet, 60 columns, zip pre-check against zip bombs, 10 uploads a minute per user, `unzipper` pinned past its Zip Slip advisory, committed rows keep no cell values, stuck dry runs end as `validate_failed`.
  - Checks: typecheck, lint (0 errors), i18n, unit and component, integration (incl. 600 elevators validated and committed in about 2.4 s), e2e `import.spec.ts` with axe. Reviews: security, database and code reviewers; every high finding fixed.

- 2026-12-12: **Max's interface feedback, round 1** (branch `claude/m1-register`, PR #4).
  - Passwords: 8+ printable Latin characters with a capital, a lowercase letter and a digit, enforced in the form and a Better Auth hook; non-Latin characters dropped as typed; language switch on the auth pages (ADR-041).
  - Permission grant, revoke and removal reasons optional (ADR-042, migration `0013`).
  - `global_admin` role, every permission; `pnpm admin:create` makes one (ADR-043).
  - Title Case for role, type, kind, status and permission-group names in ro/ru/en, alphabetical choice lists (ADR-044, `sortByLabel`).
  - Custom roles: `identity.role.manage`, `/admin/roles` with the role editor; built-in roles editable except Global Admin; session lifetime by the role's sign-in class; catalog sync seeds and adds, never resets (ADR-045, migration `0014`).
  - Verification: typecheck, lint, format, i18n pass; `pnpm test` 470 passed; integration 118 passed with coverage floors; auth e2e 13 passed (new `roles.spec.ts` with axe light and dark); preview e2e 24 passed.
- 2026-12-12: **M1 phase 9, register UI.**
  - Pages `/register/clients`, `/register/clients/[id]` (company details; tabs for buildings with type changes, elevators, contracts, bank accounts and contacts), `/register/elevators`, `/register/elevators/[id]` and `/register/contracts/[id]` (covered elevators, fee periods; add an elevator, set a fee, end coverage, remove an entry made by mistake, terminate), built from the approved M0 screens. Lists are keyset-paged on the server from the URL. Every write goes through one schema-driven drawer (`RegisterForm`) with the service's own Zod schema; archive, remove and cancel use `ConfirmDialog`.
  - `GET /api/v1/clients` and `/api/v1/elevators` (`createApiRoute`: 401, then the service's 403 and 422, no-store, bigint as strings). The shell search box finds real clients and elevators (`searchRegisterAction`). Navigation gains the Register group. Fees show only with `billing.read` or `register.fee.write`.
  - New in `src/ui`: `FormDrawer`; `useProblem` moved from identity; `useTableUrlState` reports `pending`.
  - Rate limiting (security review, high): `/api/v1` routes are limited per user at 120 a minute, and search at 30 a minute (in-memory token bucket). `proxy.ts` and the other server actions still follow in phase 12.
  - Code review fixes: Cancel on a dirty drawer now asks first; forms mount fresh on each opening; stored idle-fee parameters are read defensively; casts removed from the list routes.
  - A property test claimed any one-character change breaks an IBAN; fast-check found a digit-to-letter change that mod-97 cannot catch, so the property now changes a digit for a digit or a letter for a letter (the code is unchanged; the guarantee was wrong).
  - Note: the admin role covers clients only; buildings, elevators, contracts and fees belong to accounting and servicing (SECURITY.md section 2). The e2e grants them to its admin.
  - Verified: typecheck, format and i18n clean; lint 0 errors; `pnpm test` 449 passed; integration with coverage floors 107 passed (new `register-api.test.ts`: 401, 403, cursor round-trip, 200 clamp, fee visibility); production build plus `assert-no-preview`; auth e2e 11 passed (new `register.spec.ts`: the chain from client to fee in the UI, global search, axe light and dark); preview build plus e2e 24 passed.

- 2026-12-12: **M1 phase 8, register domain.**
  - Tables in `register` (migrations `0010`, `0011`): clients, bank accounts, contacts, buildings with a type, elevators numbered `L-000001` upwards, contracts, contract units and monthly fee versions. Exclusion constraints refuse overlapping coverage of an elevator and overlapping fee periods; fee periods start on the 1st.
  - Pure checks in `register/engine`: IBAN mod-97 (an error) and the IDNO check digit (a warning until OQ-07 confirms the rule), with fast-check properties; date periods as `[from, to)`.
  - Services in `register/service`, each behind its permission and audited in the same transaction, with events `register.client.created.v1`, `register.building.type_changed.v1`, `register.fee.changed.v1`, `register.contract.terminated.v1`. Reads with keyset cursors and a limit clamped to 200; fees only with `billing.read` or `register.fee.write`. Server actions and pages come with phase 9.
  - Phase 7 fix found by a new test: `lift_app` lacked DELETE on `identity.user_preference` (deleting a saved view would fail under the app role); migration `0012` grants it and drops 0009's ON DELETE CASCADE.
  - Database review: no critical findings. Fixed: a unit entered by mistake can be cancelled and termination cancels units that would start later; lock order client then account, contract then unit then elevator; the primary-IBAN race maps to a 409; cursor ids validated. Accepted for M1 and documented: past fee months can change until M2's period lock, IBANs stay unique after archiving, search on a few columns without trigram indexes.
  - Verified: typecheck, format and i18n clean; lint 0 errors; `pnpm test` 433 passed; integration with coverage floors 102 passed (register services at least 85% lines); migrations applied to the e2e database; production build plus auth e2e 7 passed.

- 2026-12-12: **M1 phase 7, preferences in the database.**
  - `identity.user_preference` (migration `0009`) holds each user's shell prefs, theme, table prefs and saved views; `user.locale` holds the language. Services in `identity/service/preferences.ts` behind `identity.self.manage`, own rows only; actions in `identity/preference-actions.ts`.
  - The signed-in shell saves theme, language, sidebar, density and table columns per user (`PreferencesProvider` in `src/ui`); the `ui-prefs` cookie stays as the first-paint cache. DataTable has a "Views" menu to save, apply and delete named views (20 per table). Sign-in goes through `/{locale}/start`, which opens `next` in the user's saved language.
  - Security review: no critical or high findings. Fixed: values capped at 12 KB before the 16 KB database check, 200 table and view rows per user, at most 500 rows read, the language change is audited, `/start` leaves non-localized paths alone and checks the locale, control characters refused in view names.
  - Verified: typecheck, format and i18n clean; lint 0 errors; `pnpm test` 401 passed; integration with coverage floors 84 passed; production build plus auth e2e 7 passed, including a two-browser test where theme, sidebar, density, a hidden column, a saved view and the language follow the user; preview build plus e2e 24 passed.

- 2026-12-12: **M1 phase 6, users and permissions admin.**
  - `/admin/users` (list with search and filters) and `/admin/users/[id]` (profile, role, permission matrix, deactivate, reactivate, re-send the password link) in the real `AppShell` with navigation by permission and sign-out in the user menu. New UI pattern `PermissionMatrix`; the in-memory table query moved from the preview into `src/ui` for short lists.
  - Services in `identity/service/users.ts`, each behind `identity.user.manage`, audited and with outbox events; server actions in `identity/actions.ts` through `runAction`. Rules in SECURITY.md section 2: reason on every grant or revoke, optional last day (not in the past), no self role change or self-grant, at least one active manager with a password, deactivation ends sessions.
  - Local demo of the real app: `docker compose -f docker/compose.yml --profile demo up --build -d`, then `admin-create` ([LOCAL-DEMO.md](LOCAL-DEMO.md)); tested here end to end (migrate, worker email to Mailpit, sign-in, users).
  - Security review: no critical or high findings. Fixed: invited users no longer count as managers, self role change and self-grant refused, phone numbers kept out of the audit log; demo warning and Dockerfile note added.
  - Verified: typecheck, format and i18n clean; lint 0 errors; `pnpm test` 383 passed; integration with coverage floors 77 passed; production build plus auth e2e 6 passed (includes the admin-creates-an-accountant journey); preview build plus e2e 24 passed.

- 2026-12-12: **M1 phase 5, sign-in.**
  - Better Auth 1.7.30 against the identity tables (`identity/auth/config.ts`): email or phone number plus password, no sign-up, no social login, no SMS; user creation refused from Better Auth; set-password and reset links to our own page, tokens stored hashed; sessions with our role lifetimes, 12-hour idle limit and sliding expiry ([ADR-040](DECISIONS.md#adr-040)).
  - Pages `/{locale}/login`, `/forgot-password`, `/reset-password` (also sets a new user's first password); the `(app)` group requires a session; `proxy.ts` redirects to login and sends a nonce CSP. `pnpm admin:create` creates the first admin and queues the set-password email.
  - Security review fixes: an open redirect through dot segments in `next`; a per-account sign-in limit next to the per-IP one (X-Forwarded-For can be spoofed); a link is refused and deleted once its user is deactivated; `admin:create` can re-send the link to an admin who never set a password; idle precision 5 minutes.
  - Verified: format, typecheck and i18n clean; lint 0 errors; `pnpm test` 369 passed; integration with coverage floors 66 passed (Mailpit test skipped without its env); production build plus auth e2e 4 passed in Chromium; preview e2e 24 passed before the review fixes (the proxy did not change after). The auth e2e also runs in CI against Postgres 17.

- 2026-12-12: **M1 phase 4, worker, outbox relay, Mailer and auth emails.**
  - pg-boss 12.41.0 and Nodemailer 10.6.6 (approved stack). `scripts/migrate.ts` installs pg-boss and the queues as the owner and grants `lift_app` only what the worker needs (`src/platform/jobs`).
  - The outbox relay (`src/platform/outbox/relay.ts`) locks events with SKIP LOCKED, sends jobs in its own transaction with deterministic job ids, and records failures per event (ADR-039).
  - `notifications.delivery` (migration `0007`): `requestAuthEmail` seals the link and emits an event; the worker's `deliver` sends it once, wipes the secret and audits the result; a sweep fails deliveries still queued after 6 hours. Email templates are plain text in ro, ru and en (`messages/*.json`, `emails`).
  - `src/worker/main.ts` (`pnpm worker:dev`), the subscription registry, the `Mailer` port with the SMTP adapter (TLS required except to Mailpit, 30 s timeouts) and its fake, `src/composition`. ESLint boundaries now cover integrations, composition and worker.
  - Verified: lint 0 errors; typecheck clean; unit and component tests pass; integration 7 files and 52 tests on PG16 locally (unit and component 274), including two relays at once (60 events, each enqueued once), re-relay, failure and retry, the attempt limit, sealed link, end to end through pg-boss to the mailer, duplicate job, failure then give-up, the sweep, a pasted secret refused, and `lift_app` blocked from changing queues. One auth email went through the real SMTP adapter to Mailpit (CI now runs a Mailpit service), and the real worker process sent one from a fresh database.
  - The security review found no critical or high issues. The medium findings were fixed: the secret could outlive a lost job (fixed by the sweep), SMTP had no timeouts or TLS requirement, the pg-boss grants were too broad, and raw errors were logged. Open: events that give up after 20 relay attempts are only logged; an admin alert comes with in-app notifications (M2). Phase 5 restricts auth links to the app's own origin when it builds them.
- 2026-12-12: **M1 phase 3, identity core.**
  - Identity tables, migration `0005`: Better Auth core with uuid ids, phone number, role, locale and `deactivated_at`. Cross-schema FKs to users and DELETE grants, migration `0006`.
  - The catalog and role defaults live in code (`identity/catalog.ts`); `syncCatalog` runs after every migration.
  - The permission resolver is pure, with a fast-check property, and has 100 % line and branch coverage.
  - `actorForSession` gives no actor for an expired session (at the exact expiry too), a deactivated user, or an unknown token.
  - Better Auth itself is installed in phase 5, when login is built; its tables already follow its schema.
  - Security review: no critical or high findings. Fixed: the app role can't write the catalog tables, service accounts get no session actor, and tokens are capped at 512 characters. Phase 5 owns:
    - the 12-hour idle timeout;
    - unsigning the cookie before `actorForSession`;
    - Better Auth's `generateId` set to uuid v7;
    - `role_code` set by our own create-user service;
    - phone numbers validated with Zod before insert.
  - Applying `0006` to a dev database that already has rows with made-up user ids fails on the new FKs; recreate local dev databases.

- 2026-12-12: **M1 phase 2, platform kernel and audit.**
  - `src/platform` gains `ids` (uuid v7, no dependency), `clock`, `problem` (RFC 9457 with stable codes; unknown errors become a bare 500), `actor` (`authorize`, system actors), `action` (`createActionRunner`: 401, then 422, then the service), `logger` (pino 10.4.0, redaction), `crypto` (AES-256-GCM with key versions and associated data), `outbox` (`emit`, `markProcessed`) and `idempotency` (`idempotent`).
  - The `audit` module has `recordAudit` and `history`. Migrations `0003` and `0004` add the tables and make `audit_log` append-only by trigger for every role.
  - The security review findings are fixed:
    - error logs drop Drizzle's bound parameters;
    - idempotent responses and event payloads must be JSON values;
    - an idempotency claim is fenced by its `created_at`, so a slow original can't complete or release a claim that was taken over;
    - redirects pass through `runAction`;
    - AES-GCM requires a context and a 12-byte nonce;
    - `CREDENTIALS_MASTER_KEY` is checked fully at boot;
    - explicit uuid v7 times stay exact.
  - Open: `RateLimited.retryAfterSeconds` reaches the `Retry-After` header with the route helper (phase 5).
  - Verified: 35 test files and 282 tests pass, lint has 0 errors, typecheck is clean, and the kernel coverage floor is 90 % lines, enforced in `vitest.config.ts`.

- 2026-12-11: **M1 phase 1, database foundation.**
  - Module schemas (`0001`, from `pgSchema()` in each module's `db/schema.ts`). `pgcrypto`, the group roles `lift_app` and `lift_readonly`, and least-privilege grants (`0002`): no DDL, no `TEMP`, no default `DELETE`, append-only `audit`, `CONNECT` only for our roles. The business time zone is set per connection (`poolConfig`).
  - Test harness: one migrated template database per run (`tests/integration/global-setup.ts`), with `inTransaction` savepoint semantics.
  - Local Compose gains object storage (RustFS, because MinIO is no longer distributed, ADR-038), Gotenberg 8.40.0 and Mailpit v1.35.0. `.env.example` gains the S3, Gotenberg, SMTP and QR variables.
  - Verified: lint 0 errors, typecheck clean, `pnpm test` 28 files with all tests passing, integration 12 tests on PG16 locally (CI runs PG17), and the drift test proven to fail on an unsynced schema. The database-reviewer findings were fixed: database `PUBLIC` privileges, function `EXECUTE`, the template leak on failure, and identifier validation. Two items were deferred to their phases: `pgboss` grants (phase 4) and immutable-table `UPDATE` revokes (M2).

- 2026-12-11: PRD drafted ([.claude/prds/lift-md-operations-platform.prd.md](../.claude/prds/lift-md-operations-platform.prd.md)).
- 2026-12-11: Stack research; Max chose the TypeScript stack (ADR-001).
- 2026-12-11: System architecture; QR stickers added to MVP by Max.
- 2026-12-11: Max chose TailAdmin free as the UI base (ADR-019).
- 2026-12-11: Documentation split into dedicated files and ECC structure set up (ADR-020); reviewed by the ECC architect and database-reviewer agents and corrected (ADR-021 to ADR-025, OQ-25 to OQ-27); pending approval.
- 2026-12-11: Max's final development instructions applied: M0 Foundation and UI before business modules (ADR-027), English UI (ADR-026), provider-neutral deployment (ADR-028), libraries around TailAdmin (ADR-029), dev-only `/ui-preview` (ADR-030); new docs UI-COMPONENTS, FRONTEND-ARCHITECTURE and DEPLOYMENT.
- 2026-12-11: Max approved M0 and answered OQ-28 to OQ-31: Recharts (ADR-029), branding with accent `#0466C8` and a temporary text logo (ADR-031), dnd-kit (ADR-032), hosting chosen before the M2 parallel run (ADR-033).
- 2026-12-11: Max approved the idle-fee default (pro-rata by calendar day, Head of Servicing confirms; ADR-006) and the QR details (ADR-018).

- 2026-12-11: **M0 built** (awaiting Max's screen approval). Foundation: Next.js 16 standalone, TypeScript strict, lint with the token rule and module boundaries, Vitest, Playwright, Docker Compose PostgreSQL, Drizzle migration runner, health route, static security headers. Platform: money (bigint bani), dates (Europe/Chisinau), preferences, actor and permissions stub, keyset pagination. UI kit (`@/ui`): primitives, app shell, field layout, DataTable with URL state, FilterBar, forms with Zod, charts on Recharts, status badges, states. Dev-only `/ui-preview`: component showcase plus nine screens with seeded sample data and a role switcher (accountant, admin, project manager, head of servicing, management), in ro, ru and en, light and dark.

- 2026-12-11: **Brand colours changed** to Lift Yellow `#FFC20E`, Lift Black `#0B0B0C` and warm greys, with a branded dark theme (ADR-035, superseding the blue of ADR-031). Tokens only; checkboxes, radios, switches and links adjusted for contrast. The M0 screenshots in `docs/screens/m0/` were regenerated.
- 2026-12-11: **Brand colours v2, strong contrast** (ADR-035 v2, plan `m0-brand-colours-v2.plan.md`, confirmed by Max with the Space Grotesk dependency): black sidebar, top bar and phone navigation in both themes; solid yellow active nav item, avatar, `primary` badge and tab bar; warm grey page with white cards; darker borders and control outlines (3.4:1); neutral `info`; brand-only chart palette with a black outline; Space Grotesk 700 headings (Inter for Russian). Screenshots regenerated.
- 2026-12-12: **Brand colours v3, Grey & Blue** (ADR-050, Max's `docs/COLOUR-SCHEME-GREY-BLUE.md`): steel-grey chrome, concrete-grey page, one Lift Blue `#1F4FB8` for actions with white on every blue fill; industrial-grey dark theme with only the sidebar and phone navigation black; teal info, grey idle; new chart order (blue, teal, light blue, ink, grey) with card-colour separators; 2 px blue tab line; blue favicon. Token values plus two chrome tokens; no component API changes. New `tests/tokens/brand-contrast.test.ts`; axe passes on every preview screen in both themes. `docs/screens/m0/` regenerated; light and dark review shots in project files `brand-v3-grey-blue/`.
- 2026-12-11: **Max approved the M0 screens** (v2 brand colours) in writing; PR #1 merged into `claude/project-thread-uvz78f`. M0 is done.
- 2026-12-11: **No 2FA in the first version** (Max; ADR-036): M1 ships email and password login only; TOTP returns before hosting. The MVP is tested first on Max's Windows PC; the UI preview runs there now through the `preview` Compose profile ([LOCAL-DEMO.md](LOCAL-DEMO.md)).
- 2026-12-11: **Max answered the open questions** (ADR-037): email or phone login, Excel + Word source data, QR domain `qr.lift.md`, e-Factura via API with a settings form, one invoice per client per month and one statement per elevator, fixed fee unless servicing records a stationary period, salaries in the platform, 1C later, MSign possible, no data-residency constraint, maintained by Claude and a developer. Open: OQ-03, 04, 08, 13, 15, 16, 22, 23.

### M0 verification (2026-12-11)

| Check | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm i18n:check` | pass |
| `pnpm test` (unit, component, lint rules, scripts) | 207 passed; coverage 74% lines overall; M0 gates (money, dates, prefs, actor, table state at 90%) pass |
| `pnpm test:integration` (PostgreSQL 16 locally, 17 in CI) | 2 passed |
| `pnpm build:preview` + `pnpm test:e2e` | 24 passed: language switch keeps page and table state, theme and sidebar survive reload, role switcher, DataTable URL round-trip, drawer unsaved-changes warning, axe WCAG 2.2 AA on all nine screens in light and dark, phone field view in ru |
| `pnpm build` + `pnpm assert-no-preview` + production 404 e2e | pass; the new message check caught and fixed a real leak of preview strings into the server bundle |
| Reviews | ECC code-reviewer and security-reviewer: no critical or high findings; medium findings fixed (security headers, bulk selection cleared on paging, preview strings out of production) |

## Next tasks

1. Max: sign off M1 and allow the merge of `claude/project-thread-uvz78f` into `main`; pick the sticker size; send the real service phone. M2 is in progress ([m2-billing.plan.md](../.claude/plans/m2-billing.plan.md), confirmed 2026-12-12). Max's real register Excel comes after M8 and goes through the phase 10 import (Max, 2026-12-12).
2. The final logo replaces the text logo when Max sends it (ADR-031).
4. Ask the accountant to check the statement of works mockup's fields (OQ-22) and the VAT basis (OQ-03; the exemption wording is settled, ADR-037).
5. M3 continues with phase 4 (import pipeline and screens), then phase 6 (matching service and billing bridge).
6. Collect the existing register data for the import template (OQ-07).
7. Point the Railway `app` and `worker` services at `claude/project-thread-uvz78f` once this branch is merged into it, so the dev site follows integrated work.

## Blockers

The per-milestone list is in [ROADMAP.md, blocking questions](ROADMAP.md#blocking-questions-per-milestone); each question is defined in [DECISIONS.md](DECISIONS.md#open-decisions). The ones that touch M1:

| Question | Needed before | Waiting on |
|---|---|---|
| Max's Excel client and elevator list (OQ-07 answered) | real-data check of the import, after M8 (Max, 2026-12-12: not blocking) | Max |
| OQ-13 production object storage | Phase 5 (local uses RustFS, ADR-038) | developer |

## Known issues

- **Railway dev environment (ADR-051), before it may hold real data:** no 2FA (ADR-036); the app connects as the database owner instead of `lift_app`; how Railway's edge treats a client-sent `X-Forwarded-For` is unverified, so the per-IP login limit may be bypassable (the per-account limit holds); Mailpit instead of SMTP; no uptime monitor or error tracking; Postgres backups only if enabled in Railway; data residency (OQ-10) open.
M0 tech debt (from the reviews and the verification run; none blocks M0):
- Visual regression baselines (36) are not recorded yet; they need the pinned Playwright container in CI. Until they exist, `pnpm test:visual` runs with `--pass-with-no-tests` (remove the flag with the first baseline).
- Overall line coverage is 74%; the 80% target is met by the gated platform folders, not yet by `src/ui` (charts and some form widgets are covered only by e2e).
- The i18n check does not yet flag unused keys (FRONTEND-ARCHITECTURE section 5 promises it).
- The period lock covers fees, coverage changes, VAT rules, idle periods and part approvals. Changing a contract's idle-fee policy is not locked: it only affects statements generated afterwards in open months.
- The app-level rate-limit classes in `proxy.ts` (anonymous, qr) and for server actions other than search, and the cached health probe, are not built yet; auth routes are limited by Better Auth plus the per-account limit; `/api/v1` and search are limited since phase 9.
- Idempotency keys (M2 phase 1) are used by the fee form only; statement, payment and upload forms adopt them in their phases.
- Servicing UI (M2 phase 4): any `servicing.read` user sees every elevator's history and the full queues; technician scoping comes with assignments (M4/M5, SECURITY.md section 5). Office confirm and reject carry no idempotency key: a repeat is refused (Conflict), not applied twice. Queues show the oldest 200.
- Direct uploads (M2 phase 3): no IndexedDB queue for weak signal yet; the browser hashes the whole file in memory (Web Crypto needs https or localhost, so a phone on the LAN demo needs local HTTPS); the storage sends no `nosniff`; downloads are not audited; a file whose check failed after the last retry waits for the hourly sweep. The company directory branch (PR #5) also has a migration `0021` and is renumbered when it resumes.
- The offline breached-password check (SECURITY.md section 1) is not built yet; planned before hosting.
- DataTable card mode (below `md`) has no row selection, so bulk actions are desktop-only.
- Column visibility does nothing when `localStorage` is unavailable; add an in-memory fallback.
- `formatNumber` can print "−0" for tiny negatives (not used for money); `DateText` relative labels can differ by a minute between server and client; the `/` search shortcut does not check for an open dialog; the search hint says "Ctrl K" on macOS too.
- Docker base images are pinned by tag, not digest.
- The Grey & Blue chart palette (ADR-050) passes colour-blind separation and the normal-vision floor in both themes; ink, white and grey fail the validator's lightness and chroma checks by design, with legends with values and table views as relief (DESIGN-SYSTEM 2.1).
- Default theme stays `light` (ADR-035 default, unchanged by ADR-050). The dark `warning` question is gone with the yellow brand (ADR-050).

- PRD success-metric targets are still TBD (OQ-23).
- The 80% coverage gates for `src/platform/` and module services were added in this doc set and need Max's agreement.
- The architecture pushes e-Factura drafts over SOAP, while the PRD says statements are prepared for entry in fisc.md; Max to confirm (OQ-01).
- ExcelJS has had no release since Dec 2024; it sits behind `platform/spreadsheet`. Its streaming reader can't open ExcelJS-written files, so imports load the workbook in memory (ADR-047).
- Phase 5 go-live items from the M1 security pass: the reverse proxy overwrites `X-Forwarded-For` (rate-limit keys); `APP_URL` required and the `.env.example` S3 key refused when `NODE_ENV=production`; `db:seed` and `tsx` are not in the production image.
- `pg` warns "client.query() when the client is already executing a query" during an import commit (parallel reads on one transaction in `import-existing.ts`); harmless today, must be serialised before pg 9.
- Import tech debt (phase 10 reviews): no retention sweep yet for uncommitted import rows and original files; any `register.import` holder can read any batch; the server-action body limit is 11 MB for every action; no reaper for a batch left in `committing` if pg-boss drops the job (the screen stops polling after five minutes and says so); deadlocks in a commit are retried only by pg-boss's job retry.

## Delete-zone

Things intentionally removed. Do not recreate them without a new ADR.

| Path or concept | Why removed | Replacement | Revisit when |
|---|---|---|---|
| Single 1,700-line `docs/ARCHITECTURE.md` with DB, API, security, testing, i18n, ADRs and open questions inside | Duplicated and hard to maintain | Split into `docs/*.md` per ADR-020 | never |
| `docs/adr/` folder | Not used; ADRs live in [DECISIONS.md](DECISIONS.md) | `docs/DECISIONS.md` | if ADRs exceed ~40 |
| ~~Separate "M0 Foundation" milestone~~ | Removed earlier on 2026-12-11 because the PRD has no such milestone. **Reinstated** by ADR-027 on Max's final instructions | M0 Foundation and UI | done |
| Preview screens under `/ui-preview/screens/*` (once each real page exists) | Mock data must not outlive the real page | the module's real page | when the M1 or M2 page that replaces it is built |
| Preview `screens/clients`, `clients/[id]`, `elevators`, `elevators/[id]` (`src/dev/preview/screens/*`): their register part is replaced by `/register/*` (M1 phase 9), their billing part by `/billing/*` (M2) | Every page they previewed is real now | `/register/*`, `/billing/*`, `/servicing/*` | kept at the M2 gate as dev-only fixtures of the preview e2e and visual tests (ADR-056); delete together with those tests when they move to the real pages |
| TailAdmin demo pages, SVG icons, Outfit font and unused dependencies (list in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#7-tailadmin-adoption-plan), step 3; removed in M0) | Not needed; Lucide and Inter replace icons and font | ADR-029 | only with a new ADR |
