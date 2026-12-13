# M1 feature · Company directory from the state register (ASP)

Status: **in progress.** Max moved it out of M1 on 2026-12-12 (11:39 Chisinau) as its own milestone after Phase 5 ([ADR-046](../../docs/DECISIONS.md#adr-046)); on 2026-12-13 ("Company directory finalize") he decided to build it now ([ADR-062](../../docs/DECISIONS.md#adr-062)). Steps 1 to 5 are ported onto the platform on branch `claude/companydir` (from draft PR #5, migration `0053`); steps 6 and 7 are built (2026-12-13); step 8 remains.

- **Date:** 2026-12-12.
- **Asked by:** Max, 2026-12-12: "sync it with our platform lift.md to build a proper search engine when adding or searching for a company, also to check its [status]".
- **Fits into:** [M1](m1-access-register-qr.plan.md) as an extra phase, **9b**, between phase 9 (register UI, done) and phase 10 (files and XLSX import). See "Integration review" below. It is not in the PRD yet; confirming this plan adds it to ROADMAP M1 as an extension (see "Docs that move with the code").
- **Sources:**
  - the ASP open-data page `https://www.asp.gov.md/ro/date-deschise/date-statistice/company`, which publishes an updated file every week;
  - the sample file `company.xlsx` that Max shared on 2026-12-12 (snapshot "starea pînă la 07.12.2026", 38.8 MB), profiled below;
  - ARCHITECTURE sections 2 and 4.2, the module-boundary, database and security rules, ADR-028 (no extra hosted services), ADR-033.

## Why

- **Adding a client** today means typing the name, IDNO and address by hand. The state register already has them.
- **Duplicates and typos** in IDNO break e-Factura and bank matching (`resolveClientByIban/Idno`). Picking the company from the register avoids both.
- **Checking a client:** a client that gets a liquidator, goes insolvent or is liquidated is a billing and debt risk. Today nobody notices until payments stop.

## What the sample file contains

Profiled on 2026-12-12 with a streaming reader (about 20 s for the whole file).

| Item | Finding | Consequence |
|---|---|---|
| Sheets | `Company` (data), `Clasificare nelicenţiate` (2,128 CAEM codes, versions 1 and 2), `Clasificare licenţiate` (110 licensed activities) | Import all three; the two lookup sheets name the activity codes |
| Layout of `Company` | Row 1 is a title that holds the snapshot date ("starea pînă la 07.12.2026"); row 2 is the header; data starts on row 3 | The snapshot date is read from row 1; the header is checked by name |
| Columns | `IDNO/ Cod fiscal`, `Data înregistrării`, `Denumirea completă`, `Forma org./jurid.`, `Adresa`, `Codul unităţii administrativ-teritoriale (CUATM)`, `Lista conducătorilor (cu indicarea rolurilor)`, `Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)`, `Genuri de activitate nelicentiate`, `Genuri de activitate licentiate`, `Data lichidării` | 11 columns; the import fails if any is missing or renamed |
| Rows | 304,930 companies | Small for Postgres; no separate search service |
| Liquidated | 134,647 rows have `Data lichidării` | Kept and shown as liquidated (former clients may be among them) |
| IDNO | 268,260 valid 13-digit numbers; 17,227 rows have an empty or short legacy code (3 to 10 digits), and 14,087 of those are not liquidated | IDNO is the main key; other rows get a surrogate key (below) |
| Duplicates | 33 IDNO or legacy codes appear on more than one row | The import keeps every row and flags the duplicates; it never fails on them |
| IDNO cell type | Mostly numbers, some text | Normalised to a digit string before any check |
| Leaders | `NAME [Role]`, comma-separated, up to 16 per company. Roles: Administrator (296k), Lichidator (15k), Administrator al procesului de insolvabilitate (1k), Direcţie de conducere, Administrator provizoriu, Comisia, Comitet, Administrator fiduciar, Administrator din oficiu, Administrator al procedurii planului, `Datele lipsesc`; 3 rows have a broken bracket | Parsed into person and role; a row that does not parse keeps its raw text and is counted in the report |
| Founders | `NAME (50,00%), NAME (50,00%)`; some entries are long free text (collective associates, nested lists, `;` inside names) | Parsed where the pattern matches; raw text always kept |
| Activities | Comma-separated CAEM codes; licensed activities are IDs from the second lookup sheet | Stored as code lists joined to the lookup tables |
| Scripts | About 2,200 rows contain Cyrillic; some addresses have stray characters (`Ђ`) | Search needs a Latin and Cyrillic form of each name |
| Example | `1003600044662`, `Societatea cu Răspundere Limitată "AUGUSTELIFT"`, ZAVTUR ALEXEI [Administrator], CARA VIORICA (50,00%), ZAVTUR ALEXEI (50,00%) | Used as a fixture in the parser tests |

## Scope

**In scope:**
- a new module `companydir` that holds a read-only copy of the register, with its own schema;
- a weekly import in the worker: fetch, check, read, compare, apply, report;
- company search by name or IDNO in Postgres, with an API endpoint;
- auto-fill and duplicate warning in the new-client form;
- a "State register" panel on the client page;
- a weekly check of lift.md's clients, with an in-app list of status changes (email notifications wait for the M2 `notify`).

**Out of scope:**
- MTender contracts, financial statements and the connection graph (possible later work);
- matching people across companies by name;
- editing register data (it is reference data, always replaced by the next file);
- e-Factura `GetTaxpayersInfo` lookups (stays in M2, the e-Factura adapter);
- any hosted environment (ADR-028, ADR-033).

## Design

### Module `companydir`

Schema `companydir`, touched only by `modules/companydir/db/` (module-boundary rule).

| Table | Content |
|---|---|
| `company` | `id` (uuid v7), `idno` (13 digits, nullable), `legacy_code` (short code, nullable), `source_key` (unique: the IDNO, else `legacy:<code>`, else a hash of name + registration date + CUATM), `name`, `name_norm`, `name_translit`, `legal_form`, `address`, `cuatm`, `registered_on`, `liquidated_on`, `status`, raw leader and founder text, `row_hash`, `first_seen_snapshot`, `last_seen_snapshot`, `duplicate_flag` |
| `company_role` | `company_id`, `person_name`, `person_name_norm`, `role` (administrator, liquidator, insolvency administrator, provisional administrator, founder, other), `share_bp` (founder share in basis points, integer, no floats), `valid_from_snapshot`, `valid_to_snapshot` |
| `company_activity` | `company_id`, `code`, `licensed` |
| `caem_code`, `licensed_activity` | lookup sheets |
| `snapshot` | file date, checksum, source URL, object-storage key, row counts, counts of new, changed and removed rows, parse warnings, outcome |
| `company_change` | `company_id`, `snapshot_id`, `kind` (new, name, address, status, leader, founder, removed), old and new value |
| `staging_company` | unlogged table for the load, truncated after each run |

`status` is derived during the import, in this order:
1. `liquidated` if `Data lichidării` is set;
2. `insolvent` if a leader has an insolvency or provisional-administrator role;
3. `in_liquidation` if a leader has the `Lichidator` role;
4. otherwise `active`.

### Weekly import

A pg-boss cron job in the worker, `companydir.sync`, with a singleton key so two runs never overlap. It runs weekly and never on days 1 to 3 of the month (billing close). An admin can also start it by hand or upload a file.

1. **Fetch.** Read the ASP page and find the link to the newest `.xlsx`. Send `HEAD` and compare `ETag`, `Last-Modified` and `Content-Length` with the last snapshot. Download only if something changed. The link is never hard-coded. The adapter sits behind a `RegisterSource` port with a fake that reads a local file.
2. **Store the original** in object storage (`documents.storeFile`, private bucket) with its SHA-256. A checksum already seen ends the run as "unchanged".
3. **Check the file** before writing anything:
   - all three sheets and all 11 header names are present;
   - the snapshot date in row 1 is newer than the last snapshot;
   - the row count is within ±5 % of the last snapshot (configurable).

   A failed check ends the run as `rejected` and alerts the admin; the current data stays.
4. **Read row by row** with the ExcelJS streaming `WorkbookReader` behind `SpreadsheetReader`. A new `readStream` method is added; the M1 phase 10 import keeps the in-memory reader with its caps. Each row is normalised and its `row_hash` computed, then written to `staging_company` in batches with `COPY`.
5. **Compare in SQL** by `source_key`: new rows, rows whose `row_hash` changed, and rows missing from the new file.
6. **Apply in one transaction:**
   - upsert companies, roles and activities;
   - close roles that disappeared (`valid_to_snapshot`) instead of deleting them;
   - mark missing companies `removed` instead of deleting them;
   - write `company_change` rows and one audit row for the snapshot.
7. **Report:** the counts and warnings on `snapshot`, shown on an admin page.
8. **Client check:** emit `companydir.snapshot.applied.v1`. The register module consumes it and lists changes for lift.md's own clients (see "In the app").

Old raw files are kept for 12 weeks, then deleted. The `snapshot` rows stay.

### Search

Postgres only, with no new service (ARCHITECTURE 1.3 constraints).

- **Extensions:** `pg_trgm` only, already in `0000_platform_extensions.sql` (see integration review, item 6).
- **`name_norm`:**
  - lower case, `unaccent` applied, and both cedilla and comma forms of ș and ț folded (ş/ș, ţ/ț);
  - quotes and punctuation removed;
  - the legal form removed wherever it appears, in full or short form: SRL, SA, ÎI, II, GȚ, ÎS, ÎM, `societatea cu raspundere limitata`, `intreprinderea individuala`, `firma` and the others in the sample;
  - so `SOCIETATEA CU RASPUNDRE LIMITATA "CONSCORD"` and `Societatea cu Răspundere Limitată "CONSCORD"` both become `conscord`. The misspelling "RASPUNDRE" is in the source and is handled by the list.
- **`name_translit`:** a Latin form of Cyrillic names and a Cyrillic form of Latin ones, both normalised the same way, so `августелифт` finds AUGUSTELIFT.
- **Indexes:**
  - GIN trigram on `name_norm` and `name_translit`;
  - B-tree on `idno`, `legacy_code` and `cuatm`.
- **Query `searchCompanies(ctx, { q, status?, cuatm?, limit })`:**
  - if `q` is digits only, look up the IDNO or legacy code, with a prefix match from 4 digits;
  - otherwise rank by: exact `name_norm`, then starts with, then trigram similarity;
  - active companies rank before liquidated ones;
  - the limit is clamped to 20 for autocomplete.
- **Endpoint:** `GET /api/v1/companydir/search?q=` and a matching server action. Both check `companydir.read`, validate with Zod and return problem+json errors.
- **Target:** under 50 ms at the 95th percentile on the full 305k rows, measured in an integration test against the sample file.

### In the app

- **New client form** (register UI, phase 9):
  - one search field for a name or IDNO with autocomplete;
  - choosing a company fills name, IDNO, legal form, legal address and administrator, and the user can still edit them;
  - a warning if the company is liquidated, insolvent or in liquidation;
  - a warning, with a link, if a client with that IDNO already exists;
  - a company that is not in the register can still be entered by hand and is marked "not in register".
- **Client page:** a "State register" panel that shows:
  - status, leaders and roles, founders and shares, activities, registration date and the snapshot date;
  - a "differs from register" note when the client's name or address differs from the register;
  - an "Update from register" button for users with `register.client.write`.
- **Client watch:** after each applied snapshot, a list for accounting and the Head of Servicing of clients whose status, leader or founders changed. It is an in-app list in M1. Email and in-app notifications are added in M2 through `notify`.
- **Module boundaries:** register never reads `companydir` tables. It calls `@/modules/companydir` (`searchCompanies`, `getCompanyByIdno`, `changesForIdnos`) through a port `CompanyLookup` defined in `register/ports.ts` and wired in `src/composition/`, with a fake for tests. If the directory is empty or the import is broken, client entry still works by hand.

### Permissions

These are added to the catalogue in SECURITY.md:

| Permission | Who by default | What it allows |
|---|---|---|
| `companydir.read` | all office roles (not `technician` or `installation`, whose lists are scoped) | search and view companies |
| `companydir.sync` | admin | start an import, upload a file, read import reports |

## Steps

| # | Step | Tests | Done when |
|---|---|---|---|
| 1 | **Parser spike.** Run `SpreadsheetReader.readStream` (ExcelJS streaming) over `company.xlsx`: memory, time, the 11 headers, the snapshot date from row 1. If ExcelJS cannot stream the file within the limits, stop and propose an alternative (a CSV conversion step in the worker image) | memory and time measured on the sample file | the whole file streams in under 2 minutes with less than 512 MB of memory |
| 2 | **Normalisers and parsers.** IDNO (digit string; 13-digit check with the IDNO rule from M1 phase 8), names, legal-form list, transliteration, leaders `NAME [Role]`, founders `NAME (x,yy%)`, activity lists, status derivation | unit tests from real rows, including AUGUSTELIFT, the broken-bracket rows, the long founder texts, Cyrillic rows; fast-check properties (normalising is idempotent; share parsing never produces floats) | every parser at least 90 % covered; the 3 broken rows end up as warnings, not errors |
| 3 | **Schema and migration.** `companydir` schema, tables, indexes, extensions, least-privilege grants for the module's role | `db-drift` test; `database-reviewer` | the migration applies and rolls forward on a clean database |
| 4 | **Import job.** `RegisterSource` port with an HTTP adapter and a file fake, the checks, staging `COPY`, comparison, apply, report, the `companydir.sync` cron and the manual trigger | integration tests: first load of the sample file; a second load of the same file reports "unchanged"; a copy with one changed leader gives exactly one `company_change` and closes one role; a removed row is marked `removed`; a missing header is rejected and changes nothing; a 10 % drop in rows is rejected | a full first load of the sample finishes in under 5 minutes; a weekly re-run in under 2 minutes |
| 5 | **Search.** `searchCompanies`, `getCompanyByIdno`, `changesForIdnos`, the endpoint and the server action | integration tests on the sample: `1003600044662` finds AUGUSTELIFT; "augustelift", "Augustelift SRL" and "августелифт" find it first; a liquidated namesake ranks below an active one; 401 and 403; limit clamped | 95th percentile under 50 ms on the sample |
| 6 | **Client form and client page.** `CompanyLookup` port, auto-fill, warnings, the "State register" panel, "Update from register", "not in register" | component tests; e2e: create a client from search; duplicate IDNO warning; axe in both themes; ro, ru and en strings | a client can be created from the register in under 30 seconds |
| 7 | **Client watch and admin page.** The changes list for lift.md's clients; the import report page under `/admin` | integration test: a snapshot that liquidates a client's company shows it in the list | the list shows the change after an import |
| 8 | **Hardening and docs.** `security-reviewer` (outbound fetch, file size and type limits, personal data), docs below, PROGRESS | all of the above green in CI | the docs list below is updated |

**Order:** 1 comes first, since it decides the reader. Then 2, then 3. 4 and 5 can run in parallel after 3. 6 needs 5 and M1 phase 9. 7 needs 4 and 6. 8 comes last.

The sample file is test data, not code: it is never committed to Git. Tests that need the full file read it from a path in an env variable and are skipped when it is missing; small fixtures of real rows are committed.

## Docs that move with the code

| Step | Docs |
|---|---|
| on confirmation | ROADMAP M1 (this feature and its acceptance criteria), PROGRESS (plan linked), plans README, DECISIONS (a new ADR: "Company directory from the ASP register, Postgres search") |
| 3 | DATABASE (schema `companydir`, tables, indexes, extensions) |
| 4 | ARCHITECTURE 4.2 (module, events, port `RegisterSource`), DEPLOYMENT (outbound host `www.asp.gov.md`, cron schedule, storage retention) |
| 5 | API (endpoint, problem codes) |
| 6 | ARCHITECTURE 4.2 (port `CompanyLookup`), UI-COMPONENTS (company search combobox if it is new), messages in ro, ru and en |
| 8 | SECURITY (permissions, personal data note), TESTING |

## Integration review (2026-12-12)

Reviewed against the PRD, ARCHITECTURE, ROADMAP, DECISIONS, the M1 plan and the code on `claude/project-thread-uvz78f` (M1 phases 1 to 9 merged, custom roles included). The plan was written on top of phase 4; these points bring it up to date.

| # | Finding | Resolution in this plan |
|---|---|---|
| 1 | **Scope change.** The PRD and ROADMAP M1 don't include a company directory. | Max confirms before any code (CLAUDE.md: don't change business requirements silently). On confirmation: ROADMAP M1 scope and acceptance criteria, a new ADR, PROGRESS. |
| 2 | **Order is out of date.** Phase 9 is done and merged, so "before phase 9 finishes" no longer applies. | New phase **9b** after phase 9. Phase 10 is waiting for Max's Excel list, so 9b can start now. Step 6 adds the search to the client form that phase 9 built. |
| 3 | **Shared pieces with phase 10.** Steps 2 and 4 need `SpreadsheetReader` (ExcelJS, already pinned in the M1 plan, not yet installed) and `documents.storeFile` (phase 10). | 9b builds the `SpreadsheetReader` port with `readStream` and the minimal `documents.storeFile`; phase 10 reuses both, so nothing is built twice. Installing ExcelJS 4.4.0 is already approved in the M1 plan. |
| 4 | **The sample file isn't in the project files.** `company.xlsx` (38.8 MB) was shared in another conversation. | Max uploads it once; it goes to `/mnt/project-files/samples/asp/`, never into Git. Step 1 can't run without it. |
| 5 | **Network.** `www.asp.gov.md` is not reachable from the development sandbox or CI. | Tests use the file fake behind `RegisterSource`. The HTTP adapter is checked by hand on Max's PC (local Docker) and later on the VPS. The adapter allows only `https://www.asp.gov.md` and the file links on that page (SSRF guard), with a size cap and an `.xlsx` type check. |
| 6 | **Extensions.** `pg_trgm` exists; `unaccent` does not. | Not needed: step 2 folds names in TypeScript (`engine/normalize.ts`) and transliterates Cyrillic to Latin, and the search runs the same function on the query. So one `name_norm` column with one trigram index replaces `name_norm` plus `name_translit`, and no extension is added. |
| 7 | **Permissions after ADR-045.** Built-in roles are seeded once, and later catalogue syncs add only codes that are new in code; `global_admin` gets every code automatically. | `companydir.read` and `companydir.sync` are new codes, so the next sync adds them to the default roles. `companydir.read` goes to office roles only, not `technician` or `installation`, whose lists are scoped to assigned lifts. |
| 8 | **No "administrator" field on the client.** `register.client` has `legal_name`, `legal_form`, `idno` and `legal_address`, but no director. | Auto-fill puts the administrator into a client contact with the role "Administrator" rather than adding a column. |
| 9 | **Billing-close days.** The 1 to 3 rule is about deploys, not jobs. | Kept for the weekly job anyway (it costs nothing); the manual trigger still works on any day. |
| 10 | **Global search.** Phase 9 already has a global search over the register (rate limited to 30 a minute). | Company search uses the same rate-limit class. The directory is not added to global search, which stays limited to lift.md's own records. |
| 11 | **Status is derived, not official.** `insolvent` and `in_liquidation` come from leader roles. | The UI says "per the state register, <date>" and shows the raw role, never a legal conclusion. |

No other conflicts: it keeps module boundaries (a port in `register`, a schema of its own), uses Postgres only (no search service), makes no external calls inside a request (the fetch runs in the worker), stores no secrets, and adds no new paid infrastructure.

## Build notes

- **Step 4 benchmark (2026-12-12, synthetic file, 305,000 rows, 17 MB, every cell unique):** reading alone takes 5 to 9 s. The first load takes 83 s and a weekly re-run of unchanged rows takes 25 s, both well under the 5 and 2 minute targets. Memory: ExcelJS keeps every shared string in memory (about 350 MB of heap for this file), and the import peaked at about 750 MB RSS with a 640 MB heap cap. That is over step 1's 512 MB target, so step 1 decides on the real file. If the real file needs more, the worker runs the import in a child process with its own heap cap, so other jobs aren't affected. The alternative is a compact shared-strings reader.
- **No staging table:** rows are compared by `row_hash` in batches of 1,000 against the stored rows, inside one transaction. This replaces `COPY` into `staging_company`: there is no new dependency, and the result is the same because a rejected file still changes nothing.
- **Original file in object storage:** waits for `documents.storeFile` (phase 10); `snapshot.file_id` stays null until then.

- **Step 1 on the real file (2026-12-12, `company.xlsx`, 38.8 MB, snapshot 07.12.2026):** all 11 headers and both lookup sheets were found. 304,930 companies loaded in 108 s at a peak of 742 MB RSS (heap capped at 1 GB). The real layouts changed four things:
  - founders are mostly names without shares, so they are now parsed as names, and only 604 rows stay unparsed;
  - the lookup sheets are `ID, Denumire, Cod CAEM, Versiunea` and `ID, Denumire`, so `activity_code` is keyed by `(licensed, version, code)`;
  - activity codes are 4 or 5 digits without dots;
  - more legal forms are stripped (`intreprinzator individual`, `societatea comerciala`, the "responsabilitate" spelling, `intreprinderea cu capital strain`, `intreprinderea mixta`).

  The warning counts are: no code 17,227, duplicate codes 39, unparsed leaders 56, one bad check digit. The database is 558 MB.
- **Step 5, where it stopped:** search and `getCompanyByIdno` work, and AUGUSTELIFT is found by IDNO, by "augustelift", by "Augustelift SRL" and by "августелифт". Latency is not there yet: the median is 36 ms but p95 is 188 ms, driven by short or common words and 2-character queries. The next change, already checked by hand on the real data, is:
  - replace the GIN trigram index with GiST (`gist_trgm_ops`, so `ORDER BY q <<-> name_norm LIMIT n` is a KNN scan);
  - add a btree `text_pattern_ops` index on `name_norm` for prefixes;
  - query in two phases: prefix hits first, then KNN on word similarity, ranked in TypeScript;
  - for code search, order by `idno` so the prefix uses the index.

- **Ported onto the platform (2026-12-13, ADR-062):** the branch forked from an old M1 base, so its files were brought over by hand, not merged. Migration `0021` is now `0053_companydir_core.sql` (generated by drizzle-kit, the grants, the FK to `identity."user"` and the fillfactor added by hand). The new codes reach the built-in roles through the catalogue sync (ADR-045).
- **Step 5 done (2026-12-13):** the search reads a bounded number of index rows per query:
  - IDNO and legacy-code prefixes: two btree `text_pattern_ops` scans in index order (`ORDER BY idno USING ~<~ LIMIT n`), merged in TypeScript;
  - names, phase 1: up to 100 prefix hits from a btree `text_pattern_ops` index on `name_norm`, in index order (exact names first); enough of them end the search;
  - names, phase 2: GiST `gist_trgm_ops(siglen = 1024)` KNN (`ORDER BY q <<-> name_norm LIMIT 10`) filtered on `word <% name_norm` for the longest query word (two words when there is no exact name, so a typo in one still finds the name), the scans sent at the same time;
  - ranking in `engine/rank.ts` (same name, prefix, word prefix, similar at word similarity 0.4 or more; then status; then closer and shorter names).

  A KNN scan on the whole query alone, as first planned, read most of the 23 MB index on long or rare names (40 to 70 ms); the word filter and the larger signature fixed that. Measured on 305,000 synthetic names (`COMPANYDIR_BENCH_ROWS=305000`, warm cache, 402 queries: 2-character, common words, persons, full names, typos, Cyrillic, IDNO): p50 0.5 ms, p95 about 25 ms, max about 40 ms; names only p95 about 26 ms; typos p95 about 35 ms; a full name is always in the top 10, a name with one letter dropped in 16 of 20. Max checks the real file with `COMPANYDIR_SAMPLE_FILE`. The endpoint is `GET /api/v1/companydir/search`; the matching server action waits for step 6, which is its first user.
- **Flaky read fixed:** ExcelJS's streaming reader now and then loses `xl/workbook.xml` (the last part in ExcelJS-written files) and fails on the first sheet; `streamWorkbook` reads again when that happens before any sheet is yielded.

- **Steps 6 and 7 built (2026-12-13):**
  - the register's functions (`lookupCompanies`, `companyForClientForm`, `getClientRegisterInfo`, `updateClientFromRegister`, `listClientRegisterChanges`) take the `CompanyLookup` port in `deps` and fail closed without it; the actions that need it live in `app/[locale]/(app)/register/clients/actions.ts`;
  - the administrator becomes a contact (position "Administrator") inside `createClient`'s transaction, through an optional `administrator` field of `createClientFormSchema` (the import schema is unchanged);
  - the client form's `legal_form` holds 20 characters, so the register's full form is mapped to its short one (SRL, SA, ÎI, GȚ, ÎS, ÎM, SNC, SC, CP, AO, APC) and left empty when unknown and long;
  - `register.client` has no `version` column, so "Update From Register" and the edit form use `updated_at` as the optimistic check (`expectedUpdatedAt`, problem `stale_client`) instead of a migration;
  - open question 2: a new permission `companydir.watch` (accounting, servicing), because `companydir.read` plus `register.read` would reach every office role;
  - open question 3: the default, the user sees the differences and applies the ones they tick;
  - the duplicate-IDNO warning comes with the search hits (`existingClient`); the database's unique IDNO (`idno_taken`) still refuses a duplicate on save;
  - "Run Import Now" goes through the outbox (`companydir.sync_requested.v1`) to the existing `companydir.sync` queue; a scheduled run that finds the same file writes no snapshot row, so the report shows only downloads.

## Risks

- **ASP changes the file** (columns, sheet names, layout, link): checks in step 4 reject it and keep the current data; the admin gets an alert; the manual upload is the fallback.
- **The ASP page is not reachable** from the chosen VPS, or blocks automated downloads: the manual upload keeps the data current; the host decision (ADR-033) includes allowing `www.asp.gov.md`.
- **ExcelJS streaming** is unproven on a file this size (and ExcelJS has had no release since Dec 2024): step 1 tests it before anything else is built.
- **Personal data.** Leader and founder names are public register data, but storing them is still processing personal data (Moldovan Law 133/2011). Only what the register publishes is stored, nothing is matched across people, it is visible only to staff with `companydir.read`, and SECURITY records the legal basis. This is linked to the data-residency check (OQ-10).
- **Licence of the open data:** the reuse terms of the ASP data are not yet checked. Assumed allowed for internal use; to be confirmed before go-live.
- **Database size:** about 305k companies and around 900k role rows, roughly 0.5 to 1 GB with indexes. Fine on one VPS; counted in the backup plan.

## Still open

| # | Question | Default used | Blocks |
|---|---|---|---|
| 1 | Does Max confirm adding this to M1 now, rather than as a later milestone? | build now as phase 9b, before phase 10 | all steps |
| 2 | Who sees the client watch list? | accounting and the Head of Servicing | step 7 |
| 3 | Should "Update from register" overwrite the client's name and address, or only show the difference? | show the difference; a user with `register.client.write` applies it | step 6 |
| 4 | Which day does ASP publish the weekly file? | check daily at 06:00 Europe/Chisinau and download only when the file changed | step 4 schedule |
