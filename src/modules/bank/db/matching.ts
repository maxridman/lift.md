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
