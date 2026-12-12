import { asc, eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { bankAccount, expenseCategory } from "./schema";

/** Data access for own accounts and expense categories (M3 phase 1). */

export type BankAccountRow = typeof bankAccount.$inferSelect;
export type ExpenseCategoryRow = typeof expenseCategory.$inferSelect;

export async function selectBankAccounts(db: DbExecutor): Promise<BankAccountRow[]> {
  return db
    .select()
    .from(bankAccount)
    .orderBy(sql`${bankAccount.archivedAt} IS NOT NULL`, asc(bankAccount.label));
}

export async function selectBankAccount(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<BankAccountRow | undefined> {
  const query = db.select().from(bankAccount).where(eq(bankAccount.id, id));
  // "no key update": an archive does not wait for imports inserting lines that reference the account.
  const [row] = await (opts.lock ? query.for("no key update") : query);
  return row;
}

export async function insertBankAccount(db: DbExecutor, row: typeof bankAccount.$inferInsert) {
  await db.insert(bankAccount).values(row);
}

export async function markBankAccountArchived(db: DbExecutor, id: string, by: string) {
  await db
    .update(bankAccount)
    .set({ archivedAt: sql`now()`, archivedBy: by })
    .where(eq(bankAccount.id, id));
}

export async function selectExpenseCategories(db: DbExecutor): Promise<ExpenseCategoryRow[]> {
  return db.select().from(expenseCategory).orderBy(asc(expenseCategory.code));
}
