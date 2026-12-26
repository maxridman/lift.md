import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  allocate,
  cheapestQuotes,
  landedCost,
  type LandedInput,
  pickRate,
  rateOn,
} from "./landed-cost";
import { parseRateE6, toBani } from "@/platform/money";

const importQuote = (over: Partial<LandedInput> = {}): LandedInput => ({
  supply: "import",
  vatMode: "added",
  rateE6: 17_000_000n, // 1 USD = 17 lei
  vatBp: 2000,
  procedureFeeBp: 40,
  toBorderMinor: 6000n,
  insuranceMinor: 0n,
  inlandBani: 0n,
  brokerBani: 0n,
  bankBani: 0n,
  lines: [{ id: "a", boughtMilli: 1000n, unitPriceMinor: 10000n, dutyBp: 500 }],
  ...over,
});
const domestic = (over: Partial<LandedInput> = {}): LandedInput =>
  importQuote({
    supply: "domestic",
    vatMode: "included",
    rateE6: 1_000_000n,
    procedureFeeBp: null,
    toBorderMinor: null,
    insuranceMinor: null,
    brokerBani: null,
    bankBani: null,
    lines: [{ id: "a", boughtMilli: 1000n, unitPriceMinor: 240000n, dutyBp: null }],
    ...over,
  });

describe("landedCost, imports", () => {
  it("adds duty, the procedure fee and VAT on the customs value", () => {
    // $100 + $60 = $160 = 2 720,00 lei; duty 5 % = 136,00; fee 0,4 % = 10,88;
    // VAT 20 % of 2 866,88 = 573,38 (573,376).
    expect(landedCost(importQuote())).toEqual({
      goodsBani: 170000n,
      customsBani: 272000n,
      dutyBani: 13600n,
      feeBani: 1088n,
      vatBani: 57338n,
      netBani: 286688n,
      totalBani: 344026n,
      missing: [],
      lines: [{ id: "a", totalBani: 344026n, perUnitBani: 344026n }],
    });
  });

  it("counts every piece bought, not only the pieces needed", () => {
    const ten = landedCost(
      importQuote({
        lines: [{ id: "a", boughtMilli: 10_000n, unitPriceMinor: 10000n, dutyBp: 0 }],
      }),
    );
    expect(ten.goodsBani).toBe(1_700_000n);
    expect(ten.lines[0]!.perUnitBani).toBe((ten.totalBani + 5n) / 10n);
  });

  it("names what is unknown and never counts it as known", () => {
    const cost = landedCost(
      importQuote({
        toBorderMinor: null,
        brokerBani: null,
        procedureFeeBp: null,
        lines: [{ id: "a", boughtMilli: 1000n, unitPriceMinor: 10000n, dutyBp: null }],
      }),
    );
    expect(cost.missing).toEqual(["toBorder", "duty", "procedureFee", "broker"]);
    expect(cost.totalBani).toBe(204000n); // 1 700 + 20 % VAT: the least it can be
  });

  it("keeps broker, bank and inland delivery out of the VAT base", () => {
    const base = landedCost(importQuote());
    const more = landedCost(
      importQuote({ brokerBani: 50000n, bankBani: 2000n, inlandBani: 10000n }),
    );
    expect(more.vatBani).toBe(base.vatBani);
    expect(more.totalBani - base.totalBani).toBe(62000n);
  });

  it("uses each line's own duty", () => {
    const cost = landedCost(
      importQuote({
        toBorderMinor: 0n,
        procedureFeeBp: 0,
        lines: [
          { id: "a", boughtMilli: 1000n, unitPriceMinor: 10000n, dutyBp: 0 },
          { id: "b", boughtMilli: 1000n, unitPriceMinor: 10000n, dutyBp: 1000 },
        ],
      }),
    );
    expect(cost.dutyBani).toBe(17000n);
    expect(cost.lines[1]!.totalBani - cost.lines[0]!.totalBani).toBe(20400n); // duty and its VAT
  });
});

describe("landedCost, a Moldovan supplier", () => {
  it("takes VAT out of a price that includes it and has no customs step", () => {
    expect(landedCost(domestic())).toMatchObject({
      customsBani: 0n,
      dutyBani: 0n,
      feeBani: 0n,
      vatBani: 40000n,
      netBani: 200000n,
      totalBani: 240000n,
      missing: [],
    });
  });

  it("adds VAT to a price without it, and none for a seller who charges none", () => {
    expect(landedCost(domestic({ vatMode: "added" })).totalBani).toBe(288000n);
    expect(landedCost(domestic({ vatMode: "none" }))).toMatchObject({
      vatBani: 0n,
      totalBani: 240000n,
    });
  });

  it("asks only for delivery inside Moldova", () => {
    expect(landedCost(domestic({ inlandBani: null })).missing).toEqual(["inland"]);
  });
});

