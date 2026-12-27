# Plan: quarterly statements of works

**Status:** proposed 2026-12-27, awaiting Max. Asked by Max on 2026-12-27: several clients want one act per quarter instead of one per month. Decision record: [ADR-113](../../docs/DECISIONS.md#adr-113) (proposed). No code before Max confirms.

## What accounting does today

Read in accounting's own acts for November and December 2026. Contract numbers and sums are kept out of this public repository; they are in the project's memory and files.

- **Two contracts are quarterly**, both by calendar quarter (October to December, one act in December): one without VAT, one with. The sum is three monthly fees.
- One more contract had a single act over three months because it started late; since December its acts are monthly.
- One contract's act is twice the monthly fee, but for December alone: a question about the price, already with accounting.

VAT is taken on the whole quarter's sum. With a made-up fee of 1 000,01: the quarter is 3 000,03 and its VAT 600,01, while three monthly VAT amounts add up to 600,00. So VAT is computed on the quarter's line, not per month.

## How it will work

1. **A setting on the contract:** "Statement: every month / every quarter", from the start of a chosen calendar quarter. Monthly unless changed. It is per contract, because the act is per contract; a client may have one of each.
2. **The act comes with the quarter's last month** (March, June, September, December), dated its last day, due after the contract's payment terms. In the first two months the contract is listed on the month page as "Quarterly, billed in March", not as missing.
3. **One act, one number, one PDF** for the quarter: "În lunile ianuarie, februarie, martie 2027". One row per elevator with the quarter's amount; the CRM shows the three months behind it.
4. **The monthly fee stays monthly** in the contract. The quarter's amount is the sum of its months, each with its own fee, coverage and stopped days, by today's rules.
5. **Parts and manual lines** of the quarter go on the same act.
6. **One e-Factura invoice**, with the client's other acts of that last month (ADR-049 unchanged).
7. **A contract or an elevator that starts or ends inside a quarter** is billed for the months it was covered, on the act of the quarter's last month. A contract that ends on 20 February gets its act in March.
8. **Payments, debts, reminders, deferrals, email, corrections:** as for any other act. A client who pays monthly anyway has the money on account until the act exists.

## Design

Checked against the code by the `architect` and `planner` agents on 2026-12-27; their findings are worked in.

- **Register.** `register.contract_quarterly` (contract, `effective` daterange, who, when): only the quarterly ranges, both ends on the first day of a calendar quarter, no overlap per contract (exclusion constraint). Dated, not a column, so a correction of an old quarter still computes it the old way. Written like `setMonthlyFee`: `register.contract.write`, period lock first, then the contract, `assertOpenFrom`, audit, and a new event so drafts already made are flagged. Refused with `quarter_already_billed` when the quarter has an act that was approved, sent or rejected by e-Factura (port to billing, like `PeriodLock`). Manual lines and amounts by hand on that quarter's monthly drafts must be removed first; the message names them.
- **Which months an act covers** is a pure function of the setting and `month`: the month itself, or in a quarter's last month all three, or nothing. The act's month never moves, so a contract ended late can't become due in a closed month.
- **No table of billed months.** The unique index on contract and month, the period lock, quarter-start changes and the refusal above already keep a month from being billed twice.
- **`computeMonth` does the grouping**, so generate, approve, correct, discard and the stale check all get it. For a quarter it loads the units, stops and parts of each month (an elevator gone in January is absent from March's list) and assigns parts to contracts month by month.
- **Engine.** `computeStatement` and `billing-engine@1` stay as they are, so no existing hash or stored version changes. Quarterly contracts always use a second entry point (`billing-engine-quarter@1`): one monthly input per month, sorted by month; nets summed per contract unit; then VAT once per line with the rule in force on the quarter's last day. Manual lines and amounts by hand are inputs of the quarter, not of one month. `calculation.months` keeps each month's fee, days and stops; `billing:reproduce` picks the entry point by engine version.
- **Statement.** `period_month` is the quarter's last month, so numbering, payments, deferrals and issue dates need no change.
- **Closing.** A contract that is due and has no act blocks closing the month. Today such a gap is silent; the check covers monthly contracts too.
- **Open stops and parts.** Approving a quarterly act also needs its own elevators to have nothing open in the first two months. Other contracts are not held up by it. Closing January warns about open stops on quarterly contracts, because a stop can't be decided once its month is closed.
- **Amounts by hand (ADR-104).** "This act only" sets the quarter's amount. "From this month on" is off for a quarterly act, because the contract's fee is monthly; the dialog links to the contract.
- **Forecast.** The overview expects each month's fee a month later; for quarterly contracts it must expect three fees after the quarter (`reporting/engine/forecast.ts`, a register public view). Income by month shows the quarter in its last month, and says so.

## Places that assume an act is one month

`billing/db/statements.ts` (idle totals, comparison with the previous act), `billing/db/reproduce.ts` and `billing/service/statements.ts` (snapshot shape), `billing/db/fee-override.ts`, `billing/service/manual.ts` and `line-amount.ts` (elevators gone before March), `billing/service/approve.ts` (one label for the whole invoice; it needs one per act), `billing/service/pdf.ts` and `documents/forma2.ts` ("În luna", "Total pe lună", day counts), `billing/service/send.ts` and `notifications/service/documents.ts` (one month per email), `statement-screen.tsx`, `payments-screens.tsx`, the XLSX comparison and `reporting/engine/forecast.ts`.

## Steps

| # | Step | Main files | Docs |
|---|---|---|---|
| 0 | **Existing fault, own small PR.** A part approved after its month closed is moved to the current month (`servicing/service/parts.ts`), but the engine refuses parts installed outside the month (`compute-statement.ts`), and with them the whole contract. Found by reading; reproduce with a test, then fix | `billing/engine` or `billing/service` | DECISIONS if the rule changes |
| 1 | Quarterly engine, test first: golden cases with and without VAT (made-up fees), properties (three equal months = 3 × fee; order of inputs) | `billing/engine` | TESTING |
| 2 | Migration, register service, port, event and permission tests; no button yet | `register`, `composition`, `worker/handlers/billing.ts`, `drizzle/` | DATABASE, SECURITY, API |
| 3a | `computeMonth`, generation, stale flags, reproduce | `billing/service`, `billing/db`, `servicing` | ARCHITECTURE 5 |
| 3b | Approval, invoice text, closing check | same | same |
| 3c | Correction, deleting drafts, manual lines, amounts by hand | same | same |
| 4 | Month page, statement page, PDF, email, XLSX, payments, forecast; ro, ru, en | `billing/ui`, `billing/documents`, `notifications`, `reporting`, `messages/` | UI-COMPONENTS, API |
| 5 | The setting on the contract page, last, with help (`contracts.ts`, `billing-periods.ts`, `overview.ts`, pictures), CRM update, e2e (`billing.spec.ts`, `register.spec.ts`), gates and audit | `register/ui`, `src/app`, `help`, `news` | PROGRESS, ROADMAP |

Without a quarterly range everything is monthly, so steps 0 to 4 can merge one by one. Only step 5 lets anyone switch a contract over.

**Not included:** periods other than one or three months; one late act over several months for a monthly contract (the CRM makes one act per month instead); a column in the register import (two contracts are set by hand).

## First use

- December 2026 stays as accounting made it. The two contracts become quarterly from January 2027; their monthly fees from then on are already in the December correction file. Their first act from the CRM is for January to March 2027.
- The setting must be live before the acts for January 2027 are approved (end of January); drafts made earlier are cancelled by the next generation. No deploy on days 1 to 3 of a month.
- This plan does not touch the December data that the thread on act mismatches is correcting.

## Risks

| Risk | Answer |
|---|---|
| A month billed twice, or never | Quarter-start changes, the refusal over approved acts, the unique index; "due and without an act" blocks closing |
| Old statements or hashes change | Separate engine entry point; `billing:reproduce` over existing versions, also on a copy of the live data before release, must report 0 mismatches |
| January and February close before the act exists, and a late stop turns up | As today: reopen the month (ADR-025). Reopening January also needs a closed February reopened |
| Tax rules | The tax service explains that services supplied regularly may get one invoice for the period, but a payment received earlier counts as the supply date ([art. 117¹(2) and 108](https://monitorul.fisc.md/questions/2-281561-cind-apare-obligaia-de-eliberare-a-facturii-fiscale-la-livrarea-energiei-electrice-termice-apa-gaz-etc.html), a 2018 answer). The accountant confirms before first use; it matters for contracts with VAT |

## Questions for accounting (none blocks building)

1. Is one tax invoice per quarter right for VAT contracts, and does any of these clients pay before the quarter ends?
2. Which other contracts are quarterly? In the acts there are two.

## Acceptance criteria

| # | Criterion | Proof |
|---|---|---|
| 1 | Fee 1 000,01: the quarter is 3 000,03 without VAT, and 3 000,03 + 600,01 = 3 600,04 with VAT | golden tests |
| 2 | Existing versions reproduce with 0 mismatches | `pnpm billing:reproduce`, integration, a copy of the live data |
| 3 | January and February make no act for a quarterly contract and list it as billed in March; March makes one | integration |
| 4 | To the ban: a stop in January, a fee change in February, an elevator added in March, one gone in January, one moved to another contract, a January part, a VAT rule changed in the quarter | integration, one test each |
| 5 | A contract ended in February is billed in March, also when the end is entered after February closed or March was approved (then as a correction) | integration |
| 6 | A month with a due contract and no act can't close; one refused contract leaves the others generated | integration |
| 7 | Switching both ways: refused inside a quarter, without permission, in a closed month, over an approved or rejected act; drafts already made are flagged | integration, `permission-coverage.test.ts` |
| 8 | An open stop in January blocks this contract's act and no other | integration |
| 9 | PDF, invoice line and email name the three months in ro and ru; a client with a monthly and a quarterly contract gets one invoice with the right months on each line; XLSX and e-Factura XML are right | unit, component, integration |
| 10 | Correction, deleting and generating again, manual lines and amounts by hand work on a quarterly act | integration, one test each |
| 11 | The forecast expects a quarterly contract's money after the quarter | unit |
| 12 | All gates in quality-gates.md pass; no open critical or high finding | CI and the PR |
| 13 | The accountant checks the first quarterly PDF | sign-off |
