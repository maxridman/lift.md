import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { officialRateOn } from "@/modules/currency";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import type { JsonValue } from "@/platform/json";
import { lineWithinLimit, parseRateE6, quantityMilli, roundDiv, toBani } from "@/platform/money";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type ImportRateRow,
  insertQuote,
  type QuoteLineRow,
  type QuoteRow,
  selectChosenQuote,
  selectImportRates,
  selectPreviousPurchases,
  selectPurchaseCost,
  selectQuote,
  selectQuoteLines,
  selectQuotes,
  updateQuoteLineRow,
  updateQuoteRow,
  upsertImportRate,
  upsertPurchaseCost,
} from "../db/quotes";
import {
  type RequestLineRow,
  type RequestRow,
  selectLines,
  selectLinesOf,
  selectRequest,
  selectSupplier,
  setLineOrdered,
  updateRequestRow,
} from "../db/requests";
import {
  cheapestQuotes,
  type Condition,
  type Currency,
  type LandedCost,
  landedCost,
  type Origin,
  pickRate,
  type RateKind,
  rateOn,
  type SupplyType,
  type VatMode,
} from "../engine/landed-cost";
import { normalizeCode } from "../engine/safety";
import {
  chooseQuoteSchema,
  createQuoteSchema,
  quoteVersionSchema,
  requestIdSchema,
  setImportRateSchema,
  setPaidAmountSchema,
  updateQuoteSchema,
} from "../schemas";

/**
 * Suppliers' quotes on a purchase request and what each costs delivered
 * (ADR-106). Prices are seen only with procurement.quote.read, so they never
 * travel with the request itself (`getRequest`). Quotes change while the
 * request is new; ordering freezes them with the rates that applied.
 */
export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "procurement.read" as const;
const MANAGE = "procurement.manage" as const;
const QUOTE_READ = "procurement.quote.read" as const;
const SETTINGS = "procurement.sourcing.settings" as const;

/** Who edits quotes: whoever buys, and may see prices. */
function authorizeEdit(ctx: ActorContext): string {
  authorize(ctx, MANAGE);
  authorize(ctx, QUOTE_READ);
  return actingUser(ctx, MANAGE);
}

export type ImportRate = Pick<
  ImportRateRow,
  "id" | "rateBp" | "effectiveFrom" | "tariffCode" | "updatedAt"
> & { kind: RateKind; origin: Origin | null };

interface Rates {
  vatBp: number;
  procedureFeeBp: number | null;
  dutyBp: (line: Pick<QuoteLineRow, "tariffCode" | "origin">) => number | null;
}

/** The rates in force on a day. */
function ratesOn(rows: readonly ImportRateRow[], on: string): Rates {
  const of = (kind: RateKind) => rows.filter((r) => r.kind === kind);
  const duty = of("duty");
  // Migration 0113 fills it in and rates are never removed, so this is a broken database, not "unknown".
  const vatBp = rateOn(of("vat"), on);
  if (vatBp === null) throw new Error(`no import VAT rate on ${on}`);
  return {
    vatBp,
    procedureFeeBp: rateOn(of("procedure_fee"), on),
    dutyBp: (l) => pickRate(duty, { tariffCode: l.tariffCode, origin: l.origin, on }),
  };
}

/**
 * The rates a quote is counted with: its own once ordered, today's until then
 * (customs charges what is in force when the goods arrive, not on the quote's day).
 */
function ratesOf(quote: QuoteRow, rows: readonly ImportRateRow[], today: string): Rates {
  if (quote.vatBp === null) return ratesOn(rows, today);
  return { vatBp: quote.vatBp, procedureFeeBp: quote.procedureFeeBp, dutyBp: () => null };
}

export interface QuoteView {
  id: string;
  version: number;
  supplierId: string | null;
  sellerName: string | null;
  /** The supplier's name, or the seller's. */
  seller: string;
  supply: SupplyType;
  vatMode: VatMode;
  currency: Currency;
  fxRate: string;
  fxDate: string;
  /** False: the National Bank's rate, taken because none was typed. */
  fxTyped: boolean;
  link: string | null;
  toBorderMinor: bigint | null;
  insuranceMinor: bigint | null;
  inlandBani: bigint | null;
  brokerBani: bigint | null;
  bankBani: bigint | null;
  deliveryDays: number | null;
  validUntil: string | null;
  note: string | null;
  chosen: boolean;
  /** Has a price for every item of the request. */
  coversAll: boolean;
  /** Every cost known and every item covered, and no quote costs less. */
  cheapest: boolean;
  cost: LandedCost;
  lines: {
    requestLineId: string;
    unitPriceMinor: bigint | null;
    quantity: string;
    condition: Condition;
    tariffCode: string | null;
    origin: Origin | null;
    /** The rate used; null when it isn't known. */
    dutyBp: number | null;
    dutyTyped: boolean;
  }[];
}

