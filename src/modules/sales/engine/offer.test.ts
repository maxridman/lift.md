import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { checkMilestones, splitByPercent } from "./milestones";
import { priceOffer } from "./offer";

const exempt = { ruleId: "r-res", treatment: "exempt" as const, rateBp: 0 };
const standard = { ruleId: "r-com", treatment: "standard" as const, rateBp: 2000 };

describe("priceOffer (golden VAT cases)", () => {
  it("residential installation is VAT exempt", () => {
    const o = priceOffer(
      [
        {
          description: "Elevator 630 kg, 9 stops",
          quantity: "1",
          unit: "pcs",
          unitPriceBani: 45_000_000n,
        },
        { description: "Installation work", quantity: "1", unit: "job", unitPriceBani: 8_500_000n },
      ],
      exempt,
    );
    expect(o).toMatchObject({ netBani: 53_500_000n, vatBani: 0n, grossBani: 53_500_000n });
    expect(o.lines.map((l) => [l.position, l.vatTreatment, l.vatRateBp, l.vatBani])).toEqual([
      [0, "exempt", 0, 0n],
      [1, "exempt", 0, 0n],
    ]);
  });

  it("commercial installation adds 20 % per line, rounded half away from zero", () => {
    // 2.5 m x 333.33 lei = 833.325 lei -> 833.33; VAT 166.666 -> 166.67.
    const o = priceOffer(
      [{ description: "Guide rail", quantity: "2.5", unit: "m", unitPriceBani: 33_333n }],
      standard,
    );
    expect(o.lines[0]).toMatchObject({ netBani: 83_333n, vatBani: 16_667n, vatRuleId: "r-com" });
    expect(o).toMatchObject({ netBani: 83_333n, vatBani: 16_667n, grossBani: 100_000n });
  });

  it("refuses a bad rate, a negative price and an absurd total", () => {
    expect(() => priceOffer([], { ...standard, rateBp: 10_001 })).toThrow(/bad VAT rate/);
    expect(() =>
      priceOffer([{ description: "x", quantity: "1", unit: "pcs", unitPriceBani: -1n }], standard),
    ).toThrow(/negative/);
    expect(() =>
      priceOffer(
        [{ description: "x", quantity: "999999999", unit: "pcs", unitPriceBani: 1_000_000n }],
        exempt,
      ),
    ).toThrow(/offer_too_large/);
  });
});

describe("priceOffer (properties)", () => {
  const line = fc.record({
    description: fc.constant("line"),
    quantity: fc
      .tuple(fc.integer({ min: 0, max: 999 }), fc.integer({ min: 0, max: 999 }))
      .map(([w, f]) => `${w}.${String(f).padStart(3, "0")}`),
    unit: fc.constant("pcs"),
    unitPriceBani: fc.bigInt({ min: 0n, max: 1_000_000n }),
  });

  it("totals are the sums of the lines and gross = net + VAT", () => {
    fc.assert(
      fc.property(fc.array(line, { maxLength: 20 }), fc.boolean(), (lines, commercial) => {
        const o = priceOffer(lines, commercial ? standard : exempt);
        expect(o.netBani).toBe(o.lines.reduce((s, l) => s + l.netBani, 0n));
        expect(o.vatBani).toBe(o.lines.reduce((s, l) => s + l.vatBani, 0n));
        expect(o.grossBani).toBe(o.netBani + o.vatBani);
        if (!commercial) expect(o.vatBani).toBe(0n);
        for (const l of o.lines) {
          // VAT within half a ban of the exact 20 %.
          if (commercial) expect(l.vatBani * 5n - l.netBani).toBeLessThanOrEqual(3n);
        }
      }),
    );
  });
});

describe("milestones", () => {
  const total = 53_500_000n;

  it("accepts a plan that adds up, with each due kind", () => {
    const [a, b, c] = splitByPercent(total, [30, 50, 20]) as [bigint, bigint, bigint];
    expect(a + b + c).toBe(total);
    expect(
      checkMilestones(
        [
          { label: "Advance", amountBani: a, dueKind: "signing" },
          { label: "Equipment ordered", amountBani: b, dueKind: "stage", dueStage: "ordering" },
          { label: "Final", amountBani: c, dueKind: "date", dueOn: "2027-06-30" },
        ],
        total,
      ),
    ).toEqual({ ok: true });
  });

  it("names what is wrong", () => {
    expect(checkMilestones([], total)).toMatchObject({ code: "milestones_required" });
    expect(
      checkMilestones([{ label: "x", amountBani: 0n, dueKind: "signing" }], total),
    ).toMatchObject({ code: "milestone_amount", index: 0 });
    expect(
      checkMilestones([{ label: "x", amountBani: total, dueKind: "stage" }], total),
    ).toMatchObject({ code: "milestone_due", index: 0 });
    expect(
      checkMilestones(
        [{ label: "x", amountBani: total, dueKind: "signing", dueOn: "2027-01-01" }],
        total,
      ),
    ).toMatchObject({ code: "milestone_due" });
    expect(
      checkMilestones([{ label: "x", amountBani: total - 1n, dueKind: "signing" }], total),
    ).toMatchObject({ code: "milestones_total" });
  });

  it("splits any total so the parts add up", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10_000_000_000n }), (t) => {
        const parts = splitByPercent(t, [33, 33, 34]);
        expect(parts.reduce((a, b) => a + b, 0n)).toBe(t);
      }),
    );
    expect(() => splitByPercent(100n, [50, 40])).toThrow(/100/);
  });
});
