import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { formatMilli, quantityMilli, roundDiv } from "./arith";
import { dayNumber, daysInMonth, fromCivil, toIso, unionLength } from "./days";
import {
  buildInvoice,
  computeStatement,
  ENGINE_VERSION,
  type IdlePolicy,
  inputsHash,
  type StatementInput,
  type StatementResult,
  type StatementUnit,
  type VatRuleInput,
} from "./index";

/**
 * Property tests for the engine (docs/TESTING.md section 3) and the invoice
 * grouping (ADR-049). Golden cases with hand-worked amounts are in
 * golden.test.ts.
 */
const uuid = (n: number) => `0193f1c2-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const RULES: VatRuleInput[] = [
  {
    id: uuid(901),
    buildingType: "commercial",
    lineKind: "service_fee",
    treatment: "standard",
    rateBp: 2000,
    effective: { from: "2020-01-01", to: null },
  },
  {
    id: uuid(902),
    buildingType: "residential",
    lineKind: "service_fee",
    treatment: "exempt",
    rateBp: 0,
    effective: { from: "2020-01-01", to: null },
  },
  {
    id: uuid(903),
    buildingType: "commercial",
    lineKind: "spare_part",
    treatment: "standard",
    rateBp: 2000,
    effective: { from: "2020-01-01", to: null },
  },
  {
    id: uuid(904),
    buildingType: "residential",
    lineKind: "spare_part",
    treatment: "standard",
    rateBp: 2000,
    effective: { from: "2020-01-01", to: null },
  },
];

function input(over: Partial<StatementInput> = {}): StatementInput {
  return {
    engineVersion: ENGINE_VERSION,
    period: { year: 2027, month: 3 },
    contract: {
      id: uuid(1),
      number: "S-1",
      validity: { from: "2026-01-01", to: null },
      idlePolicy: { kind: "pro_rata_calendar_days" },
    },
    units: [unit(1, "commercial", 135000n)],
    idlePeriods: [],
    spareParts: [],
    vatRules: RULES,
    ...over,
  };
}

function unit(n: number, type: "commercial" | "residential", fee: bigint) {
  return {
    contractUnitId: uuid(100 + n),
    elevatorId: uuid(200 + n),
    elevatorCode: `L-${String(n).padStart(4, "0")}`,
    building: { id: uuid(300 + n), type, address: `str. ${n}` },
    coverage: { from: "2026-01-01", to: null },
    monthlyFeeBani: fee,
    descriptionRo: `Deservire L-${n}`,
  };
}

const day = (d: number) => `2027-03-${String(d).padStart(2, "0")}`;
const idleArb = fc
  .tuple(fc.integer({ min: 1, max: 31 }), fc.integer({ min: 1, max: 31 }), fc.boolean())
  .map(([a, b, open]) => {
    const from = Math.min(a, b);
    const to = Math.max(a, b) + 1;
    return { from: day(from), to: open ? null : to > 31 ? "2027-04-01" : day(to) };
  });
const policyArb: fc.Arbitrary<IdlePolicy> = fc.oneof(
  fc.constant({ kind: "pro_rata_calendar_days" as const }),
  fc
    .bigInt({ min: 0n, max: 20000n })
    .map((perDayBani) => ({ kind: "fixed_per_idle_day" as const, perDayBani })),
  fc
    .integer({ min: 1, max: 31 })
    .map((thresholdDays) => ({ kind: "waive_if_idle_at_least" as const, thresholdDays })),
  fc.constant({ kind: "no_adjustment" as const }),
);

const caseArb = fc.record({
  fee: fc.bigInt({ min: 0n, max: 10_000_000n }),
  type: fc.constantFrom("commercial" as const, "residential" as const),
  idle: fc.array(idleArb, { maxLength: 3 }),
  policy: policyArb,
});

interface Case {
  fee: bigint;
  type: "commercial" | "residential";
  idle: { from: string; to: string | null }[];
  policy: IdlePolicy;
}

function build(c: Case) {
  const u = unit(1, c.type, c.fee);
  return input({
    contract: { ...input().contract, idlePolicy: c.policy },
    units: [u],
    idlePeriods: c.idle.map((range, i) => ({ id: uuid(500 + i), elevatorId: u.elevatorId, range })),
  });
}

const feeLine = (r: StatementResult) => {
  const line = r.lines[0]!;
  if (line.calculation.kind !== "service_fee") throw new Error("not a fee line");
  return { line, calc: line.calculation };
};

describe("billing engine properties", () => {
  it("keeps 0 <= net <= fee and idle + billable = covered", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const { line, calc } = feeLine(computeStatement(build(c)));
        expect(line.netBani >= 0n && line.netBani <= c.fee).toBe(true);
        expect(calc.idleDays + calc.billableDays).toBe(calc.coveredDays);
      }),
    );
  });

  it("never charges more for more idle days", () => {
    fc.assert(
      fc.property(caseArb, idleArb, (c, extra) => {
        const before = feeLine(computeStatement(build(c))).line.netBani;
        const after = feeLine(computeStatement(build({ ...c, idle: [...c.idle, extra] }))).line
          .netBani;
        expect(after <= before).toBe(true);
      }),
    );
  });

  it("charges no VAT on exempt lines and keeps total = net + vat everywhere", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const r = computeStatement(build(c));
        for (const l of r.lines) {
          if (l.vatTreatment === "exempt") expect(l.vatBani).toBe(0n);
          expect(l.totalBani).toBe(l.netBani + l.vatBani);
        }
        expect(r.totalBani).toBe(r.netBani + r.vatBani);
        expect(r.netBani).toBe(r.lines.reduce((a, l) => a + l.netBani, 0n));
      }),
    );
  });

  it("is deterministic and ignores the order of its input arrays", () => {
    fc.assert(
      fc.property(caseArb, fc.integer(), (c, seed) => {
        const a = build(c);
        const shuffle = <T>(xs: T[]) =>
          xs
            .map((x, i) => ({ x, k: (i * 7919 + seed) % 97 }))
            .sort((p, q) => p.k - q.k)
            .map((p) => p.x);
        const b = { ...a, idlePeriods: shuffle(a.idlePeriods), vatRules: shuffle(a.vatRules) };
        expect(computeStatement(b)).toEqual(computeStatement(a));
        expect(inputsHash(b)).toBe(inputsHash(a));
      }),
    );
  });

  it("charges the base fee under pro rata when nothing is idle", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.integer({ min: 1, max: 31 }),
        (fee, start) => {
          const u = { ...unit(1, "commercial", fee), coverage: { from: day(start), to: null } };
          const { line, calc } = feeLine(computeStatement(input({ units: [u] })));
          expect(line.netBani.toString()).toBe(calc.baseFeeBani);
        },
      ),
    );
  });

  it("changes the hash when an amount changes", () => {
    expect(inputsHash(input())).not.toBe(
      inputsHash(input({ units: [unit(1, "commercial", 135001n)] })),
    );
  });
});

describe("billing engine edges", () => {
  it("orders fees by elevator code, then parts by date", () => {
    const r = computeStatement(
      input({
        units: [unit(2, "residential", 1000n), unit(1, "commercial", 1000n)],
        spareParts: [
          {
            id: uuid(601),
            elevatorId: uuid(201),
            installedOn: "2027-03-09",
            name: "B",
            quantity: "1",
            unit: "buc",
            unitPriceBani: 100n,
          },
          {
            id: uuid(602),
            elevatorId: uuid(202),
            installedOn: "2027-03-02",
            name: "A",
            quantity: "1",
            unit: "buc",
            unitPriceBani: 100n,
          },
        ],
      }),
    );
    expect(r.lines.map((l) => [l.lineNo, l.elevatorCode, l.kind, l.description])).toEqual([
      [1, "L-0001", "service_fee", "Deservire L-1"],
      [2, "L-0002", "service_fee", "Deservire L-2"],
      [3, "L-0002", "spare_part", "A"],
      [4, "L-0001", "spare_part", "B"],
    ]);
  });

  it("refuses a part billed in another month", () => {
    expect(() =>
      computeStatement(
        input({
          spareParts: [
            {
              id: uuid(9),
              elevatorId: uuid(201),
              installedOn: "2027-04-01",
              name: "x",
              quantity: "1",
              unit: "buc",
              unitPriceBani: 1n,
            },
          ],
        }),
      ),
    ).toThrow(/not billed in this month/);
  });

  it("warns both zero fee and fully idle, and gives exempt lines a 0 rate", () => {
    const r = computeStatement(
      input({
        units: [unit(1, "commercial", 0n)],
        idlePeriods: [
          { id: uuid(501), elevatorId: uuid(201), range: { from: "2027-03-01", to: null } },
        ],
        vatRules: [{ ...RULES[0]!, treatment: "exempt", rateBp: 2000 }],
      }),
    );
    expect(r.warnings.map((w) => w.code)).toEqual(["FULLY_IDLE", "ZERO_FEE"]);
    expect(r.lines[0]!.vatRateBp).toBe(0);
  });

  it("keeps the inputs hash stable across releases (canonical form drift)", () => {
    expect(inputsHash(input())).toMatchInlineSnapshot(
      `"c325147407def1ad7216b7357f22a154042eb478719c16ed34734ddb0f988e6a"`,
    );
  });

  it("adds manual lines after parts, priced exactly, with the building's manual VAT rule", () => {
    const manualRule = {
      id: uuid(905),
      buildingType: "commercial" as const,
      lineKind: "manual" as const,
      treatment: "standard" as const,
      rateBp: 2000,
      effective: { from: "2020-01-01", to: null },
    };
    const r = computeStatement(
      input({
        vatRules: [...RULES, manualRule],
        manualCharges: [
          {
            id: uuid(701),
            elevatorId: uuid(201),
            description: "Extra night call",
            quantity: "2.5",
            unit: "h",
            unitPriceBani: 33333n,
          },
        ],
      }),
    );
    const manual = r.lines.at(-1)!;
    expect(manual).toMatchObject({
      lineNo: 2,
      kind: "manual",
      sourceType: "manual_charge",
      sourceId: uuid(701),
      quantity: "2.500",
      netBani: 83333n, // 2.5 x 333.33 = 833.325, half away from zero
      vatRuleId: uuid(905),
      vatBani: 16667n,
      totalBani: 100000n,
    });
    expect(r.totalBani).toBe(r.lines.reduce((a, l) => a + l.totalBani, 0n));
  });

  it("warns NO_VAT_RULE for a manual line without a manual rule and refuses other elevators", () => {
    const charge = {
      id: uuid(702),
      elevatorId: uuid(201),
      description: "x",
      quantity: "1",
      unit: "buc",
      unitPriceBani: 100n,
    };
    const r = computeStatement(input({ manualCharges: [charge] }));
    expect(r.warnings).toContainEqual({ code: "NO_VAT_RULE", ref: uuid(702) });
    expect(() =>
      computeStatement(input({ manualCharges: [{ ...charge, elevatorId: uuid(299) }] })),
    ).toThrow(/not on this contract/);
    expect(() =>
      computeStatement(input({ manualCharges: [{ ...charge, unitPriceBani: -1n }] })),
    ).toThrow(/negative/);
  });

  it("keeps the hash of a statement without manual lines when the field is left out", () => {
    expect(inputsHash(input({ manualCharges: undefined }))).toBe(inputsHash(input()));
    expect(
      inputsHash(
        input({
          manualCharges: [
            {
              id: uuid(703),
              elevatorId: uuid(201),
              description: "x",
              quantity: "1",
              unit: "buc",
              unitPriceBani: 1n,
            },
          ],
        }),
      ),
    ).not.toBe(inputsHash(input()));
  });

  it("bills the amount set by hand for a unit, with VAT on it, whatever the stopped days say", () => {
    const over = { id: uuid(801), contractUnitId: uuid(101), amountBani: 100_000n };
    const u = unit(1, "commercial", 135_000n);
    const r = computeStatement(
      input({
        units: [u],
        idlePeriods: [
          {
            id: uuid(601),
            elevatorId: u.elevatorId,
            range: { from: "2027-03-01", to: "2027-03-11" },
          },
        ],
        feeOverrides: [{ ...over, contractUnitId: u.contractUnitId }],
      }),
    );
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({
      kind: "service_fee",
      unitPriceBani: 100_000n,
      netBani: 100_000n,
      vatBani: 20_000n,
      totalBani: 120_000n,
      // 1 350 lei x 21 / 31, what the line would be without the override.
      calculation: { idleDays: 10, override: { id: uuid(801), computedBani: "91452" } },
    });
    expect(r.totalBani).toBe(120_000n);
  });

  it("takes zero by hand as a free month, not as a missing fee", () => {
    const u = unit(1, "commercial", 0n);
    const free = computeStatement(
      input({
        units: [u],
        feeOverrides: [{ id: uuid(802), contractUnitId: u.contractUnitId, amountBani: 0n }],
      }),
    );
    expect(free.totalBani).toBe(0n);
    expect(free.warnings.map((w) => w.code)).not.toContain("ZERO_FEE");
    expect(computeStatement(input({ units: [u] })).warnings.map((w) => w.code)).toContain(
      "ZERO_FEE",
    );
  });

  it("refuses an amount set by hand that is negative, repeated or for another contract", () => {
    const u = unit(1, "commercial", 1000n);
    const over = { id: uuid(803), contractUnitId: u.contractUnitId, amountBani: 1n };
    const run = (feeOverrides: StatementInput["feeOverrides"]) => () =>
      computeStatement(input({ units: [u], feeOverrides }));
    expect(run([{ ...over, amountBani: -1n }])).toThrow(/negative/);
    expect(run([over, { ...over, id: uuid(804) }])).toThrow(/two amounts/);
    expect(run([{ ...over, contractUnitId: uuid(999) }])).toThrow(/not on this contract/);
  });

  it("keeps the hash of a statement without amounts set by hand", () => {
    expect(inputsHash(input({ feeOverrides: undefined }))).toBe(inputsHash(input()));
  });

  it("leaves out a unit not covered in the month", () => {
    const u = { ...unit(1, "commercial", 1000n), coverage: { from: "2027-04-01", to: null } };
    expect(computeStatement(input({ units: [u] })).lines).toEqual([]);
  });

  it("refuses malformed input as a programmer error", () => {
    expect(() =>
      computeStatement({ ...input(), engineVersion: "billing-engine@0" as never }),
    ).toThrow(RangeError);
    expect(() => computeStatement(input({ period: { year: 2027, month: 13 } }))).toThrow(
      RangeError,
    );
    expect(() => computeStatement(input({ units: [unit(1, "commercial", -1n)] }))).toThrow(
      RangeError,
    );
    expect(() =>
      computeStatement(
        input({
          units: [
            unit(1, "commercial", 1n),
            { ...unit(2, "commercial", 1n), elevatorId: uuid(201) },
          ],
        }),
      ),
    ).toThrow(/two units/);
    expect(() =>
      computeStatement(
        input({
          spareParts: [
            {
              id: uuid(9),
              elevatorId: uuid(999),
              installedOn: "2027-03-01",
              name: "x",
              quantity: "1",
              unit: "buc",
              unitPriceBani: 1n,
            },
          ],
        }),
      ),
    ).toThrow(/not on this contract/);
    expect(() =>
      computeStatement(input({ vatRules: [...RULES, { ...RULES[0]!, id: uuid(950) }] })),
    ).toThrow(/overlapping/);
    expect(() =>
      computeStatement(
        input({
          contract: {
            ...input().contract,
            idlePolicy: { kind: "waive_if_idle_at_least", thresholdDays: 0 },
          },
        }),
      ),
    ).toThrow(/threshold/);
    expect(() =>
      computeStatement(
        input({
          contract: {
            ...input().contract,
            idlePolicy: { kind: "fixed_per_idle_day", perDayBani: -1n },
          },
        }),
      ),
    ).toThrow(/per-day/);
    expect(() => computeStatement(input({ vatRules: [{ ...RULES[0]!, rateBp: 20000 }] }))).toThrow(
      /rate/,
    );
    expect(() =>
      computeStatement(
        input({
          spareParts: [
            {
              id: uuid(9),
              elevatorId: uuid(201),
              installedOn: "2027-03-01",
              name: "x",
              quantity: "1",
              unit: "buc",
              unitPriceBani: -1n,
            },
          ],
        }),
      ),
    ).toThrow(/negative part/);
  });
});

describe("statements over a quarter (ADR-113)", () => {
  const MONTHS = ["2027-01-01", "2027-02-01", "2027-03-01"];
  const quarter = { periodFrom: { year: 2027, month: 1 }, period: { year: 2027, month: 3 } };
  const quarterly = (
    u: Omit<StatementUnit, "monthlyFees">,
    fees = MONTHS.map(() => u.monthlyFeeBani),
  ) => ({
    ...u,
    monthlyFeeBani: fees[2]!,
    monthlyFees: MONTHS.map((month, i) => ({ month, feeBani: fees[i]! })),
  });

  it("bills the sum of its months' own statements, with VAT once on the sum", () => {
    const q = fc.integer({ min: 0, max: 89 });
    const iso = (n: number) => toIso(dayNumber("2027-01-01") + n);
    fc.assert(
      fc.property(
        fc.tuple(q, q),
        fc.tuple(q, q),
        policyArb,
        fc.array(fc.bigInt({ min: 0n, max: 10_000_000n }), { minLength: 3, maxLength: 3 }),
        (cover, idle, policy, fees) => {
          const range = ([a, b]: [number, number]) => ({
            from: iso(Math.min(a, b)),
            to: iso(Math.max(a, b) + 1),
          });
          const u = { ...unit(1, "commercial", 0n), coverage: range(cover) };
          const shared = {
            contract: { ...input().contract, idlePolicy: policy },
            idlePeriods: [{ id: uuid(500), elevatorId: u.elevatorId, range: range(idle) }],
          };
          const whole = computeStatement(
            input({ ...shared, ...quarter, units: [quarterly(u, fees)] }),
          );
          const months = fees.map((fee, i) =>
            computeStatement(
              input({
                ...shared,
                period: { year: 2027, month: i + 1 },
                units: [{ ...u, monthlyFeeBani: fee }],
              }),
            ),
          );
          const net = months.reduce((sum, m) => sum + m.netBani, 0n);
          expect(whole.netBani).toBe(net);
          expect(whole.vatBani).toBe(roundDiv(net * 2000n, 10_000n));
          expect(whole.lines).toHaveLength(1);
          const calc = whole.lines[0]!.calculation;
          if (calc.kind !== "service_fee") throw new Error("not a fee");
          expect(calc.months!.map((m) => m.netBani)).toEqual(
            months.flatMap((m) => m.lines.map((l) => String(l.netBani))),
          );
        },
      ),
    );
  });

  it("keeps an elevator that left and came back as two lines, and refuses overlapping units", () => {
    const u = quarterly(unit(1, "commercial", 90_000n));
    const first = { ...u, coverage: { from: "2026-01-01", to: "2027-02-01" } };
    const again = { ...u, contractUnitId: uuid(150) };
    const back = { ...again, coverage: { from: "2027-03-01", to: null } };
    // A stop over both spells is inside the coverage only for the covered days.
    const idle = (from: string, to: string) => ({
      idlePeriods: [{ id: uuid(500), elevatorId: u.elevatorId, range: { from, to } }],
    });
    const r = computeStatement(
      input({ ...quarter, units: [back, first], ...idle("2027-01-01", "2027-02-01") }),
    );
    expect(r.lines.map((l) => [l.sourceId, l.netBani])).toEqual([
      [u.contractUnitId, 0n],
      [back.contractUnitId, 90_000n],
    ]);
    expect(r.warnings).toEqual([{ code: "FULLY_IDLE", ref: u.contractUnitId }]);
    expect(
      computeStatement(
        input({ ...quarter, units: [first, back], ...idle("2027-01-20", "2027-02-05") }),
      ).warnings,
    ).toEqual([{ code: "IDLE_OUTSIDE_COVERAGE", ref: uuid(500) }]);
    expect(() => computeStatement(input({ ...quarter, units: [first, again] }))).toThrow(
      /two units/,
    );
  });

  it("uses the VAT rule in force on the quarter's last day", () => {
    const rules = [
      { ...RULES[0]!, effective: { from: "2020-01-01", to: "2027-03-01" } },
      {
        ...RULES[0]!,
        id: uuid(911),
        rateBp: 1000,
        effective: { from: "2027-03-01", to: null },
      },
    ];
    const r = computeStatement(
      input({ ...quarter, vatRules: rules, units: [quarterly(unit(1, "commercial", 10_000n))] }),
    );
    expect(r).toMatchObject({ netBani: 30_000n, vatBani: 3_000n });
  });

  it("replaces the whole quarter's amount by hand and warns of a month without a fee", () => {
    const u = quarterly(unit(1, "commercial", 0n), [10_000n, 0n, 10_000n]);
    expect(computeStatement(input({ ...quarter, units: [u] })).warnings).toEqual([
      { code: "ZERO_FEE", ref: u.contractUnitId },
    ]);
    const byHand = computeStatement(
      input({
        ...quarter,
        units: [u],
        feeOverrides: [{ id: uuid(800), contractUnitId: u.contractUnitId, amountBani: 25_000n }],
      }),
    );
    expect(byHand).toMatchObject({ netBani: 25_000n, warnings: [] });
    expect(byHand.lines[0]!.calculation).toMatchObject({
      override: { computedBani: "20000" },
    });
  });

  it("refuses a covered month without its fee and a period that is not several months", () => {
    const u = quarterly(unit(1, "commercial", 1n));
    const missing = { ...u, monthlyFees: u.monthlyFees.slice(1) };
    expect(() => computeStatement(input({ ...quarter, units: [missing] }))).toThrow(/no fee/);
    for (const month of [3, 4, 13]) {
      expect(() =>
        computeStatement(input({ ...quarter, periodFrom: { year: 2027, month }, units: [u] })),
      ).toThrow(/bad period/);
    }
  });

  it("takes a part carried from a closed month by the month it bills in", () => {
    const u = unit(1, "commercial", 0n);
    const part = {
      id: uuid(700),
      elevatorId: u.elevatorId,
      installedOn: "2026-11-05",
      name: "Releu",
      quantity: "1",
      unit: "buc",
      unitPriceBani: 5_000n,
    };
    const carried = { ...part, billedIn: "2027-03-01" };
    expect(computeStatement(input({ units: [u], spareParts: [carried] })).netBani).toBe(5_000n);
    expect(() => computeStatement(input({ units: [u], spareParts: [part] }))).toThrow(
      /not billed in this month/,
    );
    const elsewhere = { ...part, installedOn: "2027-03-05", billedIn: "2027-04-01" };
    expect(() => computeStatement(input({ units: [u], spareParts: [elsewhere] }))).toThrow(
      /not billed in this month/,
    );
  });
});

describe("engine arithmetic and days", () => {
  it("rounds half away from zero", () => {
    expect(roundDiv(5n, 2n)).toBe(3n);
    expect(roundDiv(4n, 3n)).toBe(1n);
    expect(roundDiv(0n, 7n)).toBe(0n);
    expect(() => roundDiv(-1n, 2n)).toThrow(RangeError);
    expect(() => roundDiv(1n, 0n)).toThrow(RangeError);
  });

  it("parses quantities exactly", () => {
    expect(quantityMilli("2.5")).toBe(2500n);
    expect(quantityMilli("0.333")).toBe(333n);
    expect(quantityMilli("12")).toBe(12000n);
    expect(formatMilli(2500n)).toBe("2.500");
    expect(() => quantityMilli("1.2345")).toThrow(RangeError);
    expect(() => quantityMilli("-1")).toThrow(RangeError);
  });

  it("counts civil days without a clock", () => {
    expect(dayNumber("1970-01-01")).toBe(0);
    expect(toIso(fromCivil(2028, 2, 29))).toBe("2028-02-29");
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2027, 4)).toBe(30);
    expect(() => dayNumber("2027-02-29")).toThrow(RangeError);
    expect(() => dayNumber("27-02-01")).toThrow(RangeError);
    fc.assert(
      fc.property(fc.integer({ min: -100000, max: 100000 }), (n) => {
        expect(dayNumber(toIso(n))).toBe(n);
      }),
    );
    expect(
      unionLength([
        { start: 0, end: 5 },
        { start: 3, end: 8 },
        { start: 10, end: 11 },
      ]),
    ).toBe(9);
  });
});

describe("buildInvoice", () => {
  const month = { year: 2027, month: 3 };
  const statement = (
    n: number,
    units: ReturnType<typeof unit>[],
    over: Partial<StatementInput> = {},
  ) => ({
    statementId: uuid(700 + n),
    result: computeStatement(
      input({ contract: { ...input().contract, id: uuid(800 + n) }, units, ...over }),
    ),
  });

  it("groups five lifts at one price into one line with quantity 5; a stopped lift gets its own line", () => {
    const units = [1, 2, 3, 4, 5, 6].map((n) => unit(n, "commercial", 100000n));
    const s = statement(1, units, {
      idlePeriods: [
        { id: uuid(501), elevatorId: uuid(206), range: { from: "2027-03-01", to: "2027-03-11" } },
      ],
    });
    const invoice = buildInvoice(month, [s]);
    expect(invoice.lines.map((l) => [l.quantity, l.unitPriceBani, l.netBani])).toEqual([
      ["5", 100000n, 500000n],
      ["1", 67742n, 67742n],
    ]);
    expect(invoice.lines[0]!.description).toBe("Deservirea tehnică a ascensoarelor, 03.2027");
    expect(invoice.lines[0]!.sources).toHaveLength(5);
    expect(invoice.totalBani).toBe(s.result.totalBani);
  });

  it("keeps parts as their own lines and leaves off lifts stopped all month", () => {
    const s = statement(1, [unit(1, "residential", 90000n), unit(2, "residential", 90000n)], {
      idlePeriods: [
        { id: uuid(501), elevatorId: uuid(202), range: { from: "2027-02-01", to: null } },
      ],
      spareParts: [
        {
          id: uuid(601),
          elevatorId: uuid(201),
          installedOn: "2027-03-02",
          name: "Siguranță",
          quantity: "2",
          unit: "buc",
          unitPriceBani: 1500n,
        },
      ],
    });
    const invoice = buildInvoice(month, [s]);
    expect(invoice.lines.map((l) => [l.kind, l.quantity, l.netBani, l.vatBani])).toEqual([
      ["service_fee", "1", 90000n, 0n],
      ["spare_part", "2.000", 3000n, 600n],
    ]);
    expect(invoice.totalBani).toBe(s.result.totalBani);
  });

  it("refuses a line without a VAT rule and a statement given twice", () => {
    const s = statement(1, [unit(1, "commercial", 1000n)], { vatRules: [] });
    expect(() => buildInvoice(month, [s])).toThrow(/no VAT rule/);
    const ok = statement(2, [unit(1, "commercial", 1000n)]);
    expect(() => buildInvoice(month, [ok, ok])).toThrow(/twice/);
  });

  it("totals the sum of its statements, whatever their order", () => {
    const stmtArb = fc.array(
      fc.record({
        fee: fc.bigInt({ min: 0n, max: 5_000_000n }),
        type: fc.constantFrom("commercial" as const, "residential" as const),
        idleFrom: fc.integer({ min: 1, max: 31 }),
      }),
      { minLength: 1, maxLength: 5 },
    );
    fc.assert(
      fc.property(fc.array(stmtArb, { minLength: 1, maxLength: 4 }), (specs) => {
        const statements = specs.map((units, i) =>
          statement(
            i,
            units.map((u, j) => unit(i * 10 + j + 1, u.type, u.fee)),
            {
              idlePeriods: units.map((u, j) => ({
                id: uuid(5000 + i * 10 + j),
                elevatorId: uuid(200 + i * 10 + j + 1),
                range: { from: day(u.idleFrom), to: null },
              })),
            },
          ),
        );
        const invoice = buildInvoice(month, statements);
        const sum = statements.reduce((a, s) => a + s.result.totalBani, 0n);
        expect(invoice.totalBani).toBe(sum);
        expect(invoice.netBani + invoice.vatBani).toBe(invoice.totalBani);
        expect(buildInvoice(month, [...statements].reverse())).toEqual(invoice);
      }),
    );
  });
});