/** What the same part number cost before, on the quote it was ordered on. */
export interface PreviousPrice {
  requestLineId: string;
  requestId: string;
  number: string;
  orderedAt: Date;
  seller: string;
  /** Delivered, with VAT, for one piece as it was quoted. */
  perUnitBani: bigint;
  /** Some costs weren't known, so it cost more. */
  atLeast: boolean;
  /** What was really paid for one piece; null when nobody entered it or the order had other items too. */
  paidPerUnitBani: bigint | null;
}

export interface QuoteComparison {
  quotes: QuoteView[];
  previous: PreviousPrice[];
  paidBani: bigint | null;
}

/** One quote with its delivered cost, for this module's own services. */
export function viewOf(
  { quote, supplierName }: { quote: QuoteRow; supplierName: string | null },
  requestLines: readonly RequestLineRow[],
  quoteLines: readonly QuoteLineRow[],
  rateRows: readonly ImportRateRow[],
  today: string,
): QuoteView {
  const rates = ratesOf(quote, rateRows, today);
  const own = new Map(
    quoteLines.filter((l) => l.quoteId === quote.id).map((l) => [l.requestLineId, l]),
  );
  // In the request's order.
  const lines = requestLines
    .flatMap((r) => own.get(r.id) ?? [])
    .map((l) => ({ ...l, dutyBp: l.dutyBp ?? rates.dutyBp(l) }));
  const priced = lines.filter((l) => l.unitPriceMinor !== null);
  const cost = landedCost({
    supply: quote.supply as SupplyType,
    vatMode: quote.vatMode as VatMode,
    rateE6: parseRateE6(quote.fxRate)!,
    vatBp: rates.vatBp,
    procedureFeeBp: rates.procedureFeeBp,
    toBorderMinor: quote.toBorderMinor,
    insuranceMinor: quote.insuranceMinor,
    inlandBani: quote.inlandBani,
    brokerBani: quote.brokerBani,
    bankBani: quote.bankBani,
    lines: priced.map((l) => ({
      id: l.requestLineId,
      boughtMilli: quantityMilli(l.quantity),
      unitPriceMinor: l.unitPriceMinor!,
      dutyBp: l.dutyBp,
    })),
  });
  return {
    id: quote.id,
    version: quote.version,
    supplierId: quote.supplierId,
    sellerName: quote.sellerName,
    seller: supplierName ?? quote.sellerName ?? "",
    supply: quote.supply as SupplyType,
    vatMode: quote.vatMode as VatMode,
    currency: quote.currency as Currency,
    fxRate: quote.fxRate,
    fxDate: quote.fxDate,
    fxTyped: quote.fxTyped,
    link: quote.link,
    toBorderMinor: quote.toBorderMinor,
    insuranceMinor: quote.insuranceMinor,
    inlandBani: quote.inlandBani,
    brokerBani: quote.brokerBani,
    bankBani: quote.bankBani,
    deliveryDays: quote.deliveryDays,
    validUntil: quote.validUntil,
    note: quote.note,
    chosen: quote.chosenAt !== null,
    coversAll: priced.length === requestLines.length,
    cheapest: false,
    cost,
    lines: lines.map((l) => ({
      requestLineId: l.requestLineId,
      unitPriceMinor: l.unitPriceMinor,
      quantity: l.quantity,
      condition: l.condition as Condition,
      tariffCode: l.tariffCode,
      origin: l.origin as Origin | null,
      dutyBp: l.dutyBp,
      dutyTyped: l.dutyTyped,
    })),
  };
}

/** How many earlier orders of one part number are shown. */
const PREVIOUS_ORDERS = 3;

