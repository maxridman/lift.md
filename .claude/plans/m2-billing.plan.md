# M2 · Servicing-to-accounting billing and field records from the QR page

Status: **confirmed by Max on 2026-12-12** ("confirm"), with ADR-049, the two dependencies and every default in the questions below (recorded in ADR-049).

- **Branch:** work starts from the M1 head (`claude/project-thread-uvz78f`, all M1 phases merged). PRs go to that branch until Max merges M1 into `main`.
- **Sources:**
  - [ROADMAP M2](../../docs/ROADMAP.md#m2-servicing-to-accounting-billing--field-records-from-the-qr-page): scope and acceptance criteria.
  - DATABASE sections 4 and 5; ARCHITECTURE sections 3.5 to 3.7, 5 and 7.1; TESTING sections 3, 5 and 6; SECURITY sections 2 and 7.
  - ADR-003 to ADR-009, ADR-017, ADR-021 to ADR-025, ADR-033 and ADR-037.

## What M1 already gives us

Nothing in this list is rebuilt.

- **Platform and worker:** the kernel (`authorize`, `runAction`, problem+json, outbox with relay and deterministic job ids, `idempotent()`, AES-GCM, clock), the worker with pg-boss, and the `Mailer`.
- **Register:** contracts carry `idle_fee_policy` and `idle_fee_params`, `payment_terms_days` (default 15), `client.document_locale` and `vat_payer_code`. Building types are set. Fee versions start on the 1st.
- **Documents:** `storeFile` (sniffs the type, hashes, audits) and `readStoredFile` over `ObjectStorage`, plus `PdfRenderer` on Gotenberg (the QR label sheet already uses it).
- **Servicing:** `qr_scan`, `/e/{token}` and the phone page `/m/elevators/[id]` with register data.
- **Audit:** the history card on entity pages (M1 phase 12).
- **UI:** `Timeline`, `NotificationBell` (shell only), `FormDrawer`, `ConfirmDialog`, DataTable and `MoneyInput`.
- **Dev seed:** `pnpm db:seed` (210 clients, 628 elevators).

## Scope

**In scope:** the ROADMAP M2 scope and deliverables, plus the M1 tech debt that PROGRESS assigns to M2:

- the period lock refuses fee edits in closed months;
- idempotency keys on forms before payments and statements;
- an admin alert when an outbox event gives up;
- the preview screens in the delete-zone.

**Out of scope:**

- the real e-Factura API user and the spike against `api-test.fisc.md` (needs Max's accountant);
- the parallel run and staging (Phase 5, ADR-033);
- HEIC conversion and video posters (question 6);
- an offline upload queue beyond retrying an upload that is in progress;
- `TaxpayerLookup` (after M2; manual entry stays);
- technician row scoping (M4/M5) and bank import (M3).

## Docs and code that disagree (fixed in the phase named)

1. **e-Factura submission level (phase 6).** DATABASE section 5 keys `efactura_submission` on a statement version. ADR-037 says there is **one invoice per client per month across all its elevators**. Proposed **ADR-049**:
   - new tables `billing.invoice` (client, month, version, status, totals, supplier reference) and `billing.invoice_statement` (the statement versions it covers);
   - `efactura_submission` points to the invoice version.
   Statements stay one per contract and month, and they are the receivable. Payments still go to statements (ADR-007).
2. **Presigned uploads (phase 3).** `ObjectStorage` has no presigned URL. `@aws-sdk/s3-request-presigner` is named in the M1 plan but not installed.
3. **`react-dropzone` (phase 3).** UI-COMPONENTS says `FileUploader` is built on it, but it is not installed. Plan: a native file input with `capture` and XHR progress, no new dependency; the registry row is corrected.
4. **Old files host (phase 3).** ARCHITECTURE and SECURITY still name `files.ops.lift.md`.
5. **SOAP library (phase 10).** ARCHITECTURE names node-soap; see the dependencies below.
6. **Statement numbering (phase 8).** Max's sample Forma 2 has no number, but `statement.number` requires `SW-YYYY-NNNNN` (OQ-22).

## New dependencies (search-first before adding)

| Package | Why | Alternative rejected |
|---|---|---|
| `@aws-sdk/s3-request-presigner` (same version as `client-s3`) | Presigned PUT and GET for 200 MB videos (ADR-022) | Uploading through the app (memory and timeouts) |
| `fast-xml-parser` 5.x | Builds the e-Factura XML and reads SOAP responses; pure JS, maintained | node-soap fetches the WSDL at run time and has a heavy dependency tree; the envelope with a WS-Security UsernameToken is about 60 lines. The architect agent confirms this in phase 10 |

- **Worker image only:** `libxml2-utils` (`xmllint`) for XSD validation, already planned in ARCHITECTURE section 7.1. Not an npm package.

## Phases

Each phase is test-first: the tests in the third column are written before the code. Each phase ends green on lint, types, i18n and its tests. Every mutation is audited in the same transaction, and every new export joins the permission coverage test.

| # | Phase | Tests first | Done when |
|---|---|---|---|
| 1 | **Billing foundation and the period lock.** Migration for `billing.vat_rule`, `billing_period` and `doc_sequence`. VAT rules seeded: commercial service fee 20 %; residential exempt with "Fără TVA (conform p.16 art.103 din CF RM)". `isPeriodLocked`; a `PeriodLockPolicy` port used by servicing and register, wired in `composition`. Register refuses fee changes in closed months. `useIdempotencyKey` in `@/ui` forms, honoured by `runAction`. VAT rule services (`billing.vat_rule.write`) | Overlapping VAT rules refused; a fee change in a closed month gives `period_locked`; the same idempotency key replays the first result; a VAT rule needs a legal basis | Lock and keys pass in integration |
| 2 | **Servicing records.** Migration for `idle_period`, `spare_part_charge`, `service_log_entry`, `service_log_file`. Record, end, confirm, reject and replace idle periods; record and approve parts; `addServiceLogEntry`; `getBillingInputs`; `getElevatorHistory` (keyset). Events `servicing.*.v1`. Carried from phase 1: `endCoverage`, `terminateContract` and `cancelContractUnitEntry` check the period lock (fail closed) | Overlap refused; one open period per elevator; approval needs a price; locked months refused; only confirmed, fee-affecting periods and approved billable parts reach `getBillingInputs`; history merges and pages | Services at least 85 % lines |
| 3 | **Built 2026-12-12 (see PROGRESS).** **Direct uploads.** `ObjectStorage` gains `presignPut`, `presignGet` and `getStream`; documents gains `beginUpload` and `completeUpload`; worker job `documents.verify-upload` checks size, SHA-256 and magic bytes before `verified`. `POST /api/v1/uploads`, `/uploads/{id}/complete`, `GET /api/v1/files/{id}`. CSP for the S3 public origin. `FileUploader`, `FileList`, `MediaGallery` in `@/ui`. `S3_PUBLIC_ENDPOINT` | 20 MB images and PDF, 200 MB MP4 and MOV; wrong type refused; hash mismatch rejected; no download before `verified`; download needs the owning permission; S3 test against RustFS | A 150 MB video goes from the browser to RustFS without passing through the app |
| 4 | **Built 2026-12-12 (see PROGRESS).** **Field records UI.** The phone page gains history, "add visit" with files, "stopped" and "back in service", "request part" (price optional). The desktop elevator page gains the servicing history. Office queues `/servicing/idle-periods` and `/servicing/parts` for the Head of Servicing | e2e on a phone in `ru`: a visit with a photo and a "stopped" report; e2e confirm and approve; axe in light and dark; buttons hidden without the permission | **Demo checkpoint 1** |
| 5 | **Built 2026-12-12 (see PROGRESS).** **Billing engine (pure)**, alongside 2 to 4. `computeStatement` (ARCHITECTURE section 5) and `buildInvoice(statements)`, grouping lines by unit price and VAT rule into a quantity. `engineVersion` and the canonical `inputsHash` | Every golden case in TESTING section 3, invoice grouping (5 lifts at one price = 1 line, quantity 5; an idle lift becomes its own line), the ARCHITECTURE 5.5 example; properties: invoice total = sum of statement totals, order does not matter. Lint proves the engine has no I/O | Engine at least 90 % lines; golden set ready for the accountant |
| 6 | **Statements, invoices, generation.** Migration for `statement`, `statement_version`, `statement_line` with immutability and state triggers, plus `invoice` and `invoice_statement` (ADR-049). `register.getBillableUnits(month)`. `generatePeriod` as a singleton worker job per month. Servicing events mark drafts for regeneration and approved statements `inputs_stale`. Checklist query | Non-draft lines immutable; one draft and one live version per statement; same hash writes nothing; a changed idle period regenerates only its draft; 214 contracts in under 30 s | Generation proven in integration. **Built 2026-12-12** (branch `claude/m2-statements`, migration 0023, `tests/integration/billing-statements.test.ts`) |
| 7 | **Billing period UI.** `/billing/periods`, `/billing/periods/[month]` (checklist, generate with live status, review with the change against last month and warning filters), `/billing/statements/[id]`, `/billing/settings/vat` | Approval blocked by unconfirmed idle periods, units without a fee or a missing VAT rule; warnings shown; axe | The accountant reaches "ready to approve". **Built 2026-12-12** (branch `claude/m2-statements`, `tests/e2e/billing.spec.ts`) |
| 8 | **Approval, numbering, PDFs.** Bulk `approveVersions` (ARCHITECTURE 5.6): gapless numbers, issue date (default the last day of the month), due date from `payment_terms_days`, frozen snapshot, invoice per client and month. Worker renders the Forma 2 statement in ro or ru per client through Gotenberg | Two approvals at once give gapless numbers; a changed hash refuses approval; approved versions can't change; the PDF holds the exemption wording or "TVA 20%" and renders Cyrillic; a missed PDF job retries | **Demo checkpoint 2** |
| 9 | **Close, reopen, corrections, notifications.** `closePeriod`, `reopenPeriod` with a reason, `createCorrection` and manual lines with a reason, supersede. In-app notifications (`notification` table, real `NotificationBell`): accounting hears about stale statements, admins about outbox give-ups | Journeys 6 (correction after reopen) and 7 (`period_locked`); a stale statement notifies; a correction keeps payment allocations | ADR-025 lock rules proven. **Built 2026-12-12** (branch `claude/m2-close`, ADR-053, `tests/integration/billing-close.test.ts`, `notifications.test.ts`) |
| 10 | **Built 2026-12-12 (see PROGRESS, ADR-054; XLSX export and the PDF attachment deferred).** **e-Factura adapter and fallback.** Invoice to XML mapper; official XSD vendored with its source and date; SOAP adapter (WS-Security, timeouts); fake with scripted timeouts. `efactura.post` in batches of 20 with reconcile before retry; status sync. Settings form for the API user (encrypted credential). XLSX/XML export with "mark exported" | XML valid against the XSD; a timeout then a retry creates exactly one invoice in the fake; a rejection notifies; the password never appears in logs or audit; the month closes with exported statements | Works against the fake; the real test server waits for the API user |
| 11 | **Built 2026-12-12 (see PROGRESS, ADR-055).** **Payments and receivables.** `recordPayment`, `allocatePayment`, void and reverse, client credit. `/billing/payments`, `/billing/receivables` (paid, partial, unpaid, overdue). Servicing sees who has paid, not the lines. Overdue scan; nightly `paid_bani` check; XLSX export | Over-allocation refused; a double submit with one key records one payment; another client's statement refused; overdue follows the injected clock; journeys 5 and 8 (`ru`) | **Demo checkpoint 3** |
| 12 | **Built 2026-12-12 (see PROGRESS, ADR-056; preview screens kept as test fixtures).** **Hardening and parallel-run readiness.** Journeys 3 to 8, permission coverage, security and database reviews, `db:seed` with idle periods, parts and a generated month, `pnpm billing:reproduce`, a comparison export for the parallel run, success-metric baselines, preview screens deleted, docs synced | All green in CI; reproducing every seeded version gives the same lines | Every M2 criterion mapped below |

**Order and PRs:** PR A: phases 1 and 2. PR B: 3 and 4. PR C: 5 to 7. PR D: 8 and 9. PR E: 10 and 11. PR F: 12. Phase 5 can start alongside phase 2; phase 6 needs 2 and 5; phase 10 needs 8; phase 11 needs 6.

## Local demo checkpoints (Windows, Docker Compose `demo` profile)

1. **After phase 4:** scan a sticker on the phone over Wi-Fi, add a visit with a photo and a short video, report "stopped", request a part; confirm and approve them in the office. The history shows everything and nothing reaches billing unconfirmed. Phone uploads need the S3 public origin reachable from the phone (LOCAL-DEMO gets the steps).
2. **After phase 8:** generate a month on the demo register, read the checklist and the review, approve in bulk, open the ro and ru PDFs. The accountant compares the layout with today's Forma 2.
3. **After phase 11:** close a month with "exported", reopen and correct a statement, record and allocate a payment, watch the receivables, upload to the fake e-Factura.

## Docs that move with the code

| Phase | Docs |
|---|---|
| 1 | DATABASE 5 (built tables), SECURITY 2 (VAT rule rights), FRONTEND-ARCHITECTURE 3 (idempotency keys), PROGRESS known issues |
| 2 | DATABASE 4, ARCHITECTURE 4.2 (servicing API, events, ports) |
| 3 | ADR-022 amended, SECURITY 7 (CSP, uploads), API, DEPLOYMENT (env), UI-COMPONENTS |
| 4, 7 | FRONTEND-ARCHITECTURE 2 (routes), UI-COMPONENTS (`ChecklistPanel`) |
| 5 | TESTING 3 (golden list as built) |
| 6 | ADR-049, DATABASE 5 and the ER diagram, ARCHITECTURE 4.2 and 5 |
| 8, 9 | DATABASE (notifications), ARCHITECTURE 3.5 (queues), API (problem codes) |
| 10 | ARCHITECTURE 3.7 and 7.1 (SOAP choice), SECURITY 7 (credentials), DEPLOYMENT (xmllint) |
| 12 | TESTING 4 and 5, PROGRESS, ROADMAP ticks |

## Verification for each acceptance criterion

| ROADMAP M2 criterion | Proved by |
|---|---|
| Visits with photos and videos, stopped and back in service, part requests from the QR page and the office; history shows all | Phase 2 integration; phase 3 uploads; e2e phone and office specs |
| Confirm or reject idle periods, approve parts; no overlap; nothing unconfirmed billed | Phase 2 constraint tests; phase 6 "unconfirmed idle is not billed" |
| One draft per active contract in under 30 s; unchanged inputs change nothing | Phase 6 generation test (214 contracts, hash no-op) |
| Golden cases pass, accountant signed off | Phase 5 golden suite; **sign-off by the accountant, recorded in PROGRESS** |
| Blocking checklist | Phase 7 checklist test and e2e |
| Gapless numbers, PDFs ro/ru, approved versions immutable | Phase 8 concurrency, trigger and PDF tests |
| Stale after approval with a notice; locked after close until reopen | Phase 9 journeys 6 and 7 |
| e-Factura drafts without duplicates after timeouts, or exported; close either way | Phase 10 fake and XSD tests. **Real test server needs the API user** |
| Payments allocated; receivables; servicing sees who paid | Phase 11 tests, journeys 5 and 8 |
| Parallel run, two clean months | **Max and accounting on staging after Phase 5** (ADR-033); phase 12 provides the comparison export and `billing:reproduce` |
| Success-metric baselines | Phase 12 records them; targets wait for OQ-23 |

The bold items can't be proved in the sandbox. They stay open, not ticked, and don't block the build.

## Risks

- **e-Factura details unknown** (OQ-04: exempt VAT code, zero lines, rounding, corrections): build to the XSD and the fake, keep VAT codes as data, make a rounding change a new `engineVersion` (ADR-003), and keep the export fallback so a month can close without the API.
- **Invoice VAT vs SFS checks:** if SFS recomputes VAT per line as quantity × price × rate, the sum of statement VAT can differ by 1 ban. The spike checks it; a property test bounds the gap.
- **Phone uploads in the local demo** need the S3 origin reachable from the phone; the demo guide covers it.
- **Size:** M2 is as large as M1. PRs A and B are a natural first review.
- **Golden set without the accountant:** expected values are hand-computed from ARCHITECTURE section 5; a change after sign-off needs a reason.

## Decided (ADR-006, ADR-025, ADR-037)

- One statement per contract per month with a row per elevator; one invoice per client per month.
- The fee is fixed unless a confirmed stopped period reduces it; the idle policy defaults to pro-rata by calendar day, settable per contract.
- Residential fees carry "Fără TVA (conform p.16 art.103 din CF RM)"; commercial fees carry 20 % VAT.
- Drafts go directly to SFS SOAP; signing stays in e-Factura. Legal entity SRL „Augustelift”.
- Period lock at close; reopen needs a permission.

## Still open (defaults used, per DECISIONS)

| # | Default used | Blocks |
|---|---|---|
| OQ-03 | Fees and parts stored net; part VAT rules entered by the accountant; a missing rule blocks approval | M2 sign-off |
| OQ-04 | Build to the XSD; exempt code, rate limits and corrections from the spike; until then a correction = cancel the draft in e-Factura by hand plus a new version | e-Factura part only |
| OQ-22 | Internal `SW-YYYY-NNNNN`, printed small in the footer | PDF sign-off |
| OQ-23 | M2 records baselines only | M2 sign-off |
| Tax point | VAT rule in force on the last day of the month (ARCHITECTURE 5.4) | none |

## Questions for Max (default in brackets)

1. When can the accountant create the e-Factura API user for the test server? (Build against the fake and the XSD; run the spike as soon as the user exists.)
2. Does one invoice per client and month cover all that client's maintenance contracts? (Yes; installation contracts get their own invoices later.)
3. Should the statement print an internal number, though today's form has none? (`SW-YYYY-NNNNN`, small, in the footer.)
4. Issue and due dates? (Issue on the last day of the month; due 15 days later, from the contract.)
5. Do elevators stopped all month stay on the statement? (Yes, at 0 lei with the reason, but left off the e-Factura invoice.)
6. iPhone photos (HEIC) and video previews? (Store as they are, no conversion; HEIC downloads, video plays without a thumbnail.)
7. Cut-off for servicing to confirm stopped periods? (The 2nd working day of the next month, shown on the checklist.)
8. Attach the statement PDF to its e-Factura invoice? (Yes.)
