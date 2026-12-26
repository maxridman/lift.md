import { describe, expect, it, vi } from "vitest";

import { BnmError, createBnmRates } from "./bnm-rates";

const valute = (code: string, nominal: string, value: string) =>
  `<Valute ID="1"><NumCode>1</NumCode><CharCode>${code}</CharCode><Nominal>${nominal}</Nominal><Name>x</Name><Value>${value}</Value></Valute>`;
const xml = (date: string, ...rows: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<ValCurs Date="${date}" name="Official exchange rate">${rows.join("")}</ValCurs>`;
const answering = (body: string, status = 200) =>
  vi.fn<typeof globalThis.fetch>(async () => new Response(body, { status }));

describe("National Bank rates", () => {
  it("reads the day's rates as lei for one unit", async () => {
    const fetch = answering(
      xml("24.12.2026", valute("USD", "1", "18.8010"), valute("JPY", "100", "12.0345")),
    );
    const rates = await createBnmRates({ fetch }).ratesOf("2026-12-24");
    expect(rates).toEqual([
      { currency: "USD", rate: "18.801000" },
      { currency: "JPY", rate: "0.120345" },
    ]);
    expect(String(fetch.mock.calls[0]![0])).toBe(
      "https://www.bnm.md/en/official_exchange_rates?get_xml=1&date=24.12.2026",
    );
  });

  it("refuses rates of another day", async () => {
    const feed = createBnmRates({ fetch: answering(xml("23.12.2026", valute("USD", "1", "18"))) });
    await expect(feed.ratesOf("2026-12-24")).rejects.toThrow(BnmError);
  });

  it.each([
    ["a page instead of the list", "<html><body>Maintenance</body></html>", 200],
    ["an empty list", xml("24.12.2026"), 200],
    ["a rate that isn't a number", xml("24.12.2026", valute("USD", "1", "n/a")), 200],
    ["a zero rate", xml("24.12.2026", valute("USD", "1", "0.0000")), 200],
    ["a server error", "down", 503],
    ["an answer that is too large", "x".repeat(600_000), 200],
  ])("refuses %s", async (_name, body, status) => {
    const feed = createBnmRates({ fetch: answering(body, status) });
    await expect(feed.ratesOf("2026-12-24")).rejects.toThrow(BnmError);
  });
});
