import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  isNotNull,
  lt,
  lte,
  ne,
  notExists,
  sql,
} from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { CODE_SEPARATORS } from "../engine/safety";
import {
  importRate,
  purchaseCost,
  purchaseRequest,
  purchaseRequestLine,
  quote,
  quoteLine,
  supplier,
} from "./schema";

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

/** As `normalizeCode` does it. */
const plainCode = sql<string>`upper(regexp_replace(${purchaseRequestLine.code}, ${CODE_SEPARATORS}, '', 'g'))`;

export interface PreviousPurchaseRow {
  code: string;
  requestLineId: string;
  requestId: string;
  number: string;
  orderedAt: Date;
  quote: QuoteRow;
  supplierName: string | null;
  paidBani: bigint | null;
}

/**
 * The latest orders, at most `perCode` of each part number, placed on a chosen
 * quote; cancelled ones left out. An order that names the number twice gives two rows.
 */
export async function selectPreviousPurchases(
  db: DbExecutor,
  opts: { codes: readonly string[]; exceptRequestId: string; perCode: number },
): Promise<PreviousPurchaseRow[]> {
  if (opts.codes.length === 0) return [];
  const ranked = db
    .select({
      code: plainCode.as("plain_code"),
      requestLineId: sql<string>`${purchaseRequestLine.id}`.as("line_id"),
      requestId: sql<string>`${purchaseRequest.id}`.as("order_id"),
      place:
        sql<number>`dense_rank() OVER (PARTITION BY ${plainCode} ORDER BY ${purchaseRequest.orderedAt} DESC, ${purchaseRequest.id})`.as(
          "place",
        ),
    })
    .from(purchaseRequestLine)
    .innerJoin(purchaseRequest, eq(purchaseRequest.id, purchaseRequestLine.requestId))
    .innerJoin(quote, and(eq(quote.requestId, purchaseRequest.id), isNotNull(quote.chosenAt)))
    .innerJoin(
      quoteLine,
      and(
        eq(quoteLine.quoteId, quote.id),
        eq(quoteLine.requestLineId, purchaseRequestLine.id),
        isNotNull(quoteLine.unitPriceMinor),
      ),
    )
    .where(
      and(
        inArray(plainCode, [...opts.codes]),
        ne(purchaseRequest.id, opts.exceptRequestId),
        inArray(purchaseRequest.status, ["ordered", "partially_received", "received"]),
      ),
    )
    .as("ranked");
  const rows = await db
    .select({
      code: ranked.code,
      requestLineId: ranked.requestLineId,
      requestId: ranked.requestId,
      number: purchaseRequest.number,
      orderedAt: purchaseRequest.orderedAt,
      quote,
      supplierName: supplier.name,
      paidBani: purchaseCost.paidBani,
    })
    .from(ranked)
    .innerJoin(purchaseRequest, eq(purchaseRequest.id, ranked.requestId))
    .innerJoin(quote, and(eq(quote.requestId, ranked.requestId), isNotNull(quote.chosenAt)))
    .leftJoin(supplier, eq(supplier.id, quote.supplierId))
    .leftJoin(purchaseCost, eq(purchaseCost.requestId, ranked.requestId))
    .where(lte(ranked.place, opts.perCode))
    .orderBy(desc(purchaseRequest.orderedAt), asc(ranked.requestLineId));
  return rows.map((r) => ({ ...r, orderedAt: r.orderedAt! }));
}

export interface OrderRow {
  requestId: string;
  number: string;
  orderedAt: Date;
  quote: QuoteRow;
  supplierName: string | null;
  paidBani: bigint | null;
}

const isOrdered = inArray(purchaseRequest.status, ["ordered", "partially_received", "received"]);

/**
 * Orders placed on a chosen quote, the latest first; cancelled ones left out.
 * With `codes`, only those that hold one of these part numbers.
 */
export async function selectOrders(
  db: DbExecutor,
  opts: { from?: Date; before: Date; codes?: readonly string[]; limit: number },
): Promise<OrderRow[]> {
  if (opts.codes?.length === 0) return [];
  const rows = await db
    .select({
      requestId: purchaseRequest.id,
      number: purchaseRequest.number,
      orderedAt: purchaseRequest.orderedAt,
      quote,
      supplierName: supplier.name,
      paidBani: purchaseCost.paidBani,
    })
    .from(purchaseRequest)
    .innerJoin(quote, and(eq(quote.requestId, purchaseRequest.id), isNotNull(quote.chosenAt)))
    .leftJoin(supplier, eq(supplier.id, quote.supplierId))
    .leftJoin(purchaseCost, eq(purchaseCost.requestId, purchaseRequest.id))
    .where(
      and(
        isOrdered,
        lt(purchaseRequest.orderedAt, opts.before),
        opts.from ? gte(purchaseRequest.orderedAt, opts.from) : undefined,
        opts.codes
          ? inArray(
              purchaseRequest.id,
              db
                .select({ id: purchaseRequestLine.requestId })
                .from(purchaseRequestLine)
                .where(inArray(plainCode, [...opts.codes])),
            )
          : undefined,
      ),
    )
    .orderBy(desc(purchaseRequest.orderedAt), desc(purchaseRequest.id))
    .limit(opts.limit);
  return rows.map((r) => ({ ...r, orderedAt: r.orderedAt! }));
}

/** Orders of a period placed without choosing a quote. */
export async function countOrdersWithoutQuote(
  db: DbExecutor,
  from: Date,
  before: Date,
): Promise<number> {
  return db.$count(
    purchaseRequest,
    and(
      isOrdered,
      gte(purchaseRequest.orderedAt, from),
      lt(purchaseRequest.orderedAt, before),
      notExists(
        db
          .select({ id: quote.id })
          .from(quote)
          .where(and(eq(quote.requestId, purchaseRequest.id), isNotNull(quote.chosenAt))),
      ),
    ),
  );
}

/** Quotes of several requests that weren't withdrawn and buy inside Moldova, not chosen. */
export async function selectLocalQuotes(
  db: DbExecutor,
  requestIds: readonly string[],
): Promise<{ quote: QuoteRow; supplierName: string | null }[]> {
  if (requestIds.length === 0) return [];
  return db
    .select({ quote, supplierName: supplier.name })
    .from(quote)
    .leftJoin(supplier, eq(supplier.id, quote.supplierId))
    .where(
      and(
        inArray(quote.requestId, [...requestIds]),
        eq(quote.supply, "domestic"),
        isNull(quote.withdrawnAt),
        isNull(quote.chosenAt),
      ),
    );
}
