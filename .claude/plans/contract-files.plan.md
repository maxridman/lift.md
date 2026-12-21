# Plan: contract files in the CRM and the bulk load of signed maintenance contracts

Status: proposed 2026-12-21, awaiting Max's confirmation. Thread "Import existing company documents into CRM".

Real documents stay in project files (`/mnt/project-files/real-data/2026-12-21-contracts/`), never in Git. This plan names no client.

## Why

Max (2026-12-21) gave an archive of the company's documents (835 files: maintenance contracts, letters, repair contracts, schedules) and asked to take only the maintenance contracts into the CRM, and asked whether a contract file can be uploaded per client or elevator today. It cannot: `register.contract.scan_file_id` exists but nothing writes or shows it, and `documents.file_link` is unused. Only the elevator photo can be uploaded.

Max's rule (2026-12-21): **the November statements of works are the source of truth** for clients, contract numbers and prices ("Ориентируемся по актам - там правильные данные и актуальные номера договоров"). The archive therefore creates no clients, contracts or prices. It only supplies the files for the contracts that the register import ([real-data-import.plan.md](real-data-import.plan.md), file `real-register-import-v3.xlsx`) creates.

## What the archive gave (analysis done, scripts in `real-data/scripts/contracts/` in project files)

- 620 of the 835 files are maintenance contracts (drafts, versions and PDF copies included), about 370 distinct contract numbers, 88 files with no readable number.
- Of the 208 contracts in the November acts, **180 have a file in the archive**; 120 of them state exactly the same monthly sum as the acts. 28 contracts in the acts have no file (listed in `dogovory-iz-arhiva-v1.xlsx`).
- Files for contracts not in the acts (former clients, superseded versions, 4 new 2026 contracts) are not loaded, following Max's rule.

## Scope

1. **Contract documents on the contract page.** A "Documents" card: drag and drop or pick one or more files (PDF, DOC, DOCX, ODT, JPG, PNG; existing upload limits and malware scan), list with name, date and who added it, view a PDF in the existing in-CRM viewer, download, remove (with audit). One file can be marked "signed copy"; it is shown first.
2. **Where else they show.** Client page: the documents of each of the client's contracts, grouped by contract. Elevator page: a link to its contract's signed copy.
3. **Bulk upload.** Register > Import gets a "Contract files" tab: drop many files at once. Each file name must start with the contract number (`708 - ....pdf`); the page shows a preview (matched, unknown number, contract already has a signed copy) and attaches the matched files on confirm. Nothing is attached before confirm.
4. **Prepared files (outside the repo).** For each of the 180 contracts: the newest signed PDF if there is one, otherwise the newest Word version converted to PDF (marked "signed copy" only when it is a signed PDF), plus the newest editable Word file. Named by contract number, in one folder in project files, with a list of what was picked and of the 28 contracts with no file.

Not in scope: reading contract data into the register (Max's rule), older versions, letters and other documents, OCR of the 3 scanned PDFs and 17 photos.

## Design

- **Table** `register.contract_file` (owned by the register module): `file_id` primary key and FK to `documents.file`, `contract_id` FK, `is_signed_copy` boolean (at most one live signed copy per contract, partial unique index), `created_at/by`, `removed_at/by` (soft remove; the audit keeps both). `register.contract.scan_file_id` is dropped in the same migration after checking it is empty (it is never written in code).
- **Upload policy** `CONTRACT_FILES`: owner module `contracts`, types pdf, doc, docx, odt, jpg, png, through the existing `beginUpload` / `assertAttachable` flow and the `@/ui` file uploader. No new dependency and no zip handling: the browser sends the files one by one.
- **Permissions:** `register.contract.files.read` to see and download contract files (default: every office role; not `technician` or `installation`, who see only their assigned lifts), and `register.contract.files` to add, mark and remove them and to use the bulk tab (default: `admin`, `accounting`, `management`). Global Admin holds both. File downloads go through the composition `fileAccess` for owner `contracts`.
- **Services** (`modules/register/service/contract-files.ts`): `attachContractFiles`, `setSignedCopy`, `removeContractFile`, `listContractFiles`, and a pure matcher `planContractFileUpload` (leading contract number in the file name, exact match on the CRM contract number including `/` and the `-2` suffixes of the import). Each service takes `ActorContext`, authorizes first and writes an audit row in the same transaction.
- **UI** from `@/ui` only (file uploader, table, PDF viewer, confirm dialog) with loading, empty, error and disabled states; strings in ro, ru and en.

## Steps

1. Max confirms this plan; ADR with the next free number at build time; ROADMAP acceptance criteria as below.
2. Tests first: matcher unit tests (numbers with `/`, `-2`, spaces, unknown numbers, duplicates), service integration tests on real Postgres including RBAC and audit rows.
3. Migration, db layer, services; `database-reviewer`.
4. Contract page card, client and elevator page links; component tests.
5. Import > Contract files tab; e2e: drop 3 files, preview, confirm, files visible on the contract.
6. Help articles (contract page, register import) in ro, ru and en with shots, a CRM update file, docs: DATABASE, SECURITY, FRONTEND-ARCHITECTURE, PROGRESS.
7. Reviews: `typescript-reviewer`, `security-reviewer` (files and permissions), `verification-loop`.
8. Go-live order with Max: repository back to private, register import v3, then Max drops the prepared folder on Import > Contract files.

## Acceptance criteria

1. A user with `register.contract.files` uploads a PDF on a contract page and sees it listed and viewable; a user without it sees no upload control and gets a 403 from the API; a technician cannot list or download contract files.
2. At most one live signed copy per contract (database constraint test).
3. Bulk tab: after the v3 import, the prepared folder previews as 180 contracts matched and 0 unknown numbers; confirm attaches them; dropping the same folder again attaches nothing twice.
4. Every add, mark and remove writes an audit row (integration test).
5. All quality gates pass: lint, format, typecheck, i18n, sql check, unit, integration, build, e2e for the new flow.

## Risks

- Real client documents on crm.lift.md (the only environment), protected by sign-in with email codes. The repository must be private again before real data is loaded (Max, 2026-12-20).
- Storage: about 180 PDFs plus Word files, under 150 MB; fits the existing bucket and backups.
- File names with Romanian or Cyrillic characters: the stored name keeps the original (`safeOriginalName`).
