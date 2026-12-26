import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { syncCatalog } from "../../src/modules/identity";
import {
  chooseQuote,
  createQuote,
  createRequest,
  createSupplier,
  getQuotes,
  getRequest,
  getSavings,
  markOrdered,
  setPaidAmount,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* What choosing a quote saved (ADR-109): against the last order of the number, else a local quote. */
describeWithDb("procurement savings", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let supplierId: string;

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "procurement",
    permissions: new Set(perms),
    requestId: newId(),
  });

  /** Orders one item on the given day; `prices` are Moldovan quotes in lei with VAT, the first is chosen. */
  const order = async (
    day: string,
    options: { code?: string; quantity?: string; prices: string[]; buy?: string; paid?: bigint },
  ) => {
    const { code = null, quantity = "1", prices, buy = quantity, paid } = options;
    const deps = { now: () => new Date(`${day}T09:00:00Z`) };
    const { id } = await createRequest(
      db,
      buyer,
      { origin: "manual", lines: [{ name: "Board", code, quantity, unit: "buc" }] },
      deps,
    );
    const [line] = (await getRequest(db, buyer, { id })).lines;
    for (const [i, unitPrice] of prices.entries()) {
      await createQuote(
        db,
        buyer,
        {
          requestId: id,
          ...(i === 0 ? { supplierId } : { sellerName: `Shop ${i}` }),
          supply: "domestic",
          vatMode: "included",
          currency: "MDL",
          fxDate: day,
          inlandBani: 0n,
          lines: [{ requestLineId: line!.id, unitPrice, quantity: i === 0 ? buy : quantity }],
        },
        deps,
      );
    }
    const chosen = (await getQuotes(db, buyer, { id }, deps)).quotes.find(
      (q) => q.supplierId === supplierId,
    );
    if (chosen) {
      await chooseQuote(db, buyer, { id: chosen.id, version: chosen.version, chosen: true }, deps);
    }
    const { version } = (await getRequest(db, buyer, { id })).request;
    await markOrdered(db, buyer, { id, version, supplierId }, deps);
    if (paid !== undefined) {
      await setPaidAmount(db, buyer, { requestId: id, paidBani: paid }, deps);
    }
    return id;
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = actor(await createUser(db, { role: "procurement" }), PERMISSION_CODES);
    supplierId = (await createSupplier(db, buyer, { name: "Usual SRL" })).id;
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("holds each order against the last one of its number, else the cheapest local quote", async () => {
    // The last order of 2025 is a reference for 2026, but not in its sum.
    await order("2026-12-31", { code: "AB-100", prices: ["1000"] });
    // Needs 2, buys 3 for 700 each and pays 2100: 2 × 1000 − 2100.
    const again = await order("2027-02-01", {
      code: "ab 100",
      quantity: "2",
      buy: "3",
      prices: ["700"],
      paid: 210_000n,
    });
    const local = await order("2027-03-01", { prices: ["500", "800", "650"] });
    const alone = await order("2027-04-01", { code: "ZZ-9", prices: ["300"] });
    await order("2027-05-01", { prices: [] });

    const report = await getSavings(
      db,
      buyer,
      { year: 2027 },
      { now: () => new Date("2027-06-01T09:00:00Z") },
    );
    expect(report).toMatchObject({
      savedBani: -10_000n + 15_000n,
      costBani: 210_000n + 50_000n,
      counted: 2,
      notCounted: 1,
      withoutQuote: 1,
      truncated: false,
    });
    expect(report.lines.map((l) => l.requestId)).toEqual([alone, local, again]);
    expect(report.lines).toMatchObject([
      { notCounted: "no_reference", savedBani: null },
      { reference: { kind: "local", seller: "Shop 2" }, referenceBani: 65_000n },
      { reference: { kind: "previous", seller: "Usual SRL", day: "2026-12-31" } },
    ]);
  });

  it("needs the right to see prices", async () => {
    for (const missing of ["procurement.read", "procurement.quote.read"] as const) {
      const who = actor(
        buyer.userId,
        PERMISSION_CODES.filter((p) => p !== missing),
      );
      await expect(getSavings(db, who, { year: 2026 })).rejects.toThrow(Forbidden);
    }
  });
});