async function previousPrices(
  db: DbExecutor,
  requestId: string,
  requestLines: readonly RequestLineRow[],
  rates: readonly ImportRateRow[],
  today: string,
): Promise<PreviousPrice[]> {
  const codes = new Map(requestLines.map((l) => [l.id, normalizeCode(l.code)]));
  const rows = await selectPreviousPurchases(db, {
    codes: [...new Set(codes.values())].filter((c) => c !== null),
    exceptRequestId: requestId,
    perCode: PREVIOUS_ORDERS,
  });
  if (rows.length === 0) return [];
  // An order that lists the number twice (one part for each of two lifts) is still one price.
  const found = [...new Map(rows.map((r) => [`${r.code} ${r.requestId}`, r])).values()];
  const orders = [...new Map(found.map((f) => [f.requestId, f])).values()];
  const [orderLines, priceLines] = await Promise.all([
    selectLinesOf(
      db,
      orders.map((o) => o.requestId),
    ),
    selectQuoteLines(
      db,
      orders.map((o) => o.quote.id),
    ),
  ]);
  const views = new Map(
    orders.map((o) => {
      const own = orderLines.filter((l) => l.requestId === o.requestId);
      return [o.requestId, { own, view: viewOf(o, own, priceLines, rates, today) }];
    }),
  );
  return requestLines.flatMap((line) =>
    found
      .filter((f) => f.code === codes.get(line.id))
      .flatMap((f) => {
        const { own, view } = views.get(f.requestId)!;
        const cost = view.cost.lines.find((l) => l.id === f.requestLineId);
        if (!cost) return [];
        const bought = view.lines.find((l) => l.requestLineId === f.requestLineId)!.quantity;
        return [
          {
            requestLineId: line.id,
            requestId: f.requestId,
            number: f.number,
            orderedAt: f.orderedAt,
            seller: view.seller,
            perUnitBani: cost.perUnitBani,
            atLeast: view.cost.missing.length > 0,
            // One amount is paid for the whole order, so it tells a price only when it had one item.
            paidPerUnitBani:
              f.paidBani !== null && own.length === 1
                ? roundDiv(f.paidBani * 1000n, quantityMilli(bought))
                : null,
          },
        ];
      }),
  );
}

/** A request's quotes with their delivered cost in lei, what the same parts cost before, and what was paid. */
export async function getQuotes(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof requestIdSchema>,
  deps: Deps = {},
): Promise<QuoteComparison> {
  authorize(ctx, READ);
  authorize(ctx, QUOTE_READ);
  const { id } = requestIdSchema.parse(input);
  if (!(await selectRequest(db, id))) throw new NotFound();
  const [rows, requestLines, rates, paid] = await Promise.all([
    selectQuotes(db, id),
    selectLines(db, id),
    selectImportRates(db),
    selectPurchaseCost(db, id),
  ]);
  const quoteLines = await selectQuoteLines(
    db,
    rows.map((r) => r.quote.id),
  );
  const today = todayInChisinau(clock(deps));
  const views = rows.map((r) => viewOf(r, requestLines, quoteLines, rates, today));
  const cheapest = cheapestQuotes(
    views.map((v) => ({
      id: v.id,
      totalBani: v.cost.totalBani,
      complete: v.cost.missing.length === 0,
      coversAll: v.coversAll,
    })),
  );
  return {
    quotes: views.map((v) => ({ ...v, cheapest: cheapest.has(v.id) })),
    previous: await previousPrices(db, id, requestLines, rates, today),
    paidBani: paid?.paidBani ?? null,
  };
}

/** Locks the request first (as every other change of it does), so an order can't slip in between. */
async function lockNewRequest(tx: Tx, requestId: string): Promise<RequestRow> {
  const request = await selectRequest(tx, requestId, { lock: true });
  if (!request) throw new NotFound();
  if (request.status !== "new") throw new Conflict("quotes_closed");
  return request;
}

async function lockQuote(
  tx: Tx,
  input: { id: string; version: number },
): Promise<{ quote: QuoteRow; request: RequestRow }> {
  const found = await selectQuote(tx, input.id);
  if (!found) throw new NotFound();
  const request = await lockNewRequest(tx, found.requestId);
  // Read again under the lock.
  const quote = (await selectQuote(tx, input.id))!;
  if (quote.withdrawnAt || quote.version !== input.version) throw new Conflict("stale_quote");
  return { quote, request };
}

type QuoteData = Omit<z.output<typeof createQuoteSchema>, "requestId">;

const OLDEST_RATE_DAYS = 365;

