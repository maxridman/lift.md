import { describe, expect, it } from "vitest";
import { formatAxis, formatValue, seriesColor } from "./format";

describe("chart formatting", () => {
  it("formats tooltip values by kind", () => {
    expect(formatValue(123456, "money")).toBe("1 234,56 lei");
    expect(formatValue(2000, "percent")).toBe("20 %");
    expect(formatValue(1500)).toBe("1 500");
  });

  it("takes a chart's own format", () => {
    const own = { value: (n: number) => n.toFixed(4), axis: (n: number) => n.toFixed(2) };
    expect(formatValue(20.0812, own)).toBe("20.0812");
    expect(formatAxis(20.0812, own)).toBe("20.08");
  });

  it("shortens axis ticks", () => {
    expect(formatAxis(12_500_000, "money")).toBe("125 k");
    expect(formatAxis(250_000_000, "money")).toBe("2,5 M");
    expect(formatAxis(100_000_000, "money")).toBe("1 M");
    expect(formatAxis(950, "number")).toBe("950");
    expect(formatAxis(2500, "percent")).toBe("25 %");
  });

  it("assigns colours in fixed order and refuses a sixth series", () => {
    expect(seriesColor(0)).toBe("var(--chart-1)");
    expect(seriesColor(4)).toBe("var(--chart-5)");
    expect(() => seriesColor(5)).toThrow(/at most 5/);
  });
});
