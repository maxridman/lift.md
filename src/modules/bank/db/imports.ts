import { and, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { bankAccount, bankImport, bankTransaction } from "./schema";

/** Data access for statement imports and their bank lines (M3 phase 4). */

export type BankImportRow = typeof bankImport.$inferSelect;
export type BankTransactionInsert = typeof bankTransaction.$inferInsert;

export async function insertImport(db: DbExecutor, row: typeof bankImport.$inferInsert) {
  await db.insert(bankImport).values(row);
}

export async function selectImport(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<BankImportRow | undefined> {
  const query = db.select().from(bankImport).where(eq(bankImport.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

/** Moves an import from one status; false when another worker got there first. */
export async function transitionImport(
  db: DbExecutor,
  id: string,
  from: BankImportRow["status"],
  set: Partial<typeof bankImport.$inferInsert>,
): Promise<boolean> {
  const rows = await db
    .update(bankImport)
    .set({ ...set, updatedAt: sql`now()` })
    .where(and(eq(bankImport.id, id), eq(bankImport.status, from)))
    .returning({ id: bankImport.id });
  return rows.length > 0;
}

/** An earlier import of the same bytes that did not fail. */
export async function selectLiveImportBySha(db: DbExecutor, sha256: string) {
  const [row] = await db
    .select({ id: bankImport.id })
    .from(bankImport)
    .where(and(eq(bankImport.fileSha256, sha256), ne(bankImport.status, "failed")))
    .limit(1);
  return row;
}

/** Newest first, with the account's label and IBAN; `id` narrows to one import. */
export async function selectImportPage(db: DbExecutor, opts: { limit: number; id?: string }) {
  return db
    .select({
      import: bankImport,
      accountLabel: bankAccount.label,
      accountIban: bankAccount.iban,
    })
    .from(bankImport)
    .leftJoin(bankAccount, eq(bankAccount.id, bankImport.bankAccountId))
    .where(opts.id ? eq(bankImport.id, opts.id) : undefined)
    .orderBy(desc(bankImport.createdAt))
    .limit(opts.limit);
}

/**
 * The account a statement belongs to. With `share`, an archive waits for the
 * commit (and the commit waits for an archive), so no line lands on an
 * account archived meanwhile.
 */
export async function selectAccountByIban(
  db: DbExecutor,
  iban: string,
  opts: { share?: boolean } = {},
) {
  const query = db.select().from(bankAccount).where(eq(bankAccount.iban, iban));
  const [row] = await (opts.share ? query.for("share") : query);
  return row;
}

export async function selectKnownHashes(
  db: DbExecutor,
  hashes: readonly string[],
): Promise<Set<string>> {
  const known = new Set<string>();
  // Chunks keep each statement's parameter list small (a file has at most 5,000 lines).
  for (let i = 0; i < hashes.length; i += 1000) {
    const chunk = hashes.slice(i, i + 1000);
    const rows = await db
      .select({ hash: bankTransaction.dedupHash })
      .from(bankTransaction)
      .where(inArray(bankTransaction.dedupHash, chunk));
    for (const r of rows) known.add(r.hash);
  }
  return known;
}

/** Inserts new lines; a line already known (same hash or bank id) is skipped. */
export async function insertTransactions(
  db: DbExecutor,
  rows: readonly BankTransactionInsert[],
): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const inserted = await db
      .insert(bankTransaction)
      .values(rows.slice(i, i + 500))
      .onConflictDoNothing()
      .returning({ id: bankTransaction.id });
    ids.push(...inserted.map((r) => r.id));
  }
  return ids;
}

/** Imports a job left behind (worker crash or expiry): still working, untouched since `before`. */
export async function selectStaleImportIds(db: DbExecutor, before: Date): Promise<string[]> {
  const rows = await db
    .select({ id: bankImport.id })
    .from(bankImport)
    .where(
      and(
        inArray(bankImport.status, ["queued", "parsing", "committing"]),
        lt(bankImport.updatedAt, before),
      ),
    )
    .limit(100);
  return rows.map((r) => r.id);
}