/** The rate as typed, or the National Bank's for that day when left empty. */
async function exchangeRateOf(tx: Tx, ctx: ActorContext, data: QuoteData, day: string) {
  if (data.currency === "MDL") return { fxRate: "1", fxDate: day, fxTyped: true };
  if (data.fxRate) return { fxRate: data.fxRate, fxDate: day, fxTyped: true };
  const bank = can(ctx, "currency.read")
    ? await officialRateOn(tx, ctx, { currency: data.currency, day })
    : null;
  if (!bank) throw new Conflict("rate_unknown", [{ path: "fxRate", code: "rate_unknown" }]);
  const e6 = parseRateE6(bank.rate)!;
  data.lines.forEach((l, i) => {
    if (l.unitPrice !== null && !lineWithinLimit(l.quantity, toBani(l.unitPrice, e6))) {
      throw new Conflict("quote_too_large", [
        { path: `lines.${i}.unitPrice`, code: "quote_too_large" },
      ]);
    }
  });
  return { fxRate: bank.rate, fxDate: bank.day, fxTyped: false };
}

/** The quote's columns, from the checked form. */
async function quoteColumns(
  tx: Tx,
  ctx: ActorContext,
  data: QuoteData,
  at: Date,
  keepSupplier: string | null,
) {
  const today = todayInChisinau(at);
  const oldest = todayInChisinau(new Date(at.getTime() - OLDEST_RATE_DAYS * 86_400_000));
  const fxDate = data.fxDate ?? today;
  if (fxDate > today || fxDate < oldest) {
    throw new Conflict("quote_date", [{ path: "fxDate", code: "quote_date" }]);
  }
  if (data.supplierId && data.supplierId !== keepSupplier) {
    const s = await selectSupplier(tx, data.supplierId, { lock: "share" });
    if (!s) throw new Conflict("unknown_supplier", [{ path: "supplierId", code: "unknown" }]);
    if (s.archivedAt) {
      throw new Conflict("supplier_archived", [{ path: "supplierId", code: "supplier_archived" }]);
    }
  }
  const fx = await exchangeRateOf(tx, ctx, data, fxDate);
  const imported = data.supply === "import";
  return {
    supplierId: data.supplierId,
    sellerName: data.sellerName,
    supply: data.supply,
    // Import VAT is charged at the border, on top.
    vatMode: imported ? ("added" as const) : data.vatMode,
    currency: data.currency,
    ...fx,
    link: data.link ?? null,
    toBorderMinor: imported ? data.toBorder : null,
    insuranceMinor: imported ? data.insurance : null,
    inlandBani: data.inlandBani,
    brokerBani: imported ? data.brokerBani : null,
    bankBani: imported ? data.bankBani : null,
    deliveryDays: data.deliveryDays ?? null,
    validUntil: data.validUntil ?? null,
    note: data.note,
  };
}

/** One row for each item of the request, checked against what is needed. */
async function quoteLines(tx: Tx, requestId: string, quoteId: string, data: QuoteData) {
  const needed = await selectLines(tx, requestId);
  const ids = new Set(data.lines.map((l) => l.requestLineId));
  if (
    ids.size !== data.lines.length ||
    ids.size !== needed.length ||
    needed.some((l) => !ids.has(l.id))
  ) {
    throw new Conflict("quote_items_changed");
  }
  const byId = new Map(needed.map((l) => [l.id, l]));
  return data.lines.map((l, i) => {
    if (quantityMilli(l.quantity) < quantityMilli(byId.get(l.requestLineId)!.quantity)) {
      throw new Conflict("quote_quantity", [
        { path: `lines.${i}.quantity`, code: "quote_quantity" },
      ]);
    }
    const imported = data.supply === "import";
    return {
      quoteId,
      requestLineId: l.requestLineId,
      unitPriceMinor: l.unitPrice,
      quantity: l.quantity,
      condition: l.condition,
      tariffCode: imported ? l.tariffCode : null,
      origin: imported ? l.origin : null,
      dutyBp: imported ? l.duty : null,
      dutyTyped: imported && l.duty !== null,
    };
  });
}

type Columns = Awaited<ReturnType<typeof quoteColumns>>;
type Lines = Awaited<ReturnType<typeof quoteLines>>;

