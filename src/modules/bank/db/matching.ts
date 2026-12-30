import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import {
  bankTransaction,
  expenseCategory,
  expenseRule,
  matchSuggestion,
  transactionMatch,
} from "./schema";

/**
 * Data access for matching (M3 phase 6, ADR-057). Every writer locks the
 * bank line first (`lockTransaction`), then billing locks the payment and
 * its statements.
 */
export type BankTransactionRow = typeof bankTransaction.$inferSelect;
export type SuggestionRow = typeof matchSuggestion.$inferSelect;
export type MatchRow = typeof transactionMatch.$inferSelect;

export async function lockTransaction(tx: Tx, id: string): Promise<BankTransactionRow | undefined> {
  const [row] = await tx
    .select()
    .from(bankTransaction)
    .where(eq(bankTransaction.id, id))
    .for("update");
  return row;
}

export async function selectTransaction(db: DbExecutor, id: string) {
  const [row] = await db.select().from(bankTransaction).where(eq(bankTransaction.id, id));
  return row;
}

/** Lines of an import still waiting for a decision, oldest booking first. */
export async function selectUndecidedIds(db: DbExecutor, importId: string): Promise<string[]> {
  const rows = await db
    .select({ id: bankTransaction.id })
    .from(bankTransaction)
    .where(
      and(
        eq(bankTransaction.importId, importId),
        inArray(bankTransaction.status, ["unmatched", "suggested"]),
      ),
    )
    .orderBy(asc(bankTransaction.bookingDate), asc(bankTransaction.id));
  return rows.map((r) => r.id);
}

export async function setTransactionStatus(
  tx: Tx,
  id: string,
  status: BankTransactionRow["status"],
) {
  await tx.update(bankTransaction).set({ status }).where(eq(bankTransaction.id, id));
}

export async function selectOpenSuggestions(db: DbExecutor, transactionId: string) {
  return db
    .select()
    .from(matchSuggestion)
    .where(
      and(eq(matchSuggestion.bankTransactionId, transactionId), eq(matchSuggestion.status, "open")),
    )
    .orderBy(asc(matchSuggestion.rank));
}

/** Every suggestion a line has had, for not repeating rejected ones. */
export async function selectSuggestions(db: DbExecutor, transactionId: string) {
  return db
    .select()
    .from(matchSuggestion)
    .where(eq(matchSuggestion.bankTransactionId, transactionId));
}

export async function selectSuggestion(db: DbExecutor, id: string) {
  const [row] = await db.select().from(matchSuggestion).where(eq(matchSuggestion.id, id));
  return row;
}

/** Retires the line's open suggestions (a new run or a decision replaces them). */
export async function supersedeOpenSuggestions(tx: Tx, transactionId: string, keep?: string) {
  await tx
    .update(matchSuggestion)
    .set({ status: "superseded" })
    .where(
      and(
        eq(matchSuggestion.bankTransactionId, transactionId),
        eq(matchSuggestion.status, "open"),
        keep ? sql`${matchSuggestion.id} <> ${keep}` : undefined,
      ),
    );
}

export async function insertSuggestions(tx: Tx, rows: (typeof matchSuggestion.$inferInsert)[]) {
  if (rows.length > 0) await tx.insert(matchSuggestion).values(rows);
}

/** Decides an open suggestion; false when it was no longer open. */
export async function decideSuggestion(
  tx: Tx,
  id: string,
  status: "accepted" | "rejected",
  by: string,
  at: Date,
): Promise<boolean> {
  const rows = await tx
    .update(matchSuggestion)
    .set({ status, decidedBy: by, decidedAt: at })
    .where(and(eq(matchSuggestion.id, id), eq(matchSuggestion.status, "open")))
    .returning({ id: matchSuggestion.id });
  return rows.length === 1;
}

export async function selectActiveMatch(db: DbExecutor, transactionId: string) {
  const [row] = await db
    .select()
    .from(transactionMatch)
    .where(
      and(
        eq(transactionMatch.bankTransactionId, transactionId),
        isNull(transactionMatch.reversedAt),
      ),
    );
  return row;
}

export async function insertMatch(tx: Tx, row: typeof transactionMatch.$inferInsert) {
  await tx.insert(transactionMatch).values(row);
}

export async function markMatchReversed(tx: Tx, id: string, by: string, at: Date, reason: string) {
  await tx
    .update(transactionMatch)
    .set({ reversedAt: at, reversedBy: by, reverseReason: reason })
    .where(eq(transactionMatch.id, id));
}

