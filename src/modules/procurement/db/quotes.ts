import { and, asc, desc, eq, inArray, isNull, isNotNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { importRate, purchaseCost, quote, quoteLine, supplier } from "./schema";

/** Data access for quotes, import rates and amounts paid (ADR-106). */

export type QuoteRow = typeof quote.$inferSelect;
export type QuoteLineRow = typeof quoteLine.$inferSelect;
export type ImportRateRow = typeof importRate.$inferSelect;
export type PurchaseCostRow = typeof purchaseCost.$inferSelect;
type NewQuoteLine = typeof quoteLine.$inferInsert;

export async function insertQuote(
  tx: Tx,
  row: typeof quote.$inferInsert,
  lines: NewQuoteLine[],
): Promise<void> {
  await tx.insert(quote).values(row);
  await tx.insert(quoteLine).values(lines);
}

export async function selectQuote(db: DbExecutor, id: string): Promise<QuoteRow | undefined> {
  const [row] = await db.select().from(quote).where(eq(quote.id, id));
  return row;
}

/** A request's quotes that weren't withdrawn, oldest first, with the supplier's name. */
export async function selectQuotes(
  db: DbExecutor,
  requestId: string,
): Promise<{ quote: QuoteRow; supplierName: string | null }[]> {
  return db
    .select({ quote, supplierName: supplier.name })
    .from(quote)
    .leftJoin(supplier, eq(supplier.id, quote.supplierId))
    .where(and(eq(quote.requestId, requestId), isNull(quote.withdrawnAt)))
    .orderBy(asc(quote.createdAt), asc(quote.id));
}

export async function selectChosenQuote(
  db: DbExecutor,
  requestId: string,
): Promise<QuoteRow | undefined> {
  const [row] = await db
    .select()
    .from(quote)
    .where(and(eq(quote.requestId, requestId), isNotNull(quote.chosenAt)));
  return row;
}

export async function selectQuoteLines(
  db: DbExecutor,
  quoteIds: readonly string[],
): Promise<QuoteLineRow[]> {
  if (quoteIds.length === 0) return [];
  return db
    .select()
    .from(quoteLine)
    .where(inArray(quoteLine.quoteId, [...quoteIds]));
}

export async function updateQuoteRow(
  tx: Tx,
  id: string,
  set: Partial<Omit<QuoteRow, "id" | "requestId" | "version" | "createdBy" | "createdAt">>,
  by: string,
  at: Date,
): Promise<void> {
  await tx
    .update(quote)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${quote.version} + 1` })
    .where(eq(quote.id, id));
}

export async function updateQuoteLineRow(
  tx: Tx,
  {
    quoteId,
    requestLineId,
    ...set
  }: Pick<QuoteLineRow, "quoteId" | "requestLineId"> & Partial<QuoteLineRow>,
): Promise<void> {
  await tx
    .update(quoteLine)
    .set(set)
    .where(and(eq(quoteLine.quoteId, quoteId), eq(quoteLine.requestLineId, requestLineId)));
}

/** Every import rate, the latest first. */
export async function selectImportRates(db: DbExecutor): Promise<ImportRateRow[]> {
  return db
    .select()
    .from(importRate)
    .orderBy(asc(importRate.kind), asc(importRate.tariffCode), desc(importRate.effectiveFrom));
}

/** Adds a rate, or corrects the one with the same kind, code, origin and day. */
export async function upsertImportRate(
  tx: Tx,
  row: typeof importRate.$inferInsert,
): Promise<{ id: string }> {
  const [saved] = await tx
    .insert(importRate)
    .values(row)
    .onConflictDoUpdate({
      target: [importRate.kind, importRate.tariffCode, importRate.origin, importRate.effectiveFrom],
      set: { rateBp: row.rateBp, updatedBy: row.updatedBy, updatedAt: row.updatedAt },
    })
    .returning({ id: importRate.id });
  return saved!;
}

export async function selectPurchaseCost(
  db: DbExecutor,
  requestId: string,
): Promise<PurchaseCostRow | undefined> {
  const [row] = await db.select().from(purchaseCost).where(eq(purchaseCost.requestId, requestId));
  return row;
}

export async function upsertPurchaseCost(
  tx: Tx,
  row: typeof purchaseCost.$inferInsert,
): Promise<void> {
  await tx
    .insert(purchaseCost)
    .values(row)
    .onConflictDoUpdate({
      target: purchaseCost.requestId,
      set: { paidBani: row.paidBani, updatedBy: row.updatedBy, updatedAt: row.updatedAt },
    });
}
