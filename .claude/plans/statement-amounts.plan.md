# Plan: change an amount on a draft statement, delete drafts

Asked by Max on 2026-12-25 ("да можно" to both buttons); behaviour explained to him in the thread the same day. Decision record: [ADR-104](../../docs/DECISIONS.md#adr-104).

## Scope

1. **Change amount** on a fee line of a draft: this month only (`billing.fee_override`, an engine input) or from this month on (the contract's fee). Reason required. "Back to the computed amount" undoes the first.
2. **Delete drafts**: the whole month, the ticked statements, or one statement. Reason required; approved statements untouched; an empty month is Not Generated again.

Out of scope: amounts of spare parts (Parts window) and of manual lines (delete and add again).

## Acceptance criteria

| # | Criterion | Proof |
|---|---|---|
| 1 | One line changes, VAT and totals follow, the contract and the next month keep their fee | `billing-line-amount.test.ts` |
| 2 | Generating again keeps the amount; reset restores the computed one | same |
| 3 | "From this month on" changes the contract's fee, earlier months stay | same |
| 4 | Refused without permission, on an approved statement, in a closed month | same |
| 5 | Deleting drafts leaves approved versions in force and an empty month Not Generated | same |
| 6 | Hashes of statements without an amount set by hand don't change; every version reproduces | engine tests, `reproduceStatements` |
| 7 | Lint, types, i18n, SQL boundaries, unit, component, integration, build pass; no open critical or high review finding | CI and the PR |