/** Rules in force, oldest first (the engine keeps the first hit of each kind). */
export async function selectActiveRules(db: DbExecutor) {
  return db
    .select({
      id: expenseRule.id,
      categoryId: expenseRule.categoryId,
      counterpartyIban: expenseRule.counterpartyIban,
      counterpartyIdno: expenseRule.counterpartyIdno,
      purposeContains: expenseRule.purposeContains,
    })
    .from(expenseRule)
    .innerJoin(expenseCategory, eq(expenseCategory.id, expenseRule.categoryId))
    .where(and(isNull(expenseRule.archivedAt), isNull(expenseCategory.archivedAt)))
    .orderBy(asc(expenseRule.createdAt), asc(expenseRule.id));
}

export async function selectCategory(db: DbExecutor, id: string) {
  const [row] = await db.select().from(expenseCategory).where(eq(expenseCategory.id, id));
  return row;
}

export async function insertRule(tx: Tx, row: typeof expenseRule.$inferInsert) {
  await tx.insert(expenseRule).values(row);
}

export const TRANSACTION_TABS = ["review", "unmatched", "matched", "debits"] as const;
export type TransactionTab = (typeof TRANSACTION_TABS)[number];

export interface TransactionListRow {
  id: string;
  bookingDate: string;
  direction: string;
  amountBani: bigint;
  counterpartyName: string | null;
  counterpartyIban: string | null;
  purpose: string | null;
  status: string;
  accountLabel: string | null;
  /** The best open suggestion, or the active decision. */
  rule: string | null;
  clientId: string | null;
  categoryId: string | null;
}

const TAB_FILTER: Record<TransactionTab, ReturnType<typeof sql>> = {
  // Debit suggestions (category rules) wait in Debits, so the tabs never overlap.
  review: sql`t.status = 'suggested' AND t.direction = 'credit'`,
  unmatched: sql`t.status = 'unmatched' AND t.direction = 'credit'`,
  matched: sql`t.status IN ('matched','categorized')`,
  debits: sql`t.direction = 'debit' AND t.status IN ('unmatched','suggested')`,
};

/** A queue tab, newest booking first (at most `limit` lines). */
export async function selectTransactionList(
  db: DbExecutor,
  tab: TransactionTab,
  limit: number,
  f: { categoryCode?: string; month?: string } = {},
): Promise<TransactionListRow[]> {
  const month = f.month ? `${f.month}-01` : null;
  const res = await db.execute<{
    id: string;
    booking_date: string;
    direction: string;
    amount_bani: string;
    counterparty_name: string | null;
    counterparty_iban: string | null;
    purpose: string | null;
    status: string;
    account_label: string | null;
    rule: string | null;
    client_id: string | null;
    category_id: string | null;
  }>(sql`
    SELECT t.id, t.booking_date::text AS booking_date, t.direction, t.amount_bani::text AS amount_bani,
           t.counterparty_name, t.counterparty_iban, t.purpose, t.status, a.label AS account_label,
           coalesce(m.rule, s.rule) AS rule,
           coalesce(m.client_id, s.client_id) AS client_id,
           coalesce(m.expense_category_id, s.expense_category_id) AS category_id
      FROM bank.bank_transaction t
      LEFT JOIN bank.bank_account a ON a.id = t.bank_account_id
      LEFT JOIN bank.transaction_match m ON m.bank_transaction_id = t.id AND m.reversed_at IS NULL
      LEFT JOIN LATERAL (
        SELECT x.rule, x.client_id, x.expense_category_id FROM bank.match_suggestion x
         WHERE x.bank_transaction_id = t.id AND x.status = 'open'
         ORDER BY x.rank LIMIT 1) s ON true
     WHERE ${TAB_FILTER[tab]}
       ${
         f.categoryCode
           ? sql`AND EXISTS (SELECT 1 FROM bank.expense_category c
                  WHERE c.id = m.expense_category_id AND c.code = ${f.categoryCode})`
           : sql``
       }
       ${
         month
           ? sql`AND t.booking_date >= ${month}::date
                 AND t.booking_date < (${month}::date + interval '1 month')::date`
           : sql``
       }
     ORDER BY t.booking_date DESC, t.id DESC
     LIMIT ${limit}`);
  return res.rows.map((r) => ({
    id: r.id,
    bookingDate: r.booking_date,
    direction: r.direction,
    amountBani: BigInt(r.amount_bani),
    counterpartyName: r.counterparty_name,
    counterpartyIban: r.counterparty_iban,
    purpose: r.purpose,
    status: r.status,
    accountLabel: r.account_label,
    rule: r.rule,
    clientId: r.client_id,
    categoryId: r.category_id,
  }));
}

