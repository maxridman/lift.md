import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  formatAmount,
  formatMoneyCompact,
  formatMoney,
  formatNumber,
  formatPercentBp,
  parseMoney,
  toDecimalLei,
} from "./money";
import { lineWithinLimit, MAX_LINE_BANI } from "./schema";

const NBSP = " ";
const MINUS = "−";

describe("formatMoney (ADR-026: 1 234,56 lei in every locale)", () => {
  it.each([
    [123456n, `1${NBSP}234,56${NBSP}lei`],
    [0n, `0,00${NBSP}lei`],
    [1n, `0,01${NBSP}lei`],
    [99n, `0,99${NBSP}lei`],
    [100n, `1,00${NBSP}lei`],
    [-123456n, `${MINUS}1${NBSP}234,56${NBSP}lei`],
    [-5n, `${MINUS}0,05${NBSP}lei`],
    [123456789012n, `1${NBSP}234${NBSP}567${NBSP}890,12${NBSP}lei`],
  ])("formats %s bani as %s", (bani, expected) => {
    expect(formatMoney(bani)).toBe(expected);
  });

  it("handles amounts beyond Number.MAX_SAFE_INTEGER exactly", () => {
    const bani = 2n ** 60n + 7n;
    expect(formatMoney(bani)).toBe(
      `11${NBSP}529${NBSP}215${NBSP}046${NBSP}068${NBSP}469,83${NBSP}lei`,
    );
  });

  it("accepts integer numbers of bani and rejects fractions", () => {
    expect(formatMoney(250)).toBe(`2,50${NBSP}lei`);
    expect(() => formatMoney(2.5)).toThrow(/integer/);
  });

  it("can show an explicit plus sign", () => {
    expect(formatMoney(500n, { signDisplay: "exceptZero" })).toBe(`+5,00${NBSP}lei`);
    expect(formatMoney(0n, { signDisplay: "exceptZero" })).toBe(`0,00${NBSP}lei`);
  });

  it("formatAmount omits the currency", () => {
    expect(formatAmount(123456n)).toBe(`1${NBSP}234,56`);
  });
});

describe("parseMoney", () => {
  it.each([
    ["1 234,56", 123456n],
    [`1${NBSP}234,56`, 123456n],
    ["1234,5", 123450n],
    ["1234", 123400n],
    ["0,01", 1n],
    ["1234.56", 123456n],
    ["  -12,30 ", -1230n],
    [`${MINUS}12,30`, -1230n],
    ["1 234,56 lei", 123456n],
    ["99 MDL", 9900n],
  ])("parses %j as %s bani", (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234", "1,2,3", "12,345", "1.234,56", "--1", "1e3", ","])(
    "rejects %j",
    (input) => {
      expect(parseMoney(input)).toBeNull();
    },
  );

  it("round-trips every formatted amount (property)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }), (bani) => {
        expect(parseMoney(formatMoney(bani))).toBe(bani);
        expect(parseMoney(formatAmount(bani))).toBe(bani);
      }),
    );
  });
});

describe("formatNumber and formatPercentBp", () => {
  it("groups thousands with a no-break space and uses a decimal comma", () => {
    expect(formatNumber(1234567)).toBe(`1${NBSP}234${NBSP}567`);
    expect(formatNumber(1234.5, { fractionDigits: 2 })).toBe(`1${NBSP}234,50`);
    expect(formatNumber(-3)).toBe(`${MINUS}3`);
  });

  it("formats basis points as a percentage", () => {
    expect(formatPercentBp(2000)).toBe(`20${NBSP}%`);
    expect(formatPercentBp(1250)).toBe(`12,5${NBSP}%`);
    expect(formatPercentBp(0)).toBe(`0${NBSP}%`);
  });
});

describe("toDecimalLei (machine formats)", () => {
  it.each([
    [0n, "0.00"],
    [5n, "0.05"],
    [123456n, "1234.56"],
    [-1050n, "-10.50"],
    [100_000_000_00n, "100000000.00"],
  ])("%s bani is %s", (bani, text) => {
    expect(toDecimalLei(bani)).toBe(text);
  });

  it("round-trips through parseMoney", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }), (bani) => {
        return parseMoney(toDecimalLei(bani)) === bani;
      }),
    );
  });
});

describe("lineWithinLimit", () => {
  it("allows a line up to 10 million lei and refuses one above", () => {
    expect(lineWithinLimit("1", MAX_LINE_BANI)).toBe(true);
    expect(lineWithinLimit("1", MAX_LINE_BANI + 1n)).toBe(false);
    expect(lineWithinLimit("0.5", MAX_LINE_BANI * 2n)).toBe(true);
    expect(lineWithinLimit("0.501", MAX_LINE_BANI * 2n)).toBe(false);
    expect(lineWithinLimit("999999999.999", 999_999_999_999_999n)).toBe(false);
    expect(lineWithinLimit("12.5", 9_000n)).toBe(true);
  });

  it("leaves a malformed quantity to the quantity rule", () => {
    expect(lineWithinLimit("abc", 999_999_999_999_999n)).toBe(true);
  });
});

describe("formatMoneyCompact", () => {
  const lei = (n: number) => BigInt(Math.round(n * 100));
  it("drops the bani and shortens thousands and millions (Max, 2026-12-14)", () => {
    expect(formatMoneyCompact(0n)).toBe("0\u00a0lei");
    expect(formatMoneyCompact(lei(850.4))).toBe("850\u00a0lei");
    expect(formatMoneyCompact(lei(999.5))).toBe("1k\u00a0lei");
    expect(formatMoneyCompact(lei(7_450))).toBe("7,5k\u00a0lei");
    expect(formatMoneyCompact(lei(9_960))).toBe("10k\u00a0lei");
    expect(formatMoneyCompact(lei(783_050))).toBe("783k\u00a0lei");
    expect(formatMoneyCompact(lei(999_600))).toBe("1M\u00a0lei");
    expect(formatMoneyCompact(lei(1_234_567.89))).toBe("1,2M\u00a0lei");
    expect(formatMoneyCompact(lei(2_000_000))).toBe("2M\u00a0lei");
    expect(formatMoneyCompact(lei(15_350_000))).toBe("15,4M\u00a0lei");
  });

  it("keeps the sign", () => {
    expect(formatMoneyCompact(-lei(783_050))).toBe("\u2212783k\u00a0lei");
    expect(formatMoneyCompact(lei(1_200_000), { signDisplay: "exceptZero" })).toBe(
      "+1,2M\u00a0lei",
    );
  });

  it("never grows a number past the next unit", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 13n }), (bani) => {
        const text = formatMoneyCompact(bani).replace("\u00a0lei", "");
        const digits = text.replace(/[kM]$/, "").split(",")[0]!;
        return text.endsWith("M") || Number(digits) < 1000;
      }),
    );
  });
});
