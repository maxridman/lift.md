# Plan: one act per address

**Status:** built, in review. Direction chosen by Max 2026-12-29 ("Акт на адрес, счёт один"). Asked by Max the same day: "сейчас все лифты одной фирмы попадают в один акт, но если у них физически разных адреса - на каждый адрес свой акт должен быть". Decision record: ADR-115. It replaces "one statement per contract and month" of ADR-037 and ADR-049; one invoice per client and month stays.

## What changes for people

- A contract with elevators at several addresses gets one act per address each month (or quarter). A contract with one address sees no change, not even in the act's inputs hash.
- Address = building in the register. 143/1 and 143/2 are two buildings.
- The client still gets one invoice (and one e-Factura) a month, with a line per act.
- Each act has its own number, PDF, debt, edits, "checked" tick and correction.
- Screens that list acts show the address.

## Rules

1. **Key.** `billing.statement.building_id`. A period statement is unique by contract, building and month. `NULL` = an act for the whole contract, only from before this change.
2. **Issued acts never change.** A whole-contract act that is approved stays whole for its month, also when corrected: its number and debt can't be split.
3. **Whole-contract drafts** of open months are flagged "generate again" by the migration (which also keeps them from approval). Generating the month splits them, unless their edits (ADR-114) are still open: then it stays whole until those are decided, so nothing typed is lost.
4. **Shared by contract:** number, idle policy, payment terms. **By act:** elevators, stops, parts, manual lines, amounts set by hand.
5. **Targeted regeneration** (an amount changed, edits approved) refreshes the contract's existing acts and never brings back an act that was deleted, or makes one for an address nobody asked about.
6. **Adding an elevator in Edit Statements** at another address makes that address's act on approval; the edit's total includes it. If that address already has its own act this month, the edit is refused: add it there.
7. **Closing a month** is refused while an address due in it has no act.
8. Numbers go by contract number, then address.

9. **Bank, mail, deferrals** (architect's review): an invoice's exact total is suggested for its acts first; one email carries up to 50 acts; a deferral stays per act.

## Steps

1. Migration 0126: column, FK to `register.building`, backfill from the lines (one building: that building; several: `NULL`), new unique index `NULLS NOT DISTINCT`, flag on whole drafts, guard trigger freezes the column.
2. `computeMonth` splits each due contract by building; `Computed` carries the act's key. Everything keyed by contract (generate, refresh, approve, correct, discard, manual lines, amounts, edits) goes by that key.
3. Register's covered contracts also say in which buildings.
4. Edit Statements: rule 6.
5. Screens, documents: address on the month table, act page and Edit Statements; the act's PDF lists only its own elevators.
6. Help (ro, ru, en), CRM update, docs, ADR-115.

## Risks

| Risk | Guard |
|---|---|
| An elevator billed twice or not at all during the change | integration test: the acts of a split contract sum to the whole act; an approved whole act blocks per-address acts |
| Deleting one address's act takes amounts of another | amounts are dropped only for the units of that act |
| VAT rounding differs by a ban when split | expected: VAT is per line already, checked by the sum test |

## Acceptance

- [ ] 1. Two addresses give two acts, one invoice; totals equal the former single act.
- [ ] 2. A contract with one address keeps its inputs hash.
- [ ] 3. An approved whole act is not split and can be corrected.
- [ ] 4. Editing or changing an amount on one act leaves the others and a deleted one alone.
- [ ] 5. Closing names an address without an act.
- [ ] 6. All checks, reviews (typescript, database, security) and e2e pass.
