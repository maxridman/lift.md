/*
 * Matching a credit to a client's open statements (ADR-057, plan phase 3).
 * Pure: the service finds the candidates, the engine decides. Rules:
 * - R1 auto: every quoted invoice or statement belongs to one client, none is
 *   already paid, together they owe exactly the amount, and the payer is not
 *   a different known client.
 * - R2 suggest: something is quoted but R1 does not hold; per quoted client,
 *   the quoted statements first, then the rest of their invoices, then the oldest.
 * - R3 suggest: the payer is known by IBAN, IDNO or a quoted contract; the
 *   amount pays one statement, one invoice or the oldest ones exactly, else
 *   client credit.
 * - R4: nothing known; the line waits in the unmatched queue.
 * Plans never exceed the amount or what a statement owes.
 */

export const ENGINE_VERSION = "bank-match-2";

export interface OpenStatement {
  id: string;
  clientId: string;
  /** Our number, `SW-YYYY-NNNNN`, once approved. */
  number: string | null;
  /** The invoice's e-Factura number as an `efacturaKey`, once e-Factura gave one. */
  efacturaKey: string | null;
  /** The invoice that covers it: a month's acts of one client, one per address, share it. */
  invoiceId: string | null;
  periodMonth: string;
  outstandingBani: bigint;
}

export interface MatchInput {
  amountBani: bigint;
  purpose: string;
  /** Clients the payer's IBAN, IDNO or quoted contract numbers point at. */
  payers: { byIban: string[]; byIdno: string[]; byContract: string[] };
  /** Open statements quoted in the purpose (by statement or e-Factura number). */
  referenced: OpenStatement[];
  /** Every open statement of the clients above, any order. */
  openByClient: Record<string, OpenStatement[]>;
}

export interface PlannedAllocation {
  statementId: string;
  amountBani: bigint;
}

export interface Suggestion {
  rule: "R2" | "R3";
  clientId: string;
  /** Empty: the whole amount becomes the client's credit. */
  plan: PlannedAllocation[];
}

export type MatchResult =
  | { kind: "auto"; rule: "R1"; clientId: string; plan: PlannedAllocation[] }
  | { kind: "suggest"; suggestions: Suggestion[] }
  | { kind: "none" };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const oldestFirst = (a: OpenStatement, b: OpenStatement) =>
  cmp(a.periodMonth, b.periodMonth) || cmp(a.id, b.id);

const owing = (list: readonly OpenStatement[]) => list.filter((s) => s.outstandingBani > 0n);

/** Fills `first` (in order), then the rest oldest first, up to `amount`. */
function fill(amount: bigint, first: OpenStatement[], rest: OpenStatement[]): PlannedAllocation[] {
  const plan: PlannedAllocation[] = [];
  const used = new Set<string>();
  let left = amount;
  for (const s of [...first, ...[...rest].sort(oldestFirst)]) {
    if (left <= 0n) break;
    if (used.has(s.id) || s.outstandingBani <= 0n) continue;
    used.add(s.id);
    const take = s.outstandingBani < left ? s.outstandingBani : left;
    plan.push({ statementId: s.id, amountBani: take });
    left -= take;
  }
  return plan;
}

const sum = (list: readonly OpenStatement[]) => list.reduce((t, s) => t + s.outstandingBani, 0n);

const inFull = (list: readonly OpenStatement[]): PlannedAllocation[] =>
  list.map((s) => ({ statementId: s.id, amountBani: s.outstandingBani }));

/** The quoted statements, then the others on the same invoices: a client quotes one act and pays all. */
function withInvoice(quoted: OpenStatement[], open: readonly OpenStatement[]): OpenStatement[] {
  const invoices = new Set(quoted.map((s) => s.invoiceId));
  const rest = open.filter((s) => s.invoiceId !== null && invoices.has(s.invoiceId));
  return [...quoted, ...rest.sort(oldestFirst)];
}

/** One statement or one invoice owing exactly the amount, or the oldest ones adding up to it; else none. */
function exactPlan(amount: bigint, open: readonly OpenStatement[]): PlannedAllocation[] {
  const list = owing(open).sort(oldestFirst);
  const one = list.find((s) => s.outstandingBani === amount);
  if (one) return [{ statementId: one.id, amountBani: amount }];
  for (const invoiceId of new Set(list.map((s) => s.invoiceId))) {
    const covered = invoiceId === null ? [] : list.filter((s) => s.invoiceId === invoiceId);
    if (covered.length > 0 && sum(covered) === amount) return inFull(covered);
  }
  let total = 0n;
  for (const [i, s] of list.entries()) {
    total += s.outstandingBani;
    if (total === amount) return inFull(list.slice(0, i + 1));
    if (total > amount) break;
  }
  return [];
}

export function matchCredit(input: MatchInput): MatchResult {
  const { amountBani: amount } = input;
  // A statement quoted twice (by its number and its invoice's) counts once.
  const quoted = [...new Map(input.referenced.map((s) => [s.id, s])).values()];
  const referenced = owing(quoted);
  // Something quoted is already paid: a person looks (no automatic match).
  const quotedPaid = quoted.length > referenced.length;
  const quotedClients = [...new Set(referenced.map((s) => s.clientId))];
  const payerScore = new Map<string, number>();
  for (const id of input.payers.byIban) payerScore.set(id, (payerScore.get(id) ?? 0) + 2);
  for (const id of input.payers.byIdno) payerScore.set(id, (payerScore.get(id) ?? 0) + 2);
  for (const id of input.payers.byContract) payerScore.set(id, (payerScore.get(id) ?? 0) + 1);
  const payers = [...payerScore.entries()]
    .sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))
    .map(([id]) => id);
  const knownPayers = new Set([...input.payers.byIban, ...input.payers.byIdno]);

  if (quotedClients.length === 1) {
    const client = quotedClients[0]!;
    const otherPayer = [...knownPayers].some((id) => id !== client);
    if (!otherPayer && !quotedPaid && sum(referenced) === amount) {
      const plan = inFull([...referenced].sort(oldestFirst));
      return { kind: "auto", rule: "R1", clientId: client, plan };
    }
  }

  const suggestions: Suggestion[] = quotedClients.map((client) => ({
    rule: "R2",
    clientId: client,
    plan: fill(
      amount,
      withInvoice(
        referenced.filter((s) => s.clientId === client).sort(oldestFirst),
        input.openByClient[client] ?? [],
      ),
      input.openByClient[client] ?? [],
    ),
  }));
  for (const client of payers) {
    if (quotedClients.includes(client)) continue;
    suggestions.push({
      rule: "R3",
      clientId: client,
      plan: exactPlan(amount, input.openByClient[client] ?? []),
    });
  }
  return suggestions.length > 0 ? { kind: "suggest", suggestions } : { kind: "none" };
}
