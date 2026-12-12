/*
 * Expense category suggestions for debits (ADR-057). Pure. A rule names a
 * counterparty IBAN, an IDNO or a word in the purpose; the most specific
 * kind wins (IBAN, then IDNO, then text), then the first in the order given
 * (the service passes rules oldest first, values normalized). Always a
 * suggestion: a person confirms.
 */

export interface ExpenseRuleInput {
  id: string;
  categoryId: string;
  counterpartyIban?: string | null;
  counterpartyIdno?: string | null;
  purposeContains?: string | null;
}

export interface DebitFacts {
  counterpartyIban?: string;
  counterpartyIdno?: string;
  purpose?: string;
}

export function suggestCategory(
  tx: DebitFacts,
  rules: readonly ExpenseRuleInput[],
): { categoryId: string; ruleId: string } | null {
  const purpose = (tx.purpose ?? "").toLowerCase();
  const hit =
    rules.find((r) => r.counterpartyIban && r.counterpartyIban === tx.counterpartyIban) ??
    rules.find((r) => r.counterpartyIdno && r.counterpartyIdno === tx.counterpartyIdno) ??
    rules.find((r) => r.purposeContains && purpose.includes(r.purposeContains.toLowerCase()));
  return hit ? { categoryId: hit.categoryId, ruleId: hit.id } : null;
}
