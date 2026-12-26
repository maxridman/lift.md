import type { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";
import type { DbExecutor } from "@/platform/db/transaction";
import { quantityMilli, roundDiv } from "@/platform/money";

import {
  countOrdersWithoutQuote,
  type OrderRow,
  selectImportRates,
  selectLocalQuotes,
  selectOrders,
  selectQuoteLines,
} from "../db/quotes";
import { type RequestLineRow, selectLinesOf } from "../db/requests";
import { allocate } from "../engine/landed-cost";
import { normalizeCode } from "../engine/safety";
import { type NotCounted, type ReferencePrice, savingOf } from "../engine/savings";
import { savingsSchema } from "../schemas";
import { type QuoteView, viewOf } from "./quotes";

/**
 * What choosing a quote saved in a year (ADR-109): an estimate for the buyer
 * and management, from quotes, amounts paid and earlier orders. Nothing is
 * stored; the same year always gives the figures its orders have today.
 */
export interface SavingLine {
  requestId: string;
  number: string;
  orderedAt: Date;
  requestLineId: string;
  name: string;
  seller: string;
  /** Delivered, with VAT, extra pieces included; null while some costs aren't known. */
  costBani: bigint | null;
  reference: ReferencePrice | null;
  referenceBani: bigint | null;
  /** Below zero when it cost more than the reference. */
  savedBani: bigint | null;
  /** Why there is no figure. */
  notCounted: NotCounted | null;
}

export interface SavingsReport {
  year: number;
  /** Of the counted items only. */
  savedBani: bigint;
  costBani: bigint;
  counted: number;
  notCounted: number;
  /** Orders placed without choosing a quote: nothing is known about their price. */
  withoutQuote: number;
  /** More orders than one report looks through; the oldest are left out. */
  truncated: boolean;
  lines: SavingLine[];
}

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

const MAX_ORDERS = 1000;
/** Earlier orders looked through for the year's part numbers. */
const MAX_EARLIER = 5000;

interface Order {
  row: OrderRow;
  view: QuoteView;
  lines: { line: RequestLineRow; code: string | null; costBani: bigint | null }[];
}

/** What each item cost: its part of what was paid, else its quote once every cost is known. */
function orderOf(row: OrderRow, lines: readonly RequestLineRow[], view: QuoteView): Order {
  const totals = view.cost.lines.map((l) => l.totalBani);
  const complete = view.cost.missing.length === 0;
  const costs = row.paidBani === null ? (complete ? totals : null) : allocate(row.paidBani, totals);
  return {
    row,
    view,
    lines: lines.map((line) => {
      const i = view.cost.lines.findIndex((l) => l.id === line.id);
      return { line, code: normalizeCode(line.code), costBani: costs?.[i] ?? null };
    }),
  };
}

/** The last earlier order of the same number whose cost is known. */
function previousOf(
  earlier: readonly Order[],
  order: Order,
  code: string | null,
): ReferencePrice | null {
  if (!code) return null;
  for (const e of earlier) {
    if (e.row.orderedAt >= order.row.orderedAt || e.row.requestId === order.row.requestId) continue;
    const same = e.lines.find((l) => l.code === code && l.costBani !== null);
    if (!same) continue;
    const bought = e.view.lines.find((l) => l.requestLineId === same.line.id)!.quantity;
    return {
      kind: "previous",
      perUnitBani: roundDiv(same.costBani! * 1000n, quantityMilli(bought)),
      seller: e.view.seller,
      day: todayInChisinau(e.row.orderedAt),
    };
  }
  return null;
}

/** The Moldovan prices of one item, from quotes on the same request with every cost known. */
const localPrices = (views: readonly QuoteView[], lineId: string): ReferencePrice[] =>
  views
    .filter((v) => v.cost.missing.length === 0)
    .flatMap((v) => {
      const cost = v.cost.lines.find((l) => l.id === lineId);
      return cost
        ? [{ kind: "local" as const, perUnitBani: cost.perUnitBani, seller: v.seller, day: null }]
        : [];
    });

export async function getSavings(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof savingsSchema>,
  deps: { now?: () => Date } = {},
): Promise<SavingsReport> {
  authorize(ctx, "procurement.read");
  authorize(ctx, "procurement.quote.read");
  const { year } = savingsSchema.parse(input);
  const from = chisinauTimeOn(`${year}-01-01`, 0);
  const before = chisinauTimeOn(`${year + 1}-01-01`, 0);
  const today = todayInChisinau((deps.now ?? (() => new Date()))());

  const [found, withoutQuote, rates] = await Promise.all([
    selectOrders(db, { from, before, limit: MAX_ORDERS + 1 }),
    countOrdersWithoutQuote(db, from, before),
    selectImportRates(db),
  ]);
  const rows = found.slice(0, MAX_ORDERS);
  const ids = rows.map((r) => r.requestId);
  const ownLines = await selectLinesOf(db, ids);
  const codes = new Set(ownLines.flatMap((l) => normalizeCode(l.code) ?? []));
  const [earlierFound, local] = await Promise.all([
    selectOrders(db, { before, codes: [...codes], limit: MAX_EARLIER + 1 }),
    selectLocalQuotes(db, ids),
  ]);
  const earlierRows = earlierFound.slice(0, MAX_EARLIER);
  const known = new Set(ids);
  const [otherLines, priceLines] = await Promise.all([
    selectLinesOf(
      db,
      earlierRows.map((r) => r.requestId).filter((id) => !known.has(id)),
    ),
    selectQuoteLines(db, [...new Set([...rows, ...earlierRows, ...local].map((r) => r.quote.id))]),
  ]);
  const linesOf = groupBy([...ownLines, ...otherLines], (l) => l.requestId);
  const pricesOf = groupBy(priceLines, (l) => l.quoteId);
  const view = (r: Pick<OrderRow, "quote" | "supplierName">) =>
    viewOf(r, linesOf.get(r.quote.requestId) ?? [], pricesOf.get(r.quote.id) ?? [], rates, today);
  const toOrder = (r: OrderRow) => orderOf(r, linesOf.get(r.requestId) ?? [], view(r));
  const earlier = earlierRows.map(toOrder);
  const localOf = groupBy(
    local.map((r) => ({ id: r.quote.requestId, view: view(r) })),
    (l) => l.id,
  );

  const lines = rows.map(toOrder).flatMap((order) =>
    order.lines.map(({ line, code, costBani }): SavingLine => {
      const saving = savingOf({
        neededMilli: quantityMilli(line.quantity),
        costBani,
        previous: previousOf(earlier, order, code),
        local: localPrices(
          (localOf.get(order.row.requestId) ?? []).map((l) => l.view),
          line.id,
        ),
      });
      return {
        requestId: order.row.requestId,
        number: order.row.number,
        orderedAt: order.row.orderedAt,
        requestLineId: line.id,
        name: line.name,
        seller: order.view.seller,
        costBani,
        reference: saving.counted ? saving.reference : null,
        referenceBani: saving.counted ? saving.referenceBani : null,
        savedBani: saving.counted ? saving.savedBani : null,
        notCounted: saving.counted ? null : saving.reason,
      };
    }),
  );
  const counted = lines.filter((l) => l.savedBani !== null);
  return {
    year,
    savedBani: counted.reduce((sum, l) => sum + l.savedBani!, 0n),
    costBani: counted.reduce((sum, l) => sum + l.costBani!, 0n),
    counted: counted.length,
    notCounted: lines.length - counted.length,
    withoutQuote,
    truncated: found.length > MAX_ORDERS || earlierFound.length > MAX_EARLIER,
    lines,
  };
}
