import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import {
  currentRates,
  rateHistory,
  setBankRates,
  syncBankRates,
  syncOfficialRates,
} from "../../src/modules/currency";
import { syncCatalog } from "../../src/modules/identity";
import {
  createQuote,
  createRequest,
  getQuotes,
  getRequest,
  updateQuote,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/* Exchange rates (ADR-107): the National Bank's, our bank's, and their use in quotes (ADR-106). */
describeWithDb("exchange rates", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  const deps = { now: () => new Date("2026-12-26T09:00:00Z") };
  const worker = systemActor("worker:rates", ["currency.manage"], {
    requestId: newId(),
  });
  /** 18.24 on the 24th, 18.25 on the 25th and so on; the asked days are kept. */
  const bank = (missing: readonly string[] = []) => {
    const asked: string[] = [];
    return {
      asked,
      ratesOf: async (day: string) => {
        asked.push(day);
        if (missing.includes(day)) throw new Error("no rates");
        return [
          { currency: "USD", rate: `18.${day.slice(8)}0000` },
          { currency: "JPY", rate: "0.120000" },
        ];
      },
    };
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    buyer = {
      kind: "user",
      userId: await createUser(db, { role: "procurement" }),
      role: "procurement",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
  });
  beforeEach(async () => {
    await db.execute(
      sql`TRUNCATE currency.official_rate, currency.bank_rate, currency.bank_day_read`,
    );
  });
  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  const quoteWith = async (over: Partial<Parameters<typeof createQuote>[2]>) => {
    const { id } = await createRequest(
      db,
      buyer,
      { origin: "manual", lines: [{ name: "Board", quantity: "1", unit: "buc" }] },
      deps,
    );
    const [line] = (await getRequest(db, buyer, { id })).lines;
    const input = {
      sellerName: "Shop",
      supply: "import" as const,
      currency: "USD" as const,
      fxRate: "",
      fxDate: "2026-12-26",
      lines: [{ requestLineId: line!.id, unitPrice: "100", quantity: "1" }],
      ...over,
    };
    await createQuote(db, buyer, { requestId: id, ...input }, deps);
    return { id, input, quote: (await getQuotes(db, buyer, { id }, deps)).quotes[0]! };
  };

  it("keeps a year of rates and asks only for the days it lacks", async () => {
    const first = bank();
    expect(await syncOfficialRates(db, worker, { feed: first, ...deps })).toEqual({
      added: 365,
      todayMissing: false,
      failed: [],
    });
    expect(first.asked[0]).toBe("2026-12-26");
    expect(first.asked).toHaveLength(365);
    const again = bank();
    await syncOfficialRates(db, worker, { feed: again, ...deps });
    expect(again.asked).toEqual([]);
    // Only the currencies a quote can have are kept.
    const kept = await db.execute(sql`SELECT DISTINCT currency FROM currency.official_rate`);
    expect(kept.rows).toEqual([{ currency: "USD" }]);
    await expect(
      syncOfficialRates(db, { ...buyer, permissions: new Set() }, { feed: bank(), ...deps }),
    ).rejects.toThrow(Forbidden);
  });

  it("keeps the days it could read when one fails", async () => {
    const result = await syncOfficialRates(db, worker, { feed: bank(["2026-12-26"]), ...deps });
    expect(result).toEqual({
      added: 364,
      todayMissing: true,
      failed: [{ day: "2026-12-26", reason: "no rates" }],
    });
  });

  it("stops asking when the site is down", async () => {
    const days = ["2026-12-26", "2026-12-25", "2026-12-24"];
    const down = bank(days);
    expect(await syncOfficialRates(db, worker, { feed: down, ...deps })).toMatchObject({
      added: 0,
    });
    expect(down.asked).toEqual(days);
  });

  it("days that can't be read here and there don't stop the older ones", async () => {
    const down = ["2026-12-26", "2026-12-20", "2026-11-10", "2026-10-01"];
    const result = await syncOfficialRates(db, worker, { feed: bank(down), ...deps });
    expect(result.added).toBe(365 - down.length);
    expect(result.failed.map((f) => f.day)).toEqual(down);
  });

  it("an empty rate takes the bank's, of exactly the chosen day", async () => {
    await syncOfficialRates(db, worker, { feed: bank(["2026-12-26"]), ...deps });
    // Today's isn't known: yesterday's must not stand in for it.
    await expect(quoteWith({})).rejects.toMatchObject({ code: "rate_unknown" });
    const { id, input, quote } = await quoteWith({ fxDate: "2026-12-25" });
    expect(quote).toMatchObject({ fxRate: "18.250000", fxDate: "2026-12-25", fxTyped: false });

    // Another day, still empty: that day's rate. Typed: as typed.
    const change = async (over: object, version: number) => {
      await updateQuote(db, buyer, { ...input, id: quote.id, version, ...over }, deps);
      return (await getQuotes(db, buyer, { id }, deps)).quotes[0]!;
    };
    expect(await change({ fxDate: "2026-12-22" }, 1)).toMatchObject({ fxRate: "18.220000" });
    expect(await change({ fxRate: "17,5" }, 2)).toMatchObject({
      fxRate: "17.500000",
      fxDate: "2026-12-25",
      fxTyped: true,
    });
    expect((await currentRates(db, buyer, deps)).official).toEqual([
      { currency: "USD", rate: "18.250000", day: "2026-12-25" },
    ]);
  });

  it("keeps our bank's rates by day, with who typed them, and lets a day be corrected", async () => {
    const rates = (buy: string, sell: string) => [
      { currency: "EUR" as const, buy, sell },
      { currency: "USD" as const, buy: "", sell: "" },
    ];
    await setBankRates(db, buyer, { day: "2026-12-24", rates: rates("19,90", "20,15") }, deps);
    await setBankRates(db, buyer, { day: "2026-12-24", rates: rates("19,95", "20,20") }, deps);
    expect((await currentRates(db, buyer, deps)).bank).toEqual([
      {
        currency: "EUR",
        buy: "19.950000",
        sell: "20.200000",
        day: "2026-12-24",
        source: "typed",
      },
    ]);
    await syncOfficialRates(db, worker, { feed: bank(), ...deps });
    const history = await rateHistory(db, buyer, deps);
    expect(history[0]).toMatchObject({ day: "2026-12-26", currency: "USD", buy: null });
    expect(history).toContainEqual({
      day: "2026-12-24",
      currency: "EUR",
      official: null,
      buy: "19.950000",
      sell: "20.200000",
    });
    const audit = await db.execute<{ after: unknown }>(
      sql`SELECT after FROM audit.audit_log WHERE action = 'currency.bank_rate.set' ORDER BY occurred_at, id`,
    );
    expect(audit.rows).toHaveLength(2);
    expect(audit.rows[0]!.after).toEqual({ EUR: { buy: "19.90", sell: "20.15" } });
  });

  it("refuses swapped, half-typed and future bank rates, and people without the right", async () => {
    const set = (day: string, buy: string, sell: string, ctx = buyer) =>
      setBankRates(db, ctx, { day, rates: [{ currency: "EUR", buy, sell }] }, deps).then(
        () => "ok",
        (e: { code?: string; issues?: { message: string }[] }) => e.issues?.[0]?.message ?? e.code,
      );
    expect(await set("2026-12-26", "20,2", "19,9")).toBe("errors.sellBelowBuy");
    expect(await set("2026-12-26", "20,2", "")).toBe("errors.required");
    expect(await set("2026-12-26", "", "")).toBe("errors.required");
    expect(await set("2026-12-27", "19,9", "20,2")).toBe("rate_day");
    const reader = { ...buyer, permissions: new Set(["currency.read"] as const) };
    expect(await set("2026-12-26", "19,9", "20,2", reader)).toBe("forbidden");
    await expect(currentRates(db, { ...buyer, permissions: new Set() }, deps)).rejects.toThrow(
      Forbidden,
    );
  });

  describe("our bank's rates read by the worker (ADR-110)", () => {
    const usd = (buy: string, sell: string) => [{ currency: "USD", buy, sell }];
    /** Boards by day; `closed` days answer with the day before, `down` ones fail. */
    const service = (
      now: { day: string; rates: ReturnType<typeof usd> } | Error,
      over: { closed?: string[]; down?: string[] } = {},
    ) => {
      const asked: string[] = [];
      return {
        asked,
        latest: async () => {
          if (now instanceof Error) throw now;
          return now;
        },
        on: async (day: string) => {
          asked.push(day);
          if (over.down?.includes(day)) throw new Error("HTTP 503");
          if (day < "2026-12-20") return null;
          return { day: over.closed?.includes(day) ? "2026-12-24" : day, rates: usd("18", "18.5") };
        },
      };
    };
    const monday = { now: () => new Date("2026-12-28T09:00:00Z") };
    const today = (buy = "18.62", sell = "18.86") => ({ day: "2026-12-26", rates: usd(buy, sell) });
    const kept = async () =>
      (
        await db.execute<{ day: string; sell: string; typed: boolean }>(
          sql`SELECT day::text, sell, updated_by IS NOT NULL AS typed FROM currency.bank_rate WHERE currency = 'USD' ORDER BY day`,
        )
      ).rows;
    const reads = async () =>
      Number(
        (
          await db.execute<{ n: string }>(
            sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'currency.bank_rate.read'`,
          )
        ).rows[0]!.n,
      );

    beforeEach(async () => {
      await syncOfficialRates(db, worker, { feed: bank(), ...deps });
    });

    it("fills the month once, then only the days since the last run", async () => {
      const first = service(today(), { closed: ["2026-12-25"] });
      const result = await syncBankRates(db, worker, { feed: first, ...deps });
      expect(first.asked).toHaveLength(29);
      expect(result).toMatchObject({ doubtful: [], failed: [], todayFailed: null });
      expect((await kept()).map((r) => r.day)).toEqual([
        "2026-12-20",
        "2026-12-21",
        "2026-12-22",
        "2026-12-23",
        "2026-12-24",
        "2026-12-26",
      ]);
      // Each day is asked once more after it ended: its last board is the day's rate.
      const later = service({ day: "2026-12-28", rates: usd("18.7", "18.9") });
      await syncOfficialRates(db, worker, { feed: bank(), ...monday });
      await syncBankRates(db, worker, { feed: later, ...monday });
      expect(later.asked).toEqual(["2026-12-27", "2026-12-26"]);
      expect((await kept()).find((r) => r.day === "2026-12-26")?.sell).toBe("18.500000");
    });

    it("asks again for a past day that failed, although later days were read", async () => {
      const failing = service(today(), { down: ["2026-12-23"] });
      const result = await syncBankRates(db, worker, { feed: failing, ...deps });
      expect(result.failed).toEqual([{ day: "2026-12-23", reason: "HTTP 503" }]);
      const again = service(today());
      await syncBankRates(db, worker, { feed: again, ...deps });
      expect(again.asked).toEqual(["2026-12-23"]);
    });

    it("keeps nothing, and asks again, while there is no official rate to compare with", async () => {
      await db.execute(sql`TRUNCATE currency.official_rate`);
      const result = await syncBankRates(db, worker, { feed: service(today()), ...deps });
      expect(result.todayFailed).toMatch(/no official rate of USD/);
      expect(result.failed).toHaveLength(3);
      expect(await kept()).toEqual([]);
    });

    it("reports a service that has stopped reading the bank", async () => {
      const feed = service({ day: "2026-12-21", rates: usd("18.1", "18.3") });
      const result = await syncBankRates(db, worker, { feed, ...deps });
      expect(result.todayFailed).toBe("the newest board is of 2026-12-21");
    });

    it("follows today's board through the day, with an audit row only for a change", async () => {
      const run = (buy?: string, sell?: string) =>
        syncBankRates(db, worker, { feed: service(today(buy, sell)), ...deps });
      await run();
      const before = await reads();
      expect((await run()).saved).toEqual([]);
      expect(await reads()).toBe(before);
      expect((await run("18.7", "18.95")).saved).toEqual(["2026-12-26"]);
      expect(await reads()).toBe(before + 1);
      expect((await currentRates(db, buyer, deps)).bank).toEqual([
        {
          currency: "USD",
          buy: "18.700000",
          sell: "18.950000",
          day: "2026-12-26",
          source: "feed",
        },
      ]);
    });

    it("never replaces what a person typed, while a person replaces what was read", async () => {
      await syncBankRates(db, worker, { feed: service(today()), ...deps });
      const typed = {
        day: "2026-12-26",
        rates: [{ currency: "USD" as const, buy: "18,5", sell: "19" }],
      };
      await setBankRates(db, buyer, typed, deps);
      await syncBankRates(db, worker, { feed: service(today("18.7", "18.9")), ...deps });
      expect((await kept()).at(-1)).toEqual({
        day: "2026-12-26",
        sell: "19.000000",
        typed: true,
      });
    });

    it("leaves out a rate far from the National Bank's and says so", async () => {
      const feed = service(today("1.862", "1.886"));
      const result = await syncBankRates(db, worker, { feed, ...deps });
      expect(result.todayFailed).toMatch(/USD/);
      expect((await kept()).at(-1)?.day).toBe("2026-12-25");
    });

    it("doesn't take yesterday's board for today's", async () => {
      const feed = service({ day: "2026-12-25", rates: usd("18.6", "18.8") });
      expect((await syncBankRates(db, worker, { feed, ...deps })).todayFailed).toBeNull();
      expect((await kept()).at(-1)?.day).toBe("2026-12-25");
    });

    it("reports a service that is down and stops asking after three days", async () => {
      const down = ["2026-12-25", "2026-12-24", "2026-12-23"];
      const feed = service(new Error("HTTP 401"), { down });
      const result = await syncBankRates(db, worker, { feed, ...deps });
      expect(result).toMatchObject({ saved: [], todayFailed: "HTTP 401" });
      expect(feed.asked).toEqual(down);
      await expect(
        syncBankRates(db, { ...buyer, permissions: new Set() }, { feed, ...deps }),
      ).rejects.toThrow(Forbidden);
    });
  });

  it("asks for the rate when the bank's isn't known", async () => {
    await expect(quoteWith({})).rejects.toMatchObject({
      code: "rate_unknown",
      errors: [{ path: "fxRate", code: "rate_unknown" }],
    });
  });

  it("refuses an amount that is too large at the bank's rate", async () => {
    await syncOfficialRates(db, worker, { feed: bank(), ...deps });
    await expect(
      quoteWith({}).then(({ id, input, quote }) =>
        updateQuote(
          db,
          buyer,
          {
            ...input,
            id: quote.id,
            version: 1,
            lines: [{ ...input.lines[0]!, unitPrice: "9000000" }],
          },
          deps,
        ).then(() => id),
      ),
    ).rejects.toMatchObject({ code: "quote_too_large" });
  });
});
