import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { history } from "../../src/modules/audit";
import { syncCatalog } from "../../src/modules/identity";
import {
  archiveSupplier,
  cancelRequest,
  chooseQuote,
  createQuote,
  createRequest,
  createSupplier,
  getQuotes,
  getRequest,
  listImportRates,
  markOrdered,
  receiveLines,
  setImportRate,
  setPaidAmount,
  updateQuote,
  withdrawQuote,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Quotes on a purchase request (ADR-106 step 1a): delivered cost in lei,
 * prices behind their own right, frozen with their rates once ordered.
 */
describeWithDb("procurement quotes", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let noPrices: UserActor;
  const t0 = new Date("2026-12-26T09:00:00Z");
  const deps = { now: () => t0 };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const audit = async (id: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY occurred_at, id`,
      )
    ).rows.map((r) => r.action);

  const newRequest = async (names = ["Door board"]) => {
    const { id } = await createRequest(
      db,
      buyer,
      {
        origin: "manual",
        lines: names.map((name) => ({ name, code: null, quantity: "1", unit: "buc" })),
      },
      deps,
    );
    return { id, lines: (await getRequest(db, buyer, { id })).lines };
  };
  type Input = Parameters<typeof createQuote>[2];
  const importQuote = (
    request: Awaited<ReturnType<typeof newRequest>>,
    over: Partial<Input> = {},
  ): Input => ({
    requestId: request.id,
    sellerName: "Ningbo Lift Parts",
    supply: "import",
    currency: "USD",
    fxRate: "17",
    fxDate: "2026-12-26",
    toBorder: "60",
    insurance: "0",
    inlandBani: 0n,
    brokerBani: 0n,
    bankBani: 0n,
    lines: request.lines.map((l) => ({
      requestLineId: l.id,
      unitPrice: "100,00",
      quantity: "1",
      tariffCode: "8431 31 00",
      origin: "china",
    })),
    ...over,
  });
  const localQuote = (
    request: Awaited<ReturnType<typeof newRequest>>,
    price: string,
    over: Partial<Input> = {},
  ): Input =>
    importQuote(request, {
      sellerName: "Magazin Local SRL",
      supply: "domestic",
      vatMode: "included",
      currency: "MDL",
      fxRate: null,
      lines: request.lines.map((l) => ({ requestLineId: l.id, unitPrice: price, quantity: "1" })),
      ...over,
    });
  const quotesOf = async (id: string) => (await getQuotes(db, buyer, { id }, deps)).quotes;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = actor(await createUser(db, { role: "procurement" }), "procurement", PERMISSION_CODES);
    noPrices = actor(
      await createUser(db, { role: "procurement" }),
      "procurement",
      PERMISSION_CODES.filter((p) => !["procurement.quote.read"].includes(p)),
    );
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("starts with import VAT only, and says what isn't known", async () => {
    expect(await listImportRates(db, buyer)).toMatchObject([{ kind: "vat", rateBp: 2000 }]);
    const request = await newRequest();
    await createQuote(db, buyer, importQuote(request, { brokerBani: null }), deps);
    const [quote] = await quotesOf(request.id);
    expect(quote!.cost.missing).toEqual(["duty", "procedureFee", "broker"]);
    expect(quote!.cheapest).toBe(false);
  });

  it("gives prices only to who may see them", async () => {
    const request = await newRequest();
    const { id } = await createQuote(db, buyer, importQuote(request), deps);
    const refused = [
      getQuotes(db, noPrices, { id: request.id }),
      createQuote(db, noPrices, importQuote(request), deps),
      updateQuote(db, noPrices, { ...importQuote(request), id, version: 1 }, deps),
      withdrawQuote(db, noPrices, { id, version: 1 }, deps),
      chooseQuote(db, noPrices, { id, version: 1, chosen: true }, deps),
      setPaidAmount(db, noPrices, { requestId: request.id, paidBani: 1n }, deps),
      listImportRates(db, noPrices),
    ];
    for (const r of await Promise.allSettled(refused)) {
      expect(r).toMatchObject({ status: "rejected", reason: expect.any(Forbidden) });
    }
    const seen = await getRequest(db, noPrices, { id: request.id });
    expect(Object.keys(seen).sort()).toEqual([
      "certificates",
      "files",
      "lines",
      "request",
      "supplierName",
    ]);
    expect(JSON.stringify(seen, (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toMatch(
      /ningbo|price|paid|quote/i,
    );
    const reader = actor(buyer.userId, "management", [
      "procurement.read",
      "procurement.quote.read",
    ]);
    expect((await getQuotes(db, reader, { id: request.id })).quotes).toHaveLength(1);
    await expect(createQuote(db, reader, importQuote(request))).rejects.toBeInstanceOf(Forbidden);
    await expect(
      setImportRate(db, reader, { kind: "vat", rate: "20", effectiveFrom: "2026-01-01" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(getQuotes(db, buyer, { id: newId() })).rejects.toBeInstanceOf(NotFound);
  });

  it("counts the delivered cost with the settings' rates and marks the cheapest", async () => {
    await setImportRate(
      db,
      buyer,
      { kind: "duty", tariffCode: "8431", rate: "5", effectiveFrom: "2026-01-01" },
      deps,
    );
    await setImportRate(
      db,
      buyer,
      // The code is dropped: only duty depends on the goods.
      { kind: "procedure_fee", tariffCode: "8431", rate: "0,4", effectiveFrom: "2026-01-01" },
      deps,
    );
    const request = await newRequest();
    const a = await createQuote(db, buyer, importQuote(request), deps);
    const b = await createQuote(db, buyer, localQuote(request, "3 300,00"), deps);
    // Cheaper on paper, but its delivery isn't known.
    await createQuote(db, buyer, localQuote(request, "10", { inlandBani: null }), deps);
    const quotes = await quotesOf(request.id);
    expect(quotes.map((q) => [q.cost.totalBani, q.cheapest])).toEqual([
      [344026n, false],
      [330000n, true],
      [1000n, false],
    ]);
    expect(quotes.map((q) => q.id).slice(0, 2)).toEqual([a.id, b.id]);
    expect(quotes[1]!.cost).toMatchObject({ vatBani: 55000n, netBani: 275000n });

    // The same key again corrects the rate; a typed duty wins over it.
    await setImportRate(
      db,
      buyer,
      { kind: "duty", tariffCode: "8431", rate: "0", effectiveFrom: "2026-01-01" },
      deps,
    );
    const rates = await listImportRates(db, buyer);
    expect(rates.map((r) => [r.kind, r.tariffCode, r.rateBp])).toEqual([
      ["duty", "8431", 0],
      ["procedure_fee", null, 40],
      ["vat", null, 2000],
    ]);
    expect(await audit(rates[0]!.id)).toEqual([
      "procurement.import_rate.set",
      "procurement.import_rate.set",
    ]);
    expect((await quotesOf(request.id))[0]!.cost.dutyBani).toBe(0n);
    const input = importQuote(request);
    await updateQuote(
      db,
      buyer,
      { ...input, id: a.id, version: 1, lines: input.lines.map((l) => ({ ...l, duty: "5" })) },
      deps,
    );
    const [typed] = await quotesOf(request.id);
    expect(typed).toMatchObject({ version: 2, cost: { totalBani: 344026n } });
    expect(typed!.lines[0]).toMatchObject({ dutyBp: 500, dutyTyped: true });
    expect(await audit(a.id)).toEqual(["procurement.quote.create", "procurement.quote.update"]);
  });

  it("refuses quotes that can't be right", async () => {
    const request = await newRequest(["Board", "Cable"]);
    const good = importQuote(request);
    const code = (over: Partial<Input>) =>
      createQuote(db, buyer, { ...good, ...over }, deps).then(
        () => "ok",
        (e: { code?: string; issues?: { message: string }[] }) => e.issues?.[0]?.message ?? e.code,
      );
    expect(await code({ sellerName: null })).toBe("errors.quoteSeller");
    expect(await code({ fxRate: null })).toBe("errors.required");
    expect(await code({ fxRate: "0" })).toBe("errors.fxRate");
    expect(await code({ fxDate: "2026-12-27" })).toBe("quote_date");
    expect(await code({ fxDate: "2025-01-01" })).toBe("quote_date");
    expect(await code({ link: "javascript:alert(1)" })).toBe("errors.url");
    expect(await code({ link: "www.alibaba.com/p/1" })).toBe("errors.url");
    expect(await code({ link: "https://user:pw@shop.example/p" })).toBe("errors.url");
    expect(await code({ toBorder: "-1" })).toBe("errors.money");
    expect(await code({ supplierId: newId(), sellerName: null })).toBe("unknown_supplier");
    expect(await code({ lines: good.lines.slice(0, 1) })).toBe("quote_items_changed");
    expect(await code({ lines: good.lines.map((l) => ({ ...l, quantity: "0.5" })) })).toBe(
      "quote_quantity",
    );
    expect(await code({ lines: good.lines.map((l) => ({ ...l, unitPrice: "" })) })).toBe(
      "errors.required",
    );
    expect(await code({ lines: good.lines.map((l) => ({ ...l, unitPrice: "9999999" })) })).toBe(
      "errors.lineTooLarge",
    );
    expect(await quotesOf(request.id)).toEqual([]);
  });

  it("chooses one quote that covers everything, and releases it before a change", async () => {
    const request = await newRequest(["Board", "Cable"]);
    const full = await createQuote(db, buyer, importQuote(request), deps);
    const other = await createQuote(db, buyer, localQuote(request, "900"), deps);
    const [first, second] = importQuote(request).lines;
    const partial = await createQuote(
      db,
      buyer,
      importQuote(request, { lines: [first!, { ...second!, unitPrice: null }] }),
      deps,
    );
    await expect(
      chooseQuote(db, buyer, { id: partial.id, version: 1, chosen: true }, deps),
    ).rejects.toMatchObject({ code: "quote_incomplete" });
    await chooseQuote(db, buyer, { id: full.id, version: 1, chosen: true }, deps);
    await chooseQuote(db, buyer, { id: other.id, version: 1, chosen: true }, deps);
    expect((await quotesOf(request.id)).filter((q) => q.chosen).map((q) => q.id)).toEqual([
      other.id,
    ]);
    await expect(
      withdrawQuote(db, buyer, { id: other.id, version: 2 }, deps),
    ).rejects.toMatchObject({ code: "quote_is_chosen" });
    await expect(
      updateQuote(db, buyer, { ...localQuote(request, "1"), id: other.id, version: 2 }, deps),
    ).rejects.toMatchObject({ code: "quote_is_chosen" });
    await expect(
      withdrawQuote(db, buyer, { id: other.id, version: 1 }, deps),
    ).rejects.toMatchObject({ code: "stale_quote" });
    await chooseQuote(db, buyer, { id: other.id, version: 2, chosen: false }, deps);
    await withdrawQuote(db, buyer, { id: other.id, version: 3 }, deps);
    expect((await quotesOf(request.id)).map((q) => q.id)).toEqual([full.id, partial.id]);
    expect(await audit(other.id)).toEqual([
      "procurement.quote.create",
      "procurement.quote.withdraw",
    ]);
    expect((await audit(request.id)).filter((a) => a.includes("choose"))).toHaveLength(3);
  });

  it("orders from the chosen quote, freezes the rates and receives what was ordered", async () => {
    const { id: supplierId } = await createSupplier(db, buyer, { name: "Shanghai Doors" }, deps);
    const { id: otherId } = await createSupplier(db, buyer, { name: "Another" }, deps);
    const request = await newRequest();
    const [line] = importQuote(request).lines;
    const { id } = await createQuote(
      db,
      buyer,
      importQuote(request, { supplierId, sellerName: null, lines: [{ ...line!, quantity: "10" }] }),
      deps,
    );
    await chooseQuote(db, buyer, { id, version: 1, chosen: true }, deps);
    await expect(
      setPaidAmount(db, buyer, { requestId: request.id, paidBani: 1n }, deps),
    ).rejects.toMatchObject({ code: "request_not_ordered" });
    await expect(
      markOrdered(db, buyer, { id: request.id, version: 2, supplierId: otherId }, deps),
    ).rejects.toMatchObject({ code: "quote_supplier_mismatch" });
    await expect(
      markOrdered(db, noPrices, { id: request.id, version: 2 }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    const [before] = await quotesOf(request.id);
    await markOrdered(db, buyer, { id: request.id, version: 2 }, deps);
    const ordered = await getRequest(db, buyer, { id: request.id });
    expect(ordered.request).toMatchObject({ status: "ordered", supplierId });
    expect(ordered.lines[0]).toMatchObject({ quantity: "1.000", quantityOrdered: "10.000" });

    // A later change of the settings no longer reaches it.
    await setImportRate(
      db,
      buyer,
      { kind: "duty", tariffCode: "8431", rate: "30", effectiveFrom: "2026-01-01" },
      deps,
    );
    const [after] = await quotesOf(request.id);
    expect(after!.cost).toEqual(before!.cost);
    await expect(createQuote(db, buyer, importQuote(request), deps)).rejects.toMatchObject({
      code: "quotes_closed",
    });
    for (const change of [
      sql`UPDATE procurement.quote SET fx_rate = 1 WHERE id = ${id}`,
      sql`UPDATE procurement.quote_line SET unit_price_minor = 1 WHERE quote_id = ${id}`,
      sql`UPDATE procurement.purchase_request_line SET quantity_ordered = 99 WHERE id = ${line!.requestLineId}`,
    ]) {
      await expect(db.execute(change)).rejects.toThrow();
    }

    const receive = (version: number, quantity: string) =>
      receiveLines(
        db,
        buyer,
        { id: request.id, version, lines: [{ lineId: line!.requestLineId, quantity }] },
        deps,
      );
    await expect(receive(3, "11")).rejects.toMatchObject({ code: "over_receipt" });
    expect(await receive(3, "4")).toEqual({ status: "partially_received" });
    expect(await receive(4, "6")).toEqual({ status: "received" });
    await setPaidAmount(db, buyer, { requestId: request.id, paidBani: 344000n }, deps);
    await setPaidAmount(db, buyer, { requestId: request.id, paidBani: 345000n }, deps);
    expect((await getQuotes(db, buyer, { id: request.id })).paidBani).toBe(345000n);
    expect((await audit(request.id)).filter((a) => a.endsWith("paid"))).toHaveLength(2);
    // The audit log keeps prices for whoever may see them, and only for them.
    const entries = (ctx: UserActor, entityType: string, entityId: string) =>
      history(ctx, { entityType, entityId }, db);
    expect((await entries(buyer, "purchase_cost", request.id)).items).toHaveLength(2);
    for (const [type, entity] of [
      ["purchase_cost", request.id],
      ["purchase_quote", id],
    ] as const) {
      await expect(entries(noPrices, type, entity)).rejects.toBeInstanceOf(Forbidden);
    }
  });

  it("doesn't order from a supplier archived since the quote", async () => {
    const { id: supplierId } = await createSupplier(db, buyer, { name: "Closed Co" }, deps);
    const request = await newRequest();
    const { id } = await createQuote(
      db,
      buyer,
      importQuote(request, { supplierId, sellerName: null }),
      deps,
    );
    await chooseQuote(db, buyer, { id, version: 1, chosen: true }, deps);
    await archiveSupplier(db, buyer, { id: supplierId }, deps);
    await expect(
      markOrdered(db, buyer, { id: request.id, version: 2 }, deps),
    ).rejects.toMatchObject({ code: "supplier_archived" });
    expect((await getRequest(db, buyer, { id: request.id })).lines[0]!.quantityOrdered).toBeNull();
    await cancelRequest(db, buyer, { id: request.id, version: 2, reason: "No longer needed" });
    await expect(
      chooseQuote(db, buyer, { id, version: 2, chosen: false }, deps),
    ).rejects.toMatchObject({ code: "quotes_closed" });
  });

  it("refuses an order opened before somebody chose another quote", async () => {
    const request = await newRequest();
    const a = await createQuote(db, buyer, importQuote(request), deps);
    const b = await createQuote(db, buyer, localQuote(request, "900"), deps);
    await chooseQuote(db, buyer, { id: a.id, version: 1, chosen: true }, deps);
    const seen = (await getRequest(db, buyer, { id: request.id })).request.version;
    await chooseQuote(db, buyer, { id: b.id, version: 1, chosen: true }, deps);
    await expect(
      markOrdered(db, buyer, { id: request.id, version: seen }, deps),
    ).rejects.toMatchObject({ code: "stale_request" });
  });

  it("clears what doesn't apply to a Moldovan quote, whatever was typed before", async () => {
    const request = await newRequest();
    const { id } = await createQuote(
      db,
      buyer,
      localQuote(request, "900", {
        fxRate: "abc",
        fxDate: null,
        toBorder: "abc",
        lines: [
          {
            requestLineId: request.lines[0]!.id,
            unitPrice: "900",
            quantity: "1",
            tariffCode: "84",
            origin: "china",
            duty: "x",
          },
        ],
      }),
      deps,
    );
    const [quote] = await quotesOf(request.id);
    expect(quote).toMatchObject({ id, toBorderMinor: null, fxDate: "2026-12-26" });
    expect(quote!.lines[0]).toMatchObject({ tariffCode: null, origin: null, dutyBp: null });
  });

  it("applies a rate entered after the quote, from its day", async () => {
    const request = await newRequest();
    const lines = importQuote(request).lines.map((l) => ({ ...l, tariffCode: "9032" }));
    await createQuote(db, buyer, importQuote(request, { lines }), deps);
    await setImportRate(
      db,
      buyer,
      { kind: "duty", tariffCode: "9032", rate: "10", effectiveFrom: "2026-12-28" },
      deps,
    );
    const on = async (day: string) =>
      (await getQuotes(db, buyer, { id: request.id }, { now: () => new Date(`${day}T09:00:00Z`) }))
        .quotes[0]!.cost;
    expect((await on("2026-12-27")).missing).toEqual(["duty"]);
    expect(await on("2026-12-28")).toMatchObject({ missing: [], dutyBani: 27200n });
  });

  it("keeps an item of another request out of a quote", async () => {
    const mine = await newRequest();
    const theirs = await newRequest();
    await expect(
      createQuote(db, buyer, importQuote(mine, { lines: importQuote(theirs).lines }), deps),
    ).rejects.toMatchObject({ code: "quote_items_changed" });
    const { id } = await createQuote(db, buyer, importQuote(mine), deps);
    await expect(
      db.execute(
        sql`INSERT INTO procurement.quote_line (quote_id, request_line_id, quantity) VALUES (${id}, ${theirs.lines[0]!.id}, 1)`,
      ),
    ).rejects.toThrow();
  });
});
