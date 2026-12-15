import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { roundDiv } from "./arith";
import {
  computeMilestoneStatement,
  MILESTONE_ENGINE_VERSION,
  type MilestoneStatementInput,
  splitGross,
} from "./milestone";

const base: MilestoneStatementInput = {
  milestoneId: "0194a000-0000-7000-8000-000000000001",
  label: "Avans la semnare",
  contractNumber: "CI-2026-0007",
  offerNumber: "OF-0003",
  grossBani: 1_200_000n,
  vat: { ruleId: "0194a000-0000-7000-8000-0000000000aa", treatment: "standard", rateBp: 2000 },
  issueDate: "2026-12-13",
  paymentTermsDays: 15,
};

describe("splitGross (M8, gross milestone amounts)", () => {
  it.each([
    [1_200_000n, 2000, 1_000_000n, 200_000n],
    [1n, 2000, 1n, 0n],
    [6n, 2000, 5n, 1n],
    [999_999n, 2000, 833_333n, 166_666n],
    [500_000n, 800, 462_963n, 37_037n],
    [1_234_567n, 0, 1_234_567n, 0n],
  ])("%s bani at %s bp -> net %s, VAT %s", (gross, rate, net, vat) => {
    expect(splitGross(gross, rate)).toEqual({ netBani: net, vatBani: vat });
  });

  it("net + VAT is the gross, and VAT is within 1 ban of net x rate", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.integer({ min: 0, max: 10_000 }),
        (gross, rate) => {
          const { netBani, vatBani } = splitGross(gross, rate);
          expect(netBani + vatBani).toBe(gross);
          expect(vatBani >= 0n && netBani >= 0n).toBe(true);
          const diff = vatBani - roundDiv(netBani * BigInt(rate), 10_000n);
          expect(diff <= 1n && diff >= -1n).toBe(true);
        },
      ),
    );
  });

  it("refuses a non-positive gross or a rate out of range", () => {
    expect(() => splitGross(0n, 2000)).toThrow(RangeError);
    expect(() => splitGross(1n, -1)).toThrow(RangeError);
    expect(() => splitGross(1n, 10_001)).toThrow(RangeError);
  });
});

describe("computeMilestoneStatement", () => {
  it("names no offer for a sales contract made by hand (ADR-082)", () => {
    const result = computeMilestoneStatement({ ...base, offerNumber: null });
    expect(result.line.description).toBe("Avans la semnare, contract CI-2026-0007");
    expect(result.line.grossBani).toBe(1_200_000n);
  });

  it("makes one project_work line with the VAT split out and the due date", () => {
    const result = computeMilestoneStatement(base);
    expect(result.engineVersion).toBe(MILESTONE_ENGINE_VERSION);
    expect(result.line).toEqual({
      kind: "project_work",
      description: "Avans la semnare, contract CI-2026-0007 (OF-0003)",
      quantity: "1",
      unit: "serv.",
      unitPriceBani: 1_000_000n,
      netBani: 1_000_000n,
      vatRuleId: base.vat.ruleId,
      vatTreatment: "standard",
      vatRateBp: 2000,
      vatBani: 200_000n,
      grossBani: 1_200_000n,
    });
    expect(result.totals).toEqual({
      netBani: 1_000_000n,
      vatBani: 200_000n,
      grossBani: 1_200_000n,
    });
    expect(result.dueDate).toBe("2026-12-28");
  });

  it("exempt work carries no VAT", () => {
    const result = computeMilestoneStatement({
      ...base,
      vat: { ruleId: base.vat.ruleId, treatment: "exempt", rateBp: 0 },
    });
    expect(result.totals).toEqual({ netBani: 1_200_000n, vatBani: 0n, grossBani: 1_200_000n });
  });

  it("due date crosses months and years", () => {
    expect(computeMilestoneStatement({ ...base, issueDate: "2026-12-31" }).dueDate).toBe(
      "2027-01-15",
    );
    expect(
      computeMilestoneStatement({ ...base, issueDate: "2026-02-20", paymentTermsDays: 0 }).dueDate,
    ).toBe("2026-02-20");
  });

  it("the inputs hash changes with any input and not with key order", () => {
    const a = computeMilestoneStatement(base).inputsHash;
    const reordered = Object.fromEntries(
      Object.entries(base).reverse(),
    ) as unknown as MilestoneStatementInput;
    expect(computeMilestoneStatement(reordered).inputsHash).toBe(a);
    expect(computeMilestoneStatement({ ...base, grossBani: 1_200_001n }).inputsHash).not.toBe(a);
    expect(computeMilestoneStatement({ ...base, issueDate: "2026-12-14" }).inputsHash).not.toBe(a);
  });

  it("refuses a bad date or payment terms", () => {
    expect(() => computeMilestoneStatement({ ...base, issueDate: "2026-13-01" })).toThrow(
      RangeError,
    );
    expect(() => computeMilestoneStatement({ ...base, paymentTermsDays: -1 })).toThrow(RangeError);
  });
});
