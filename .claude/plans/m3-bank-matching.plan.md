# M3 · Bank payment matching

Status: **posted to Max on 2026-12-12 and being built** under his instruction "Keep going including m4" (continue M3 and M4 without waiting; post each plan as it starts). Two things wait for Max: the PDF text-extraction dependency (phase 5) and the questions at the end, which use their defaults until he answers.

- **Branch:** `claude/m3-bank` off the M2 head (`claude/project-thread-uvz78f`, M0 to M2 merged). PRs go to that branch, one every 2 to 3 phases.
- **Sources:**
  - [ROADMAP M3](../../docs/ROADMAP.md#m3-bank-payment-matching): scope, deliverables and acceptance criteria.
  - ARCHITECTURE: section 3.3 (bank → billing, register), 3.5 job table (`bank.ingest-file`, `bank.match`, `bank.pull-api`, `bank.consent-expiry`), 4.2 bank row, 7.2 (`BankFeed`, `NormalizedBankTransaction`, matching rules).
  - DATABASE: section 5 payments (migration `0028`, ADR-055), section 8 bank outline.
  - ADR-010, ADR-037 (bank part of OQ-05), ADR-047, ADR-054, ADR-055, ADR-056.
- **The only real sample** is one FinComBank daily statement PDF in Russian ("Выписка по счету"). It stays outside Git. Tests use anonymized fixtures made from it (phase 2).

## What M0 to M2 already give us

Nothing in this list is rebuilt.

- **Kernel and worker:** `authorize`, `runAction`, problem+json, outbox with relay and deterministic job ids, `idempotent()`, `useIdempotencyKey` on forms, `actionLimiter`, the clock, pg-boss, and `systemActor(..., { onBehalfOf })` (ADR-047).
- **Import pattern:** `register/service/import.ts` does upload by server action, then a worker dry run, then a commit on the user's behalf (batch states, `lockImports`, `failImportValidation`, `/register/import` screens). M3 copies this shape; it does not share code with it.
- **Files:** `documents.storeFile` (sniffs the type with `pdf` allowed, hashes, audits, private bucket, download through `/api/v1/files/{id}` with the owner's permission) and `readStoredFile`.
- **Money:** `platform/money.parseMoney` already parses "179 376,60" into bani and refuses ambiguous input.
- **Register:** `client.idno` (unique), `client_bank_account.iban` (unique, MD check), `normalizeIban`, `isValidIban`, `checkIdno`, `normalizeIdno`, `addBankAccount`, `searchRegister`. **Not built:** a lookup of clients by IBAN/IDNO.
- **Billing (ADR-055):** `billing.payment` has `source` `manual`/`bank_feed`, `bank_transaction_id` (UNIQUE), and a nullable `client_id` that can be set once; `recordPayment`, `allocatePayment`, `reverseAllocation`, `voidPayment`, pure `planOldestFirst`; lock order payment first, then statements in id order; receivables visible through `billing.receivables.read`; `efactura_submission.seria`/`number` set when e-Factura assigns them (ADR-054).
- **UI:** `DataTable`, `FilterBar`, `SchemaFormDrawer`, `FormDrawer`, `ConfirmDialog`, `StatusBadge`, `MoneyText`, history card, `NotificationBell`.

## Scope

**In scope:** the `bank` module (own accounts, imports, transactions, suggestions, match decisions, expense categories, counterparty rules); the FinComBank PDF statement parser behind a file-adapter interface; a pure matching engine; the billing bridge (bank payment create and void, idempotent); a register lookup by IBAN/IDNO; import, queue and settings screens in ro, ru and en; synthetic demo data for the Railway demo.

**Out of scope:** the Salt Edge / Berlin Group adapter, consent screens, `bank.pull-api` and `bank.consent-expiry` (optional phase 9, only if Max asks and PSD2 access is confirmed, ADR-010); 1C ClientBankExchange, MT940, CSV and XLS parsers until FinComBank gives a sample (about a day each, question 1); multi-currency accounts; reminders to clients, 1C reconciliation and cash-flow reports (M7/M8); typing in e-Factura numbers for XML-exported invoices (question 4).

## Docs and code that disagree (fixed in the phase named)

1. **Formats (phase 2):** ARCHITECTURE 7.2 lists `xls | xlsx | csv | 1c_exchange`; the only export we have is a PDF. New list: `fincombank_pdf`, with `1c_exchange` and `mt940` reserved.
2. **Transaction shape (phase 1):** `NormalizedBankTransaction` gains document number ("Док. №"), booked timestamp ("Проведено") and counterparty BIC. The document number is needed for de-duplication.
3. **Dedup key (phase 1):** DATABASE 8's sha256(account, date, amount, counterparty IBAN, purpose) collapses two identical payments on one day. New key adds direction and document number (or an occurrence ordinal when a format has none).
4. **Payment bridge (phase 6):** ARCHITECTURE 7.2 says auto-match goes "via `billing.recordPayment`", which takes neither `source` nor `bank_transaction_id`. A new billing export, `recordBankPayment`, is added.
5. **Re-matching after a void (phase 6):** `billing.payment.bank_transaction_id` is `UNIQUE`, so a voided wrong match blocks the bank line for ever. Migration `0031` makes it a partial unique index `WHERE voided_at IS NULL` (ADR-057 amends ADR-055).
6. **Lock order (phase 6, docs only):** DATABASE section 5 says "statement, then payment"; ADR-055 and the code lock payment first. The DATABASE text is corrected.
7. **Reference to match (phase 3):** clients quote the **e-Factura number** (for example `EBO1234567`), not `SW-YYYY-NNNNN`. Both are matched; an e-Factura number is compared with its invoice's outstanding amount.
8. **Text files (only when a 1C/MT940 parser lands):** `documents.AllowedType` has no text type yet.

## New dependency (search-first done; Max's approval needed)

| Package | Why | Alternatives |
|---|---|---|
| **`unpdf` 3.1.0** (MIT, unjs, wraps Mozilla pdf.js, no native deps). **Proposed.** | Text items with x/y positions from the statement PDF, in the worker only | `pdfjs-dist` 6.5.438 (Apache-2.0) directly: same engine, more set-up. `poppler-utils` `pdftotext -layout` in the worker image: adds an OS binary and a child process. |

- **Containment:** one wrapper, `src/integrations/bankfeed/file/pdf-text.ts`, is the only importer (eslint `no-restricted-imports`). Limits: 5 MB, 30 pages, 10 s, no font or network loading, `isEvalSupported: false`.
- **Runs before approval:** phases 1, 2, 3, 4, 6 and 7, against a `PdfTextExtractor` port whose fake returns fixture lines.
- **Waits:** phase 5 (the real extractor), the demo checkpoint and `bank:check-sample`.
- **New env vars:** none in phases 1 to 8.

## Data model (migration `0030_bank_foundation`; billing change in `0031`)

Schema `bank`, touched only by `src/modules/bank/db/`.

| Table | Key columns | Guards |
|---|---|---|
| `bank_account` | id, iban UNIQUE (MD check), currency `MDL`, label, bank_bic, archived_at | lift.md's own accounts. An import for an unknown IBAN is refused (`unknown_bank_account`). |
| `bank_import` | id, file_id, file_sha256, format, bank_account_id, period, opening/closing bani, credit/debit totals and counts, status `queued→parsing→parsed→committing→committed \| failed`, preview jsonb, new/duplicate counts, error_code, created/committed by/at | Status only moves forward. The same file again is `duplicate_file`. |
| `bank_transaction` | id, bank_account_id, import_id, source, external_id, document_number, booking_date, booked_at, direction, amount_bani > 0, counterparty name/iban/bic/idno, purpose, raw jsonb, dedup_hash UNIQUE, status `unmatched \| suggested \| matched \| categorized` | Only `status` changes. No delete or truncate. |
| `match_suggestion` | id, bank_transaction_id, rank, rule, client_id, plan jsonb, expense_category_id, engine_version, status `open \| accepted \| rejected \| superseded` | Replaced on re-match, never deleted. |
| `transaction_match` | id, bank_transaction_id, kind `client_payment \| category`, client_id, payment_id, expense_category_id, rule, auto, decided by/at, reversed by/at, reverse_reason | One active match per transaction; reversal fields all or none; only the reversal is an update. |
| `expense_category` | id, code UNIQUE, name ro/ru/en, applies_to `debit \| credit \| both`, archived_at | Seeded: bank fees, salaries, taxes and contributions, suppliers and materials, rent and utilities, transport and fuel, own-account transfer, loans, refunds, other expense, other income. |
| `expense_rule` | id, category_id, counterparty_iban, counterparty_idno, purpose_contains (plain text), created by/at, archived_at | At least one matcher set. |

`0031_billing_bank_payment` (billing's own `db/`): replace `UNIQUE (bank_transaction_id)` with `payment_bank_tx_active ... WHERE voided_at IS NULL`.

## Permissions

| Code | Allows | Default roles |
|---|---|---|
| `bank.read` (sensitive: debits show salaries and personal IBANs) | imports, transactions, matches | accounting, management, admin (question 6) |
| `bank.import` | upload and commit statement files | accounting, admin |
| `bank.match` | confirm, reject or reverse client matches; match by hand (billing also checks `billing.payment.write`) | accounting |
| `bank.expense.assign` | give or clear a category | accounting |
| `bank.settings.write` | own accounts, categories, counterparty rules | accounting |

Servicing gets nothing new; it sees payments through `billing.receivables.read`.

## Jobs and events

| Job | Trigger | Does |
|---|---|---|
| `bank.ingest-file` | `bank.import.requested.v1` | Extract text, detect format, parse, reconcile, mark duplicates, write the preview. 0 retries. |
| `bank.commit-import` | `bank.import.commit_requested.v1` | On the user's behalf: insert `ON CONFLICT (dedup_hash) DO NOTHING`, emit `bank.transaction.ingested.v1`. |
| `bank.match` | `bank.transaction.ingested.v1` | Run the engine on new rows, write suggestions, apply rule 1 on the committer's behalf. |
| `bank.rematch` | `billing.statement.approved.v1` + daily 06:00 Chișinău | Refresh suggestions of open credits from the last 180 days. |

Event `bank.transaction.matched.v1` is emitted for M7 reporting.

## Code layout

- `src/modules/bank/`: `index.ts`, `ports.ts` (`StatementFileParser`, `PdfTextExtractor`, `BankFeed`), `schemas.ts`, `db/`, `engine/` (pure: `dedup`, `reconcile`, `references`, `match`, `expense-rules`), `service/`, `ui/`.
- `src/integrations/bankfeed/file/`: `pdf-text.ts` (phase 5), `fincombank-pdf.ts` (pure parser over text lines), `detect.ts`, `fake.ts`.
- `src/platform/identifiers/`: IBAN/IDNO helpers move here from register (register keeps re-exporting) so the bank engine stays pure.
- Routes `src/app/[locale]/(app)/bank/{imports, imports/[id], transactions, settings/accounts, settings/categories}`; worker `src/worker/handlers/bank.ts`.

## Phases

Each phase is test-first, ends green on lint, types, i18n and its tests, audits every mutation in the same transaction, and adds new exports to the permission coverage test. Reviewers: `database-reviewer` on 1 and 6; `security-reviewer` on 2, 4, 5 and 6; `typescript-reviewer` on every phase.

| # | Phase | Proved by (tests first) | Notes |
|---|---|---|---|
| 1 | **Bank foundation.** Migration `0030`, `bank.*` permissions, module skeleton and ports, identifiers to `platform/identifiers`, own-account services and `/bank/settings/accounts`, nav entry behind `bank.read`. | Immutable transactions; no delete; one active match; invalid IBAN refused; category seeds idempotent; permission coverage. | No dependency. |
| 2 | **Statement parsing (pure).** `fincombank-pdf.ts` over text lines: header, summary table, totals, debit/credit registers with labelled fields. `reconcile.ts`, `dedup.ts`, `detect.ts`. Anonymizer script runs locally on the real PDF and writes `tests/fixtures/bank/*.lines.json` (names, IBANs, IDNOs, numbers and amounts replaced, totals kept consistent), reviewed before commit; hand-made variants for edge cases. | Parse equals expected; any mismatch fails with `statement_unbalanced`; identical payments with different doc numbers give two hashes; parser ≥ 90 % lines. | No dependency; extractor faked; strict parser. |
| 3 | **Matching engine (pure).** References (e-Factura `EBO…`, `SW-YYYY-NNNNN`, "Nr. X", "f/n", contract numbers, IDNOs). Rules: **R1 auto** (one reference, one client, exact outstanding, payer not a different known client); **R2 suggest** (reference, amount differs); **R3 suggest** (payer IBAN/IDNO identifies the client; exact statement, invoice or oldest-first prefix, else credit); **R4 none**. Debit rules IBAN > IDNO > purpose text. | Rule tables from anonymized lines; properties (auto never with two clients or 1 ban off; never over-allocates); engine ≥ 90 % lines. | Mirrors `billing/engine`. |
| 4 | **Import pipeline.** `startBankImport` (server action), `bank.ingest-file`, commit on the user's behalf under an advisory lock per account. `/bank/imports` and `/bank/imports/[id]`. | Same file twice adds nothing; overlapping statements add only new lines; foreign account and unbalanced file refused; lost permission writes nothing; e2e in `ru`. | Fake extractor. **Acceptance 1.** |
| 5 | **PDF text extraction (waits for `unpdf` approval).** Line grouping by y, ordering by x, limits and timeout; synthetic PDF fixture rendered once via Gotenberg; local `pnpm bank:check-sample <path>` prints counts and totals only. | Round trip equals the lines fixture; malformed, oversized, renamed or encrypted PDFs refused; worker image builds. | Real-PDF fidelity only checked locally by a person. |
| 6 | **Matching service and billing bridge.** Register client lookup by IBAN/IDNO; billing `findOpenByReferences`, `listOpenStatementsForClients`, `recordBankPayment` (idempotent per bank line) and `0031`; bank `runMatching`, `confirmSuggestion`, `matchManually`, `rejectSuggestion`, `reverseMatch` (voids the payment), `assignCategory`. Lock order bank line → payment → statements. | Confirm twice or retry gives one payment; void then re-match works; concurrent confirm gives `already_matched`; no statement gives credit; audit rows in both modules in one transaction; receivables show the payment. | **Acceptance 2 and 3.** |
| 7 | **Queue and categories UI.** `/bank/transactions` (tabs To review, Unmatched, Matched, Debits), detail drawer with one-click confirm, match by hand, remember IBAN, category with "remember for this counterparty", reverse with reason, history; `/bank/settings/categories`. | e2e in `ru` and `ro`; hidden buttons still refused server-side; axe light and dark; i18n check. | **Demo checkpoint** (needs phase 5). |
| 8 | **Hardening and demo data.** Seed: fake own account, synthetic statements matching seeded statements, expense rules. Coverage gate 90 % for `bank/engine` and the parser. Full reviews; docs; PROGRESS. | CI green; demo on crm.lift.md with synthetic files only. | No real bank file reaches Railway. |
| 9 | **Optional: Salt Edge / Berlin Group sandbox adapter.** | Fake feed: paging, 429, expired consent, dedup by `external_id`. | Only if Max asks. |

**PRs:** A = phases 1 to 3; B = 4 and 5 (5 joins after approval); C = 6 and 7; D = 8.

## Demo checkpoint (after phase 7, with 5)

Upload the synthetic statement and read the reconciliation; commit. The exact `EBO…` payment is already matched and its statement shows paid in receivables; the IBAN-only payment is confirmed with one click; the unknown payer is matched by hand and its IBAN remembered; the bank fee gets "Comision bancar"; a wrong match is reversed with a reason; re-uploading adds nothing. Then the accountant runs `bank:check-sample` on a real statement locally.

## Docs that move with the code

1: DATABASE (bank section), SECURITY (`bank.*`), ARCHITECTURE 4.2 and 7.2, ADR-057. 2–3: TESTING (fixtures, anonymization, 90 % gate), ARCHITECTURE 7.2 rules. 4: API problem codes, FRONTEND routes, ARCHITECTURE jobs. 5: ARCHITECTURE stack, DEPLOYMENT, ADR-058, SECURITY (PDF limits). 6: DATABASE 5 (`0031`, lock order), ARCHITECTURE exports and events. 7: UI-COMPONENTS if a new composite is needed. 8: TESTING journeys, PROGRESS, ROADMAP, LOCAL-DEMO.

## Verification per acceptance criterion

| ROADMAP M3 criterion | Proved by |
|---|---|
| Each format imports; re-import gives no duplicates | Phase 4 integration; phase 5 synthetic round trip. **Real PDF: `bank:check-sample` run locally, recorded in PROGRESS.** |
| Exact-amount numbered credits auto-match; identified credits one click; rest unmatched | Phase 3 tables and properties; phase 6 integration; phase 7 e2e. **Real auto-match rate known only after weeks of real statements.** |
| Debits categorized; every decision audited | Phase 6 audit assertions; phase 7 e2e |
| Matching rules 90 % lines with anonymized real samples | Phase 3 coverage gate. **Only one real day exists (question 2).** |

## Risks

- PDF layout drift: strict parser plus reconciliation fails the whole import with a code instead of importing wrong numbers; a 1C/MT940 export removes the risk.
- One real sample: R1 stays strict; more days requested.
- Real data in fixtures: anonymized before entering the repo, human and security review; the real PDF never goes to CI, Railway or any outside AI provider.
- Salaries and personal IBANs in debits: `bank.read` is sensitive and not given to servicing.
- Cross-module transaction: one lock order (bank line → payment → statements).
- Payer is not the client (building administrators): R1 blocks only when the payer is a different known client.

## Decided

File import first behind the port (ADR-010, ADR-037); upload by server action with dry run and commit in the worker (ADR-047); payments to statements, rest as client credit, voids with a reason (ADR-055); only R1 automatic, every decision audited. **Proposed ADR-057:** PDF first behind `StatementFileParser` with strict reconciliation, the new dedup key, billing payment only once a client is known, `recordBankPayment` and the partial unique index, lock order, `bank.*` permissions. **ADR-058:** the extractor, after approval.

## Questions for Max (default in brackets)

1. Can FinComBank internet banking export XLSX, CSV, XML, MT940 or 1C "ClientBankExchange"? A sample of each, please. (Build on the PDF; add a format within a day of a sample.)
2. Can you share 10 to 20 more daily statements (kept outside Git, anonymized before use)? (Build on the one sample; R1 stays strict.)
3. A payment quoting our invoice number with the exact amount from an unknown payer (e.g. a building administrator): match automatically? (Yes, unless the payer is a different known client.)
4. Type in e-Factura numbers for XML-exported invoices so payments citing them auto-match? (No in M3; those get an IDNO/IBAN suggestion.)
5. A credit without reference: apply to oldest statements or keep as credit? (Apply when the amount matches exactly, otherwise credit; "oldest first" is one click.)
6. Who may see bank lines? (Accounting, management, admin see; only accounting matches and categorizes.)
7. Are the seeded expense categories right; auto-categorize recurring debits? (Seeded list; every debit needs a click, with "confirm all suggestions".)
8. Build the Salt Edge sandbox adapter in M3? (No; optional phase 9 if you ask.)