describe("landedCost properties", () => {
  const amount = fc.bigInt({ min: 0n, max: 10_000_000n });
  const maybe = fc.option(amount, { nil: null });
  const input: fc.Arbitrary<LandedInput> = fc.record({
    supply: fc.constantFrom("import", "domestic"),
    vatMode: fc.constantFrom("included", "added", "none"),
    rateE6: fc.bigInt({ min: 1n, max: 50_000_000n }),
    vatBp: fc.integer({ min: 0, max: 3000 }),
    procedureFeeBp: fc.option(fc.integer({ min: 0, max: 500 }), { nil: null }),
    toBorderMinor: maybe,
    insuranceMinor: maybe,
    inlandBani: maybe,
    brokerBani: maybe,
    bankBani: maybe,
    lines: fc.array(
      fc.record({
        id: fc.uuid(),
        boughtMilli: fc.bigInt({ min: 1n, max: 1_000_000n }),
        unitPriceMinor: amount,
        dutyBp: fc.option(fc.integer({ min: 0, max: 3000 }), { nil: null }),
      }),
      { minLength: 1, maxLength: 6 },
    ),
  });

  it("splits the whole total over the lines, to the ban", () => {
    fc.assert(
      fc.property(input, (i) => {
        const cost = landedCost(i);
        expect(cost.lines.reduce((s, l) => s + l.totalBani, 0n)).toBe(cost.totalBani);
        expect(cost.netBani + cost.vatBani).toBe(cost.totalBani);
      }),
    );
  });

  it("learning an unknown delivery cost never makes a quote cheaper", () => {
    // One line: with several, spreading freight moves cents between duty rates.
    const oneLine = input.map((i) => ({ ...i, lines: i.lines.slice(0, 1) }));
    fc.assert(
      fc.property(oneLine, amount, (i, known) => {
        const before = landedCost({ ...i, toBorderMinor: null });
        const after = landedCost({ ...i, toBorderMinor: known });
        expect(after.totalBani >= before.totalBani).toBe(true);
      }),
    );
  });

  it("never marks a quote with an unknown cost, or one that misses a line, as cheapest", () => {
    const quote = fc.record({
      id: fc.uuid(),
      totalBani: amount,
      complete: fc.boolean(),
      coversAll: fc.boolean(),
    });
    fc.assert(
      fc.property(fc.uniqueArray(quote, { selector: (q) => q.id }), (quotes) => {
        const best = cheapestQuotes(quotes);
        for (const q of quotes.filter((x) => best.has(x.id))) {
          expect(q.complete && q.coversAll).toBe(true);
        }
      }),
    );
  });
});

describe("cheapestQuotes", () => {
  const q = (id: string, totalBani: bigint, complete = true, coversAll = true) => ({
    id,
    totalBani,
    complete,
    coversAll,
  });
  it("marks ties, and nothing when only one quote can be ranked", () => {
    expect([...cheapestQuotes([q("a", 5n), q("b", 5n), q("c", 9n)])]).toEqual(["a", "b"]);
    expect(cheapestQuotes([q("a", 5n), q("b", 1n, false)]).size).toBe(0);
  });
});

describe("allocate", () => {
  it("shares by weight without losing a ban", () => {
    expect(allocate(100n, [1n, 1n, 1n])).toEqual([34n, 33n, 33n]);
    expect(allocate(10n, [0n, 0n])).toEqual([5n, 5n]);
  });
});

describe("exchange rates", () => {
  it.each([
    ["17.2345", 17_234_500n],
    ["17,2345", 17_234_500n],
    ["1", 1_000_000n],
    ["0", null],
    ["1.2345678", null],
    ["-1", null],
    ["abc", null],
  ])("%s -> %s", (text, e6) => {
    expect(parseRateE6(text)).toBe(e6);
  });
  it("converts minor units to bani, half away from zero", () => {
    expect(toBani(333n, 2_345_000n)).toBe(781n); // 780,885
  });
});

describe("pickRate", () => {
  const rate = (
    tariffCode: string | null,
    origin: string | null,
    from: string,
    rateBp: number,
  ) => ({
    tariffCode,
    origin,
    effectiveFrom: from,
    rateBp,
  });
  const rates = [
    rate("8431", null, "2026-01-01", 500),
    rate("843131", null, "2026-01-01", 300),
    rate("843131", null, "2027-01-01", 200),
    rate("8431", "eu", "2026-01-01", 0),
  ];
  it("takes the longest code, then the origin, then the latest day in force", () => {
    expect(pickRate(rates, { tariffCode: "84313100", origin: "china", on: "2026-12-26" })).toBe(
      300,
    );
    expect(pickRate(rates, { tariffCode: "84313100", origin: "china", on: "2027-02-01" })).toBe(
      200,
    );
    expect(pickRate(rates, { tariffCode: "84314900", origin: "eu", on: "2026-12-26" })).toBe(0);
    expect(pickRate(rates, { tariffCode: "84314900", origin: "china", on: "2026-12-26" })).toBe(
      500,
    );
  });
  it("prefers the origin's own rate over a longer general code", () => {
    expect(pickRate(rates, { tariffCode: "84313100", origin: "eu", on: "2026-12-26" })).toBe(0);
  });
  it("knows nothing without a code or before the first day", () => {
    expect(pickRate(rates, { tariffCode: null, origin: "china", on: "2026-12-26" })).toBeNull();
    expect(pickRate(rates, { tariffCode: "84313100", origin: null, on: "2025-12-26" })).toBeNull();
    expect(pickRate(rates, { tariffCode: "9032", origin: null, on: "2026-12-26" })).toBeNull();
  });
  it("takes the latest day in force for a rate without a code", () => {
    const fee = [rate(null, null, "2026-01-01", 40), rate(null, null, "2027-01-01", 30)];
    expect(rateOn(fee, "2026-12-26")).toBe(40);
    expect(rateOn(fee, "2027-01-01")).toBe(30);
    expect(rateOn(fee, "2025-01-01")).toBeNull();
  });
});
