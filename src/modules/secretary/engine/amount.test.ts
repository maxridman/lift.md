import { describe, expect, it } from "vitest";

import { spokenLei } from "./amount";

describe("an amount as people say it", () => {
  it.each([
    [0n, "0"],
    [40n, "less than 1 (exact: 0.40)"],
    [4_550n, "about 46 (exact: 45.50)"],
    [145_000n, "1450"],
    [123_456n, "about 1230 (exact: 1234.56)"],
    [1_050_000n, "10500"],
    [1_812_040n, "about 18000 (exact: 18120.40)"],
    [14_372_010n, "about 144000 (exact: 143720.10)"],
    [99_960_000n, "about 1 million (exact: 999600.00)"],
    [200_000_000n, "2 million"],
    [341_278_015n, "about 3.4 million (exact: 3412780.15)"],
    [1_204_000_000n, "about 12 million (exact: 12040000.00)"],
    [-1_812_040n, "about -18000 (exact: -18120.40)"],
  ])("%s bani: %s", (bani, said) => {
    expect(spokenLei(bani)).toBe(said);
  });
});
