# M8 · Extended accounting

Status: **posted to Max 2026-12-13**; building under his "Skip m5 and move up to m8 incl", so the plan questions below run on their defaults until he answers. No new dependencies: ExcelJS (`platform/spreadsheet` `writeWorkbook`), Gotenberg (documents `PdfRenderer`), nodemailer (`integrations/smtp/smtp-mailer.ts`) and `fast-xml-parser` are already in.

- **Branch:** `claude/m8-accounting` (dev head e0dfdf5, M0 to M4, M6 and M7 merged). PRs into the dev branch, about one per two phases.
- **Sources:** [ROADMAP M8](../../docs/ROADMAP.md#m8-extended-accounting) (fixed rule: payroll data needs explicit grants and is marked sensitive); PRD milestone 8 and its open questions on 1C, email and salaries; DECISIONS ADR-037 (OQ-06 salaries in the platform, OQ-14 MSign possible, OQ-20 Gmail today, "new installations are separate contracts with their own invoices"), ADR-039, ADR-045, ADR-049, ADR-052 to ADR-056, ADR-059, ADR-060. Next free ADR: **ADR-061**. Migrations `0047` to `0051`.

## What M0 to M7 already give us

- **Kernel and worker:** `authorize`/`can`, `runAction` with idempotency keys, outbox `emit`, deterministic job ids, `processed_event`, `systemActor`, `actorOnBehalfOf`, `recordAudit`, `notifyUsers`/`notifyPermissionHolders`, `roundDiv`, `todayInChisinau`.
- **Billing:** statements, versions, lines, the invoice record (ADR-049); gapless `SW-YYYY-NNNNN` numbers; `billing.statement.render-pdf` (Forma 2 act from the snapshot); `issueInvoices`, `requestEFacturaUpload`, `exportInvoicesXml`, `markInvoicesExported` keyed by month; corrections, month close, payments, receivables, `reproduceStatements`; the `VatPolicy` port with `projectWorkVatRule` (line kind `project_work`, seeded by `0036`); `company_profile`.
- **Sales:** `sales_contract` (`total_gross_bani`, `register_contract_id` after registration) and `contract_milestone` (gross `amount_bani`; `due_kind` signing, stage or date; `due_at`; `statement_id` uuid without FK, guarded "set once"; sum equals the contract total); `markMilestonesDueFor` (job `sales.milestones-due`, bell to accounting); `/billing/milestones`. `sales.milestone.write` is in the catalog without a service.
- **Register:** `client.email`, `client.document_locale`, `client_contact.email` + `receives_documents`, `contract.payment_terms_days`, `getDocumentParties`.
- **Projects:** stages with `completed_at`; installation-stage tasks with assignees.
- **Notifications:** `delivery` rows, `deliver` (job `notifications.deliver`, 5 retries, at least once, ADR-039), the `Mailer` port and SMTP adapter (`SMTP_URL`, `MAIL_FROM`).
- **Documents:** `storeFile`, `readStoredFile` with sha256 check. **Identity:** sensitive permissions, grants with expiry, `self_change` refusal. **Reporting:** `v_public_milestone` exposes `statement_id`; the forecast already leaves out invoiced milestones.

## Scope

In:
1. **Statements and invoices from sales-contract milestones** (billing): for each due milestone of a registered contract, accounting issues once an approved statement with one `project_work` line, a ro/ru "Act de recepție" PDF and its own e-Factura invoice (existing upload and XML export path). Payments, receivables and bank matching then work unchanged. Also `sales.milestone.write` (change milestones before they are due or invoiced).
2. **Corporate email (OQ-20 default):** outgoing only. Approved statements (PDF) and the invoice reference go to each client's document recipients through SMTP, the outbox and `notifications.deliver`, with a sent-mail log. No mailbox reading.
3. **Payroll (OQ-06):** new `payroll` module and schema: dated base salary, a bonus per completed installation, paid leave, manual additions, deductions and withholdings per person and month; month draft → approved → paid; XLSX export for 1C and the bank. All payroll permissions sensitive and explicit-grant only.

Out: MSign (OQ-14, deferred, no adapter); a tax engine (no income tax, CNAS or CNAM rates in code); employer contributions; payslips by email; a 1C exchange file (XLSX only); reading mailboxes; our own invoice PDF (the fiscal invoice lives in e-Factura); `PostInvoicesWithAttachment` (ADR-054 deferral kept); automatic sending on approval; matching salary debits to payroll; payroll on the overview.

## Docs and code that disagree (fixed in the phase named)

1. Milestones are due on `signing`, `stage` (any of the four) or `date`, not just "signing" and "after installation"; M8 handles all three (1).
2. Milestone amounts are **gross** (they add up to the offer's gross); the statement splits VAT out, never adds it (1).
3. Billing assumes one statement per register contract and month and one draft or live invoice per client and month; `generatePeriod` cancels or flags statements without billable units, so it would wipe milestone statements. Fix: a `source` column (`period`, `milestone`) on statement and invoice, partial unique indexes and a filter in every month query (1).
4. Line kinds and `statement_line.source_type` don't allow `project_work`/`contract_milestone`; the e-Factura row code map has none (1, 2).
5. `contract_milestone.statement_id` has no FK (2).
6. The `Mailer` port is plain text without attachments or Reply-To; `deliver()` skips rows without a sealed secret; the 6-hour sweep fails any queued delivery (3).
7. The Global Admin holds every permission from code and grants never apply to it (ADR-045); ROADMAP wants payroll on explicit grants only (5).
8. DATABASE section 8's `salary_period`/`salary_line` outline is replaced by the model below (5).
9. ARCHITECTURE lists `SignatureGateway` (MSign) for M8 and node-soap "for MSign later"; both move to "later, not planned" (8).
10. ARCHITECTURE 3.3 gets a billing → sales arrow (`linkMilestoneStatement`); sales reaches billing only through composition ports, so no cycle (1).

## Definitions (defaults; see questions)

| Item | Rule |
|---|---|
| Milestone ready to invoice | `due_at` set (or `due_kind = date` and the date has come); contract registered; `statement_id` null. A milestone due before registration waits (`contract_not_registered`) |
| Milestone statement | `billing.statement` with `source = 'milestone'`, `milestone_id`, the register contract, `period_month` = month of the issue date, number from the shared `SW` sequence. One `project_work` line "{label}, contract {number} (OF-NNNN)", quantity 1 |
| VAT | `projectWorkVatRule(building type, issue date)`; refused with `vat_changed_since_offer` if it differs from the offer's rule. Pure split: `net = roundDiv(gross × 10000, 10000 + rate_bp)`, `vat = gross − net`; exempt gives 0. Engine `billing-milestone@1` |
| Dates | Issue date defaults to today (Chisinau), in an open month; due date = issue + contract payment terms |
| Invoice | One per milestone (`invoice.source = 'milestone'`), approved with the statement, uploaded or exported with the month's invoices; blocks month close like any other |
| Correction | `createCorrection` gives version n+1 with the same gross; the invoice gets a new version and the old e-Factura draft is listed for cancelling by hand (ADR-054) |
| Document recipients | Active contacts with `receives_documents` and an email; else `client.email`; else listed as "no address" and skipped |
| Document email | One per client and month (servicing) or per milestone, in the client's language: live statement PDFs attached, invoice series, number, total and due date in the text. From `MAIL_FROM`, Reply-To the company email. Sendable once the invoice is uploaded, exported, signed or delivered and every PDF exists; attachments up to 10 MB |
| Payroll month | `draft` → `approved` → `paid`; approved can go back to draft with a reason; paid is final (fixes are lines in a later month) |
| Base salary | Dated monthly gross per employee, pro rata by calendar days employed in the month |
| Installation bonus | Dated company-wide amount per completed installation (installation stage completed in the month), paid in full to each employee the accountant credits; suggested from installation-stage task assignees |
| Leave, additions, deductions | Manual lines (amount; days for leave, for the record) |
| Withholdings | Manual lines per person (`income_tax`, `health_insurance`, `social_insurance`, `other`); net = gross − withholdings. No rates in code |

## Data model

| Migration | Content |
|---|---|
| `0047_billing_milestone_documents` | `statement.source` (`period` default, `milestone`), `statement.milestone_id` unique FK, check source/milestone pairing; contract-month unique becomes partial on `source = 'period'`; same for `invoice` (client-month uniques partial, one draft and one live per milestone); line kinds gain `project_work`, source type `contract_milestone`; guard: source and milestone never change |
| `0048_sales_milestone_link` | FK `contract_milestone.statement_id → billing.statement`; guard: `statement_id` set once and only when due; amount, due fields and label change only while not due and not invoiced |
| `0049_notifications_document_email` | `delivery` gains `data jsonb` (ids and display values), `attachments jsonb` (max 10), `related_type`, `related_id`, `requested_by`; index on related; a delivery with attachments has no secret |
| `0050_identity_explicit_permissions` | `permission.explicit_only`; trigger refuses explicit-only codes in `role_permission` |
| `0051_payroll_foundation` | Schema `payroll`: `employee` (optional user link, name, position, IBAN, employment range, archived), `base_salary` and `bonus_rate` (dated, no overlap), `payroll_month` (status, inputs hash, who and when), `installation_credit` (unique project + employee), `payroll_line` (kind, subkind, amount > 0, computed or manual, voided by/at/reason). Triggers: approved and paid months are frozen; only computed lines of a draft are regenerated; manual lines are voided, never deleted. `lift_app` only: no `lift_readonly`, no `v_public_*` view |

## Permissions

| Code | Allows | Roles |
|---|---|---|
| `billing.statement.approve` + `generate` (existing) | issue a milestone statement and invoice (also needs `sales.contract.read`); correct it with `billing.statement.correct` | accounting |
| `sales.milestone.write` (existing, sensitive) | change a contract's milestones with a reason until one is due or invoiced | management |
| `billing.email.send` (new) | send statements and invoice references to clients, resend; the log needs `billing.read` | accounting |
| `payroll.read` (new, sensitive, explicit only) | payroll pages, employees, export | none; granted per user |
| `payroll.write` (new, sensitive, explicit only) | employees, salaries, bonus rate, credits, lines, generate | none |
| `payroll.approve` (new, sensitive, explicit only) | approve, reopen with a reason, mark paid | none |

Explicit only: never a role default, refused in role editing, left out of the Global Admin's automatic set (grants do apply to a Global Admin for these codes only), left out of permission-holder lists; self-grant refused; audit marks them sensitive. Amends ADR-045.

## Jobs and events

- `billing.statement.render-pdf` picks the template by `source` (`forma2` or the new `milestone-act`); `billing.statement.approved.v1` gains `source`.
- `notifications.deliver` handles auth templates (sealed link) and document templates (attachments read with `readStoredFile` under the permission the template fixes). The 6-hour sweep stays for auth emails; document deliveries fail after their last retry and ring `billing.email.failed` to `billing.email.send` holders.
- No new queues or event types; milestone linking runs in the issuing transaction; payroll has no subscribers.

## Routes

- `/billing/milestones`: "Issue statement" per ready row (drawer with issue date, net/VAT/gross preview, refusal codes) and an `invoiced` tab with statement number and payment status.
- `/sales/contracts`: "Edit milestones" drawer (`sales.milestone.write`).
- `/billing/periods/[month]`: "Send to clients" (recipient preview, skipped clients) and `tab=emails` (log); statement page "Send" and a "Sent mail" card.
- `/payroll`, `/payroll/[month]`, `/payroll/employees`, `/payroll/settings`; nav group "Payroll" only with `payroll.read`, 404 otherwise.
- `GET /api/v1/payroll/{month}/export.xlsx` (`payroll.read`; sheet "Salarii" for 1C, sheet "Bancă" with name, IBAN, net).

## Phases

| # | What | Exit check |
|---|---|---|
| 1 | `0047`/`0048`; pure `billing/engine/milestone.ts` (split, inputs hash, `billing-milestone@1`); `source = 'period'` filter in every month query (generation, refresh, approval, checklist, invoice rebuild, reproduce) | Golden and property tests (`net + vat = gross`, VAT within 1 ban); a month with a milestone statement generates, approves and closes without cancel, stale flag or unique clash. Database review |
| 2 | `issueMilestoneStatement` (period lock, then milestone; idempotent; audit; `sales.linkMilestoneStatement` in the same transaction), invoice with it, correction branch, `milestone-act` PDF (ro/ru), e-Factura row code, `describeMilestoneStatements`; sales `updateMilestones`; UI on `/billing/milestones` and `/sales/contracts` | Double issue gives one statement; refusals (not due, not registered, cancelled, closed month, VAT changed); fake e-Factura gets one invoice; XML validates; payments and receivables include it; close blocks until uploaded or exported; RBAC. Security review. **Demo checkpoint 1** |
| 3 | Email foundation: attachments and Reply-To in the `Mailer` port, SMTP adapter and fake; `requestDocumentEmail`; `deliver` by template; `renderDocumentEmail` (ro/ru); `listDeliveries`; `0049` | Mailpit gets the PDF with the right sha256; a repeated job sends nothing; SMTP failure retries then fails with a bell; size cap before queueing; no address in logs or `last_error`. Security review |
| 4 | Billing send: `register.getDocumentRecipients`, `billing.sendDocuments` (month, optional clients) and `sendStatementDocuments`; refused with `pdf_pending` or `invoice_not_sent`; audit with counts only; `billing.email.send`; month page action, log tab, statement card | e2e ro: issue → upload (fake) → send → Mailpit shows one email per client with its PDFs; resend logged; clients without an address listed. **Demo checkpoint 2** |
| 5 | `0050` and explicit-only permissions in identity (catalog, `loadPermissions`, roles, holders, admin users label); `0051` payroll schema and module skeleton | Global Admin without a grant gets 404 on payroll, with a grant gets in; roles can't hold payroll codes (service and trigger); self-grant refused; holders exclude them; `lift_readonly` has no payroll access. Database and security review |
| 6 | Pure `payroll/engine/compute.ts` (pro rata, bonus, gross, withholdings, net; warnings `NO_BASE_SALARY`, `NEGATIVE_NET`, `NO_IBAN`); `CompletedInstallations` port to projects; services for employees, salaries, bonus rate, credits, generate, lines, approve, reopen, paid, `exportPayrollXlsx`. Audit rows carry ids and counts, never amounts, names or IBANs | Golden cases (mid-month start and end, salary change mid-month, zero installations, withholdings above gross refused); net = gross − withholdings; regeneration keeps manual lines; frozen months refuse writes; no amounts in audit. 90 % lines on `payroll/engine` |
| 7 | Payroll UI, nav, export route, ro/ru/en | Component tests; e2e ro: grant → employees → credit an installation → generate → leave and a withholding → approve → export (check cells) → paid; axe light/dark and phone. **Demo checkpoint 3** |
| 8 | Demo data `scripts/seed/demo-accounting.ts` (a registered demo contract with a due milestone, demo contacts receiving documents, five "Demo:" employees, a draft payroll month); reviews; MSign deferral; docs; PROGRESS; ROADMAP M8 criteria | Full gate green; `db:seed` twice adds nothing the second time. **Demo checkpoint 4** on crm.lift.md (Mailpit only) |

PRs: A = 1–2, B = 3–4, C = 5–6, D = 7–8. Test-first. Database review on 1, 2, 3, 5; security review on 2 to 6; TypeScript review on every PR.

## Risks

- **Milestone statements leaking into month logic:** one `source` filter helper, regression tests on every month query, DB guard on `source`.
- **One-ban VAT differences** when e-Factura recomputes VAT per line: bounded by a property test; checked with the OQ-04 spike; a new engine version if refused.
- **VAT changed between offer and invoice:** refused with a clear code.
- **Lock order:** period lock → statement → milestone → invoice, as approval; payments keep theirs (ADR-056).
- **Wrong recipient or duplicate email:** preview before sending, Reply-To to the company, at-least-once (ADR-039), every send logged; the dev environment stays on Mailpit until Phase 5 picks SMTP.
- **Payroll exposure** (audit log, notifications, logs, Global Admin, `lift_readonly`): explicit-only permissions, no amounts or names in audit rows or bells, no published views, logger redaction test, separate schema grants. Salary debits in `bank` stay under `bank.read` (noted in ADR-061).
- **Identity change touching every session:** small diff, M1 permission suites rerun, property test that non-payroll effective permissions are unchanged.
- **Wrong payroll definitions:** in the pure engine and asked early; manual lines cover what defaults miss.

## Proposed ADR-061

Extended accounting (M8): milestone statements and invoices in `billing` with `source = 'milestone'` (one each per milestone, shared `SW` numbering, gross split by `billing-milestone@1` with the `project_work` rule, refused if VAT changed since the offer, linked back to sales in the same transaction, corrected as versions); `sales.milestone.write` only before due or invoiced; outgoing document email through `notifications.deliver` with attachments to "receives documents" contacts, client email as fallback, delivery rows as the log, no mailbox reading (OQ-20 default); `payroll` module (dated base salary, per-installation bonus credited by the accountant, manual leave, additions, deductions and withholdings, no tax rates in code, draft → approved → paid, XLSX for 1C and bank) (OQ-06); explicit-only permissions for `payroll.*` amending ADR-045, payroll audit rows without amounts; MSign deferred (OQ-14). Rejected: VAT on top of gross milestones; milestone lines inside the monthly client invoice (ADR-037); hard-coded tax rates; reading mailboxes; payroll in `billing`; salaries visible to the Global Admin by default.

## Acceptance criteria (for ROADMAP M8)

- [ ] A due milestone of a registered contract becomes one approved statement with a PDF act and one e-Factura invoice, however many times "Issue" is pressed; VAT follows the building type and net + VAT equals the milestone amount.
- [ ] Milestone statements are paid, allocated, bank-matched and shown in receivables like monthly ones; monthly generation, approval and close are unchanged for servicing statements.
- [ ] Milestones can be changed with a reason by `sales.milestone.write` holders until one is due or invoiced; then they are fixed.
- [ ] Accounting sends each client its approved statements (PDF) and invoice reference by email in the client's language; every send, resend and failure is logged; no email leaves inside a request.
- [ ] A payroll month is generated from base salaries and credited installations, gets leave, additions, deductions and withholdings, is approved, exported to XLSX (1C and bank sheets) and marked paid; approved and paid months can't change.
- [ ] Only users with an explicit `payroll.*` grant see payroll data: not roles, not the Global Admin by default, not the audit log, not `lift_readonly`.
- [ ] MSign recorded as deferred (ADR-061); no open critical or high security finding; ro, ru, en; axe clean in light, dark and on a phone.

## Questions for Max (default in brackets)

1. **OQ-06, what goes into a salary?** (Monthly base salary per person, dated; a fixed amount per completed installation for each installer the accountant credits; paid leave, other additions and deductions by hand per person and month.)
2. **Income tax, CNAS, CNAM:** calculated by the platform? (No: amounts are gross, the accountant enters withholdings as lines, net = gross − withholdings, employer contributions stay in 1C.)
3. **Base salary for part of a month:** (Calendar days of employment; leave doesn't reduce the base automatically.)
4. **Installation bonus:** (Full amount to each credited employee; the accountant ticks them, suggested from installation-task assignees.)
5. **Who sees salaries?** (Only people Max names, by explicit grant, by default the chief accountant; not management, admin or the Global Admin automatically.)
6. **Export format for 1C and FinComBank?** (One XLSX with a 1C sheet and a bank sheet; exact format once Max sends a sample.)
7. **Employee IBANs stored?** (Yes, only in payroll, only with `payroll.read`, never in audit rows.)
8. **Milestone amounts include VAT?** (Yes; VAT is split out by building type; a changed VAT rule stops issuing for a decision.)
9. **Milestone documents:** (A separate one-row act and e-Factura invoice per milestone, same `SW` numbering, dated when issued, due after the contract's payment terms.)
10. **Stage milestones due before Legal registers the contract:** (Wait for registration, then issue.)
11. **OQ-20, what should email do?** (Send statements and invoice references to clients from the platform, as a manual bulk action after upload; no mailbox reading; SMTP provider chosen at hosting, Mailpit until then.)
12. **Invoice PDF in the email?** (No; the email names the e-Factura series, number, total and due date and attaches the statement PDFs.)
13. **OQ-14, MSign:** (Deferred; acts keep being signed with MoldSign outside the platform.)

To verify during implementation: nodemailer attachments with the 120 s job expiry at 10 MB; whether `issueInvoices` needs the `source` key; the boundary lint accepts billing → sales; e-Factura's row code for installation work (OQ-04); whether `mv_milestone` needs a refresh on issuing.
