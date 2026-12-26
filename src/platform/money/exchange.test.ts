import { describe, expect, it } from "vitest";

import { fromBani, parseRateE6, toBani } from "./exchange";

describe("exchange", () => {
  const rate = parseRateE6("20,0813")!;
  it("turns euros into lei and back, to the ban", () => {
    expect(toBani(100_000n, rate)).toBe(2_008_130n); // 1,000 EUR
    expect(fromBani(2_008_130n, rate)).toBe(100_000n);
    expect(fromBani(100_00n, rate)).toBe(498n); // 100 lei = 4.98 EUR
  });
  it("rounds half a ban up", () => {
    expect(toBani(1n, parseRateE6("0.5")!)).toBe(1n);
  });
});
