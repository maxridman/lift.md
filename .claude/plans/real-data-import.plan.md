# Plan: load the real clients and elevators (OQ-07)

Status: proposed 2026-12-18, awaiting Max's confirmation. No application code changes; the load uses the existing register import (M1 phase 10, ADR-047).

Real data stays in project files (`/mnt/project-files/real-data/`), never in Git. This plan names no client.

## Sources (from Max, 2026-12-18)

1. **Counterparty list** exported from 1C (PDF, 16 pages): 264 entries with short name, full name, IDNO, postal and legal address, bank account. 250 distinct IDNOs; some IDNOs repeat once per site (one client, several buildings).
2. **Statements of works for November 2026** (`Act de receptie`, ODT): 214 acts, one per contract, with a row per elevator: address, registration number, model or capacity, stops, year of manufacture, service type (DTD/DTP), shifts, repair category, monthly price. VAT shows as "fără TVA (p.16 art.103 CF RM)" (residential) or "TVA 20%" (commercial).

## Mapping onto the import template (`register/engine/import-template.ts`)

| Template sheet | Source | Rule |
| --- | --- | --- |
| Clienti | counterparty list, only entries with a November act | `external_ref` `AUG-C-<IDNO>`; legal name = 1C full name; short name = APC code (`APC A 0150-0023`) or the 1C short name without its site note; legal form detected (APC, SRL, SA, ÎS); legal address (postal address when empty); document language ro |
| Cladiri | the address column of each act, grouped per client | one building per address without the staircase (`sc.N` becomes the elevator's entrance); type `residential` when the act is VAT exempt, `commercial` when it charges 20 % VAT; locality read from the address (Chișinău by default) |
| Ascensoare | each act row | registration number, model text, capacity in kg (from `NNN kg` or `AP-NNN`), stops, entrance; kind lifting platform for "dispozitiv de ridicare"/Compact, otherwise passenger elevator |
| Contracte | act header "Conform contractului Nr. X din DD.MM.YYYY" | number as printed (made unique when two clients share one), signed and valid from the contract date, open-ended, servicing, 15 days, pro-rata idle policy (defaults) |
| Unitati | each act row | monthly fee = November price, from 2026-11 |

Not carried over (no CRM field today): year of manufacture, service type, shifts, repair category, bank accounts. They stay in the source files; adding fields is a separate decision.

## Result of the dry run (2026-12-18)

The converted file passes the real import engine (`parseImportRow` + `planImport`, empty register) with **0 errors**: 194 clients, 248 buildings (181 residential, 67 commercial), 613 elevators, 208 contracts, 613 contract units. Monthly fees total **901,618.59 lei**, exactly the sum of the November prices after removing the duplicates below.

Problems found (111 rows in the questions file, each with the default used):

1. 8 elevators on two November acts (a new owners' association took over from the developer or an older contract): default, the newer contract keeps the elevator.
2. 2 acts printed twice: imported once.
3. 6 acts where some rows have no price: the act total is kept and split between the elevators.
4. 2 acts whose rows add up 0.10 lei off their total: row prices used.
5. 10 contract numbers used by two different clients (the CRM needs unique numbers): the second gets `-2`.
6. Registration numbers repeated inside one act (8 rows) or across different addresses (6): flagged for correct numbers.
7. 3 acts without an elevator table, 2 without a contract number, 3 date typos, 3 clients without a legal address.
8. 56 counterparties without a November act (suppliers, former or installation clients): not imported.
9. 77 elevators have no registration number in the acts: imported without one.

## Steps

1. Max answers the questions file (or accepts the defaults). The import file is regenerated (converter scripts in project files, `real-data/scripts/`).
2. Load it through Register > Import on the agreed environment as a Global Admin; check the summary and the error rows; commit.
3. Max checks clients, elevators and fees on crm.lift.md; December billing is generated there and compared with the November acts (expected equal, apart from the fixes above).
4. On Max's OK: demo data removal and the load into the working database are planned separately (they need a demo purge that keeps users, roles and Telegram settings; destructive, Max's approval).
5. Docs: PROGRESS (OQ-07 answered, real data loaded), ROADMAP blocking table.

## Verification

- Dry run: 0 errors on the import plan (done).
- After the load: counts in the register equal the file (194 / 248 / 613 / 208); the December billing total for the loaded contracts equals 901,618.59 lei before idle days.
- Spot check by Max of 10 acts against the CRM statements.

## Risks

- Real client data on the dev environment (crm.lift.md is the only Railway environment; production per ADR-064 is not created yet). It is protected by sign-in with email codes (ADR-068).
- The 1C list carries old pre-IBAN account numbers; bank matching relies on payer IDNO, so this does not block M3.
- Re-import is safe: references are stable (`AUG-` prefixes), so a corrected file updates instead of duplicating.