/** What the audit log keeps of a quote (amounts as text: JSON has no bigint). */
function auditOf(
  requestId: string,
  quote: Columns | QuoteRow,
  lines: Lines | readonly QuoteLineRow[],
): JsonValue {
  const text = (v: bigint | null) => (v === null ? null : String(v));
  return {
    requestId,
    supplierId: quote.supplierId,
    sellerName: quote.sellerName,
    supply: quote.supply,
    vatMode: quote.vatMode,
    currency: quote.currency,
    fxRate: quote.fxRate,
    fxDate: quote.fxDate,
    fxTyped: quote.fxTyped,
    link: quote.link,
    toBorderMinor: text(quote.toBorderMinor),
    insuranceMinor: text(quote.insuranceMinor),
    inlandBani: text(quote.inlandBani),
    brokerBani: text(quote.brokerBani),
    bankBani: text(quote.bankBani),
    deliveryDays: quote.deliveryDays,
    validUntil: quote.validUntil,
    note: quote.note,
    lines: lines.map((l) => ({
      requestLineId: l.requestLineId,
      unitPriceMinor: text(l.unitPriceMinor),
      quantity: l.quantity,
      condition: l.condition,
      tariffCode: l.tariffCode,
      origin: l.origin,
      dutyBp: l.dutyBp,
    })),
  };
}

export async function createQuote(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createQuoteSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  const by = authorizeEdit(ctx);
  const data = createQuoteSchema.parse(input);
  const at = clock(deps);
  const id = newId();
  await db.transaction(async (tx) => {
    const request = await lockNewRequest(tx, data.requestId);
    const columns = await quoteColumns(tx, ctx, data, at, null);
    const lines = await quoteLines(tx, request.id, id, data);
    await insertQuote(
      tx,
      {
        id,
        requestId: request.id,
        ...columns,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      },
      lines,
    );
    await recordAudit(tx, ctx, {
      action: "procurement.quote.create",
      entityType: "purchase_quote",
      entityId: id,
      before: null,
      after: auditOf(request.id, columns, lines),
    });
  });
  return { id };
}

/** Changes a quote. The chosen one is released first, so nobody orders on other figures than they chose. */
export async function updateQuote(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateQuoteSchema>,
  deps: Deps = {},
): Promise<void> {
  const by = authorizeEdit(ctx);
  const data = updateQuoteSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { quote } = await lockQuote(tx, data);
    if (quote.chosenAt) throw new Conflict("quote_is_chosen");
    const columns = await quoteColumns(tx, ctx, data, at, quote.supplierId);
    const before = await selectQuoteLines(tx, [quote.id]);
    const lines = await quoteLines(tx, quote.requestId, quote.id, data);
    await updateQuoteRow(tx, quote.id, columns, by, at);
    for (const l of lines) await updateQuoteLineRow(tx, l);
    await recordAudit(tx, ctx, {
      action: "procurement.quote.update",
      entityType: "purchase_quote",
      entityId: quote.id,
      before: auditOf(quote.requestId, quote, before),
      after: auditOf(quote.requestId, columns, lines),
    });
  });
}

export async function withdrawQuote(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof quoteVersionSchema>,
  deps: Deps = {},
): Promise<void> {
  const by = authorizeEdit(ctx);
  const data = quoteVersionSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { quote } = await lockQuote(tx, data);
    if (quote.chosenAt) throw new Conflict("quote_is_chosen");
    await updateQuoteRow(tx, quote.id, { withdrawnAt: at }, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.quote.withdraw",
      entityType: "purchase_quote",
      entityId: quote.id,
      before: { requestId: quote.requestId, withdrawn: false },
      after: { requestId: quote.requestId, withdrawn: true },
    });
  });
}

/** Chooses one quote for the request (in place of another), or releases it. */
export async function chooseQuote(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof chooseQuoteSchema>,
  deps: Deps = {},
): Promise<void> {
  const by = authorizeEdit(ctx);
  const data = chooseQuoteSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { quote } = await lockQuote(tx, data);
    if ((quote.chosenAt !== null) === data.chosen) return;
    const previous = await selectChosenQuote(tx, quote.requestId);
    if (data.chosen) {
      const lines = await selectQuoteLines(tx, [quote.id]);
      if (lines.some((l) => l.unitPriceMinor === null)) throw new Conflict("quote_incomplete");
    }
    if (previous) await updateQuoteRow(tx, previous.id, { chosenAt: null, chosenBy: null }, by, at);
    if (data.chosen) await updateQuoteRow(tx, quote.id, { chosenAt: at, chosenBy: by }, by, at);
    // A new version of the request: an order form opened before this choice is then stale.
    await updateRequestRow(tx, quote.requestId, {}, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.quote.choose",
      entityType: "purchase_request",
      entityId: quote.requestId,
      before: { quoteId: previous?.id ?? null },
      after: { quoteId: data.chosen ? quote.id : null },
    });
  });
}

