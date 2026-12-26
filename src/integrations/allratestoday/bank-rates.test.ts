import { describe, expect, it, vi } from "vitest";

import { BankRatesError, createBankRates } from "./bank-rates";

const KEY = "art_live_not-a-real-key";
const board = (over: object = {}) => ({
  bank: "fincombank",
  country: "md",
  quote_ccy: "MDL",
  basis: "Branch cash (branch no. 3, Chișinău) buy / sell",
  captured_at: "2026-12-26T09:30:00.000Z",
  rates: [
    { ccy: "USD", buy: 18.62, sell: 18.86, mid: 18.74, official: 18.801 },
    { ccy: "RON", buy: 3.67, sell: 3.81, mid: 3.74, official: null },
  ],
  ...over,
});
const answering = (body: unknown, status = 200) =>
  vi.fn<typeof globalThis.fetch>(
    async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );
const rates = (fetch: typeof globalThis.fetch) => createBankRates({ apiKey: KEY, fetch });

describe("FinComBank's rates through AllRatesToday", () => {
  it("reads the latest board with its day in Chisinau", async () => {
    const fetch = answering(board({ captured_at: "2026-12-26T22:30:00Z" }));
    expect(await rates(fetch).latest()).toEqual({
      day: "2026-12-27",
      rates: [
        { currency: "USD", buy: "18.62", sell: "18.86" },
        { currency: "RON", buy: "3.67", sell: "3.81" },
      ],
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("https://allratestoday.com/api/v1/bank-rates/md/fincombank");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(init?.redirect).toBe("error");
  });

  it("reads a past day by the day of the board that came back", async () => {
    const fetch = answering(board({ date_requested: "2026-12-20", snapshot_date: "2026-12-18" }));
    expect((await rates(fetch).on("2026-12-20"))?.day).toBe("2026-12-18");
    expect(String(fetch.mock.calls[0]![0])).toMatch(/fincombank\?date=2026-12-20$/);
  });

  it("knows no board for a day the service doesn't keep", async () => {
    expect(await rates(answering({ error: "no board" }, 404)).on("2026-01-01")).toBeNull();
    await expect(rates(answering({ error: "no board" }, 404)).latest()).rejects.toThrow("HTTP 404");
  });

  it.each([
    ["another branch", board({ basis: "Branch cash (branch no. 30, Bălți) buy / sell" }), 200],
    ["no word on which rate it is", board({ basis: null }), 200],
    ["another bank", board({ bank: "maib" }), 200],
    ["another home currency", board({ quote_ccy: "EUR" }), 200],
    ["no rates", board({ rates: [] }), 200],
    ["a rate that isn't a number", board({ rates: [{ ccy: "USD", buy: "x", sell: 18 }] }), 200],
    ["one currency twice", board({ rates: [board().rates[0], board().rates[0]] }), 200],
    ["a page", "<html></html>", 200],
    ["a wrong key", { error: "Authentication required" }, 401],
    ["a used-up plan", { error: "Request limit exceeded" }, 429],
    ["an answer that is too large", "x".repeat(600_000), 200],
  ])("refuses %s", async (_name, body, status) => {
    await expect(rates(answering(body, status)).latest()).rejects.toThrow(BankRatesError);
  });

  it("never puts the key in an error", async () => {
    const failing = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError(`bad header Bearer ${KEY}`);
    });
    const error = await rates(failing)
      .latest()
      .catch((e: Error) => e);
    expect(String(error)).not.toContain(KEY);
  });
});