export interface IncomingLine {
  bookingDate: string;
  amountBani: bigint;
  counterpartyName: string;
  purpose: string | null;
  status: string;
  /** The client of the decision in force; a mere suggestion doesn't count. */
  clientId: string | null;
}

/**
 * Money that came in from a named payer, newest first (at most `limit` lines).
 * Lines put in a category (refunds, loans, own transfers) are left out: they
 * are not a client's payment, and may be a colleague's returned pay.
 */
export async function selectIncomingLines(
  db: DbExecutor,
  limit: number,
  month: string | null,
): Promise<IncomingLine[]> {
  const first = month && `${month}-01`;
  const res = await db.execute<{
    booking_date: string;
    amount_bani: string;
    counterparty_name: string;
    purpose: string | null;
    status: string;
    client_id: string | null;
  }>(sql`
    SELECT t.booking_date::text AS booking_date, t.amount_bani::text AS amount_bani,
           t.counterparty_name, t.purpose, t.status, m.client_id
      FROM bank.bank_transaction t
      LEFT JOIN bank.transaction_match m ON m.bank_transaction_id = t.id AND m.reversed_at IS NULL
     WHERE t.direction = 'credit' AND t.counterparty_name <> ''
       AND m.expense_category_id IS NULL
       ${
         first
           ? sql`AND t.booking_date >= ${first}::date
                 AND t.booking_date < (${first}::date + interval '1 month')::date`
           : sql``
       }
     ORDER BY t.booking_date DESC, t.id DESC
     LIMIT ${limit}`);
  return res.rows.map((r) => ({
    bookingDate: r.booking_date,
    amountBani: BigInt(r.amount_bani),
    counterpartyName: r.counterparty_name,
    purpose: r.purpose,
    status: r.status,
    clientId: r.client_id,
  }));
}

/** Lines per tab (the tab labels show them). */
export async function selectTabCounts(db: DbExecutor): Promise<Record<TransactionTab, number>> {
  const res = await db.execute<Record<TransactionTab, string>>(sql`
    SELECT count(*) FILTER (WHERE ${TAB_FILTER.review}) AS review,
           count(*) FILTER (WHERE ${TAB_FILTER.unmatched}) AS unmatched,
           count(*) FILTER (WHERE ${TAB_FILTER.matched}) AS matched,
           count(*) FILTER (WHERE ${TAB_FILTER.debits}) AS debits
      FROM bank.bank_transaction t`);
  const r = res.rows[0]!;
  return {
    review: Number(r.review),
    unmatched: Number(r.unmatched),
    matched: Number(r.matched),
    debits: Number(r.debits),
  };
}

/** Every decision a line has had, newest first. */
export async function selectMatches(db: DbExecutor, transactionId: string) {
  return db
    .select()
    .from(transactionMatch)
    .where(eq(transactionMatch.bankTransactionId, transactionId))
    .orderBy(sql`${transactionMatch.decidedAt} DESC`);
}

export async function selectAccountLabel(db: DbExecutor, accountId: string) {
  const res = await db.execute<{ label: string; iban: string }>(
    sql`SELECT label, iban FROM bank.bank_account WHERE id = ${accountId}`,
  );
  return res.rows[0];
}

/** Rules in force with their category, newest first (settings page). */
export async function selectRuleList(db: DbExecutor) {
  return db
    .select({
      id: expenseRule.id,
      categoryId: expenseRule.categoryId,
      counterpartyIban: expenseRule.counterpartyIban,
      counterpartyIdno: expenseRule.counterpartyIdno,
      purposeContains: expenseRule.purposeContains,
      createdAt: expenseRule.createdAt,
    })
    .from(expenseRule)
    .where(isNull(expenseRule.archivedAt))
    .orderBy(sql`${expenseRule.createdAt} DESC`, asc(expenseRule.id))
    .limit(1000);
}

/** Archives a rule in force; false when it was not (any more). */
/** "archived" when this call archived it, "already" when it was archived before, "missing" otherwise. */
export async function archiveRule(
  tx: Tx,
  id: string,
  by: string,
  at: Date,
): Promise<"archived" | "already" | "missing"> {
  const rows = await tx
    .update(expenseRule)
    .set({ archivedAt: at, archivedBy: by })
    .where(and(eq(expenseRule.id, id), isNull(expenseRule.archivedAt)))
    .returning({ id: expenseRule.id });
  if (rows.length === 1) return "archived";
  const [old] = await tx
    .select({ id: expenseRule.id })
    .from(expenseRule)
    .where(eq(expenseRule.id, id));
  return old ? "already" : "missing";
}
