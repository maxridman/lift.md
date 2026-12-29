# Plan: edit acts in the CRM, with the Head of Servicing's approval

**Status:** confirmed by Max 2026-12-29 ("Да, прямо в CRM"), built; what differs from this plan is in [ADR-114](../../docs/DECISIONS.md#adr-114). Asked by Max on 2026-12-29: accounting must be able to correct hundreds of acts quickly inside the CRM (stops, number of elevators, contract number, amount, residential or commercial), every change goes to the Head of Servicing for approval, and the result must be the correct base. Decision record: ADR-114.

## What exists today

- An amount on one draft line can be changed, one act at a time, without approval (ADR-104).
- Contract number and coverage are changed on the contract page, building type on the building page, stops in Servicing. Accounting holds the register permissions, so none of it is approved by anyone.
- An act is computed from the register and servicing data. Editing the act's own lines would be lost at the next generation (rejected in ADR-104). So an edit must change the data behind the act.

## How it will work

1. **Edit Acts** (Finance), one table per month: a row per act, opened into a row per elevator. Cells are edited in place; Tab and Enter move on; a column can be pasted from Excel; one price or a percentage can be applied to ticked rows. Search and filters: not checked, with edits, waiting, returned.
2. **Checked** tick per act, so accounting sees how many acts are left.
3. **Nothing changes in the base while editing.** Edits are kept as a proposal with the old and new value and the recalculated total. Accounting sends all of them, or the ticked acts, for approval.
4. **Approve Edits** (Servicing): per act, old and new values, the change in lei and VAT, the accountant's comment. Approve all ticked, one act or single lines; return with a reason. One notice per batch sent, in the bell and Telegram.
5. **On approval** the CRM changes the contract, building, coverage, fee or stop, and generates that act again. Next month's act is then right too.
6. An act with edits that are not decided can't be approved for issue.

| Edit | What it changes |
|---|---|
| Contract number | the contract's number (unique in the CRM; a taken number is refused while typing) |
| Price per elevator | the contract's monthly fee from this month on; "this month only" stays available (ADR-104) |
| Act total | spread over its elevators in proportion to their prices, to the last ban |
| Elevators | add: from the register, a new one, or moved from another contract; remove: left the contract on a day, or entered by mistake |
| Stopped days | a stop with dates ("12-16"), confirmed by the approval |
| Residential or commercial | the building's type, so VAT and every other contract at that address too; the screen names them |

## Defaults (change if wrong)

- The Head of Servicing sees prices on the approval page. The role does not see them today.
- A Global Admin can approve as well, when the Head of Servicing is away.
- Accounting's existing ways to change the same values (amount on a draft, fee, contract number, coverage, building type) become proposals too, otherwise approval can be avoided. The register import stays direct.
- Only draft acts in open months. An issued act still needs a correction (ADR-025).
- Quarterly acts (ADR-113): the price is the contract's monthly fee.
- A new client or contract is added in the register or by import, not here.

## Design

- **Billing owns the proposal**: `billing.act_edit_set` (contract, month, status draft, sent, applied, returned, comment, who, when, version) and `billing.act_edit` (kind, target, old value, new value, decision). One open set per contract and month.
- **Permissions:** `billing.act_edit.write` (accounting), `billing.act_edit.approve` (servicing, Global Admin).
- **Apply** runs per set in one transaction under the exclusive period lock: `authorize` the approver, compare each old value with the current one (changed meanwhile: that act is returned as outdated, not overwritten), call the existing register and servicing services, then `generatePeriod` for that contract. The approver has no register rights, so the inner calls use a system actor limited to those permissions on behalf of the approver; audit rows name both people.
- **Preview** of the new total comes from the same `computeMonth` and engine with the proposed values, never from a second formula in the browser.
- **Table:** search first (editable grid built on the existing `DataTable` and `MoneyInput`); no new dependency without approval.

## Steps

| # | Step |
|---|---|
| 0 | `architect` review of the design, ADR-114, criteria in ROADMAP |
| 1 | Tables, permissions, proposal and apply services for price, contract number and type; approval page |
| 2 | Elevators (add, remove, move) and stops |
| 3 | The table: keyboard, paste from Excel, bulk change, checked tick, filters |
| 4 | Existing direct edits become proposals; notices; help, news, docs, e2e, reviews, gates |

Release avoids days 1 to 3 of the month (billing close).

## Acceptance criteria

| # | Criterion | Proof |
|---|---|---|
| 1 | Before approval no register, servicing or statement row changes | integration test |
| 2 | Each of the five kinds of edit, once approved, gives the act the previewed total, and the next month follows | integration test per kind |
| 3 | A returned or outdated edit changes nothing and shows its reason | integration test |
| 4 | Only the two permissions can propose or approve; accounting has no way around approval | permission tests |
| 5 | 215 acts with 650 elevators open in under 2 s; changing 20 prices needs no mouse | e2e and timing |
| 6 | Every stored version still reproduces | `billing:reproduce` |