/**
 * Part of ordering (`markOrdered`, same transaction, the request locked and
 * still new): settles the supplier with the chosen quote, sets how much of
 * each item is ordered, and freezes every quote with the rates that applied.
 */
export async function settleQuotes(
  tx: Tx,
  ctx: ActorContext,
  requestId: string,
  supplierId: string | null,
  by: string,
  at: Date,
): Promise<{ quoteId: string | null; supplierId: string | null }> {
  const rows = await selectQuotes(tx, requestId);
  if (rows.length === 0) return { quoteId: null, supplierId };
  const lines = await selectQuoteLines(
    tx,
    rows.map((r) => r.quote.id),
  );
  const rates = await selectImportRates(tx);
  const chosen = rows.find((r) => r.quote.chosenAt !== null)?.quote;
  // Nobody orders on a quote they may not see.
  if (chosen) authorize(ctx, QUOTE_READ);
  if (chosen?.supplierId && supplierId && chosen.supplierId !== supplierId) {
    throw new Conflict("quote_supplier_mismatch", [
      { path: "supplierId", code: "quote_supplier_mismatch" },
    ]);
  }
  const applied = ratesOn(rates, todayInChisinau(at));
  for (const { quote } of rows) {
    await updateQuoteRow(
      tx,
      quote.id,
      { vatBp: applied.vatBp, procedureFeeBp: applied.procedureFeeBp, frozenAt: at },
      by,
      at,
    );
    for (const l of lines.filter((x) => x.quoteId === quote.id && x.dutyBp === null)) {
      const dutyBp = applied.dutyBp(l);
      if (dutyBp !== null) {
        await updateQuoteLineRow(tx, {
          quoteId: quote.id,
          requestLineId: l.requestLineId,
          dutyBp,
        });
      }
    }
    if (quote.id === chosen?.id) {
      for (const l of lines.filter((x) => x.quoteId === quote.id)) {
        await setLineOrdered(tx, l.requestLineId, l.quantity);
      }
    }
  }
  return { quoteId: chosen?.id ?? null, supplierId: supplierId ?? chosen?.supplierId ?? null };
}

export async function listImportRates(db: DbExecutor, ctx: ActorContext): Promise<ImportRate[]> {
  authorize(ctx, QUOTE_READ);
  const rows = await selectImportRates(db);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as RateKind,
    tariffCode: r.tariffCode,
    origin: r.origin as Origin | null,
    rateBp: r.rateBp,
    effectiveFrom: r.effectiveFrom,
    updatedAt: r.updatedAt,
  }));
}

/** Adds a dated rate, or corrects the one of the same kind, code, origin and day. */
export async function setImportRate(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setImportRateSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SETTINGS);
  authorize(ctx, QUOTE_READ);
  const { rate, ...key } = setImportRateSchema.parse(input);
  const by = actingUser(ctx, SETTINGS);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const before = (await selectImportRates(tx)).find(
      (r) =>
        r.kind === key.kind &&
        r.tariffCode === key.tariffCode &&
        r.origin === key.origin &&
        r.effectiveFrom === key.effectiveFrom,
    );
    const { id } = await upsertImportRate(tx, {
      id: newId(),
      ...key,
      rateBp: rate,
      updatedBy: by,
      updatedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "procurement.import_rate.set",
      entityType: "import_rate",
      entityId: id,
      before: before ? { rateBp: before.rateBp } : null,
      after: { ...key, rateBp: rate },
    });
  });
}

/** What was really paid in all for an ordered request; typing it again corrects it. */
export async function setPaidAmount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setPaidAmountSchema>,
  deps: Deps = {},
): Promise<void> {
  const by = authorizeEdit(ctx);
  const data = setPaidAmountSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const request = await selectRequest(tx, data.requestId, { lock: true });
    if (!request) throw new NotFound();
    if (request.status === "new" || request.status === "cancelled") {
      throw new Conflict("request_not_ordered");
    }
    const before = await selectPurchaseCost(tx, request.id);
    await upsertPurchaseCost(tx, {
      requestId: request.id,
      paidBani: data.paidBani,
      updatedBy: by,
      updatedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "procurement.request.paid",
      // Its own type: amounts are shown only with procurement.quote.read (audit.history).
      entityType: "purchase_cost",
      entityId: request.id,
      before: before ? { paidBani: String(before.paidBani) } : null,
      after: { paidBani: String(data.paidBani) },
    });
  });
}
