import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { baniFromExternalAmount } from "./external";

describe("baniFromExternalAmount", () => {
  it.each([
    [141197.64, 141_197_64n],
    [168333.33, 168_333_33n],
    [3700, 3_700_00n],
    [0.1, 10n],
    [1450.005, 1450_01n],
    [1450.004, 1450_00n],
    [1e21, null],
    [-5, null],
    [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null],
  ])("%s -> %s", (amount, bani) => {
    expect(baniFromExternalAmount(amount)).toBe(bani);
  });

  it("keeps any amount with at most two decimals exactly", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 99_999_999_999n }), (bani) => {
        const amount = Number(`${bani / 100n}.${(bani % 100n).toString().padStart(2, "0")}`);
        expect(baniFromExternalAmount(amount)).toBe(bani);
      }),
    );
  });
});
