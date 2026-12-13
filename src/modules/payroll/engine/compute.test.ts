import fc from "fast-check";

import {
  computePayroll,
  type EmployeeInput,
  type ManualLineInput,
  PAYROLL_ENGINE_VERSION,
  type PayrollInput,
} from "./compute";

const IBAN = "MD24AG000225100013104168";

const employee = (over: Partial<EmployeeInput> = {}): EmployeeInput => ({
  id: "e1",
  employedFrom: "2026-01-01",
  employedTo: null,
  iban: IBAN,
  salaries: [{ amountBani: 1_500_000n, from: "2026-01-01", to: null }],
  credits: 0,
  ...over,
});

const input = (over: Partial<PayrollInput> = {}): PayrollInput => ({
  month: "2027-02-01",
  bonusRateBani: 200_000n,
  employees: [employee()],
  manualLines: [],
  ...over,
});

const manual = (over: Partial<ManualLineInput>): ManualLineInput => ({
  id: "l1",
  employeeId: "e1",
  kind: "addition",
  amountBani: 10_000n,
  ...over,
});

describe("computePayroll", () => {
  it("pays the full base salary for a full month and no bonus without credits", () => {
    const result = computePayroll(input());
    expect(result.engineVersion).toBe(PAYROLL_ENGINE_VERSION);
    expect(result.lines).toEqual([{ employeeId: "e1", kind: "base", amountBani: 1_500_000n }]);
    expect(result.employees[0]).toMatchObject({
      grossBani: 1_500_000n,
      withholdingsBani: 0n,
      netBani: 1_500_000n,
      warnings: [],
    });
  });

  it("pays a mid-month start pro rata by calendar days (golden: 15 of 28 days)", () => {
    // February 2027 has 28 days; employed from the 14th = 15 days.
    // 1 500 000 x 15 / 28 = 803 571.43 -> 803 571 bani.
    const result = computePayroll(input({ employees: [employee({ employedFrom: "2027-02-14" })] }));
    expect(result.lines).toEqual([{ employeeId: "e1", kind: "base", amountBani: 803_571n }]);
  });

  it("pays a mid-month end pro rata, the last day included (golden: 10 of 31 days)", () => {
    // March 2027 has 31 days; employed to the 10th inclusive.
    // 1 500 000 x 10 / 31 = 483 870.97 -> 483 871 bani.
    const result = computePayroll(
      input({ month: "2027-03-01", employees: [employee({ employedTo: "2027-03-10" })] }),
    );
    expect(result.lines[0]?.amountBani).toBe(483_871n);
  });

  it("splits a salary change in mid-month (golden: 9 + 19 days of 28)", () => {
    // 1 400 000 x 9 / 28 = 450 000; 1 680 000 x 19 / 28 = 1 140 000.
    const result = computePayroll(
      input({
        employees: [
          employee({
            salaries: [
              { amountBani: 1_400_000n, from: "2026-01-01", to: "2027-02-10" },
              { amountBani: 1_680_000n, from: "2027-02-10", to: null },
            ],
          }),
        ],
      }),
    );
    expect(result.lines).toEqual([{ employeeId: "e1", kind: "base", amountBani: 1_590_000n }]);
  });

  it("pays the bonus rate per credited installation, and none at zero credits", () => {
    const result = computePayroll(
      input({ employees: [employee({ credits: 3 }), employee({ id: "e2", credits: 0 })] }),
    );
    expect(result.lines).toContainEqual({
      employeeId: "e1",
      kind: "bonus",
      amountBani: 600_000n,
      quantity: 3,
    });
    expect(result.lines.filter((l) => l.employeeId === "e2" && l.kind === "bonus")).toEqual([]);
  });

  it("warns when credits exist but no bonus rate is set", () => {
    const result = computePayroll(
      input({ bonusRateBani: null, employees: [employee({ credits: 2 })] }),
    );
    expect(result.lines.filter((l) => l.kind === "bonus")).toEqual([]);
    expect(result.employees[0]?.warnings).toContain("NO_BONUS_RATE");
  });

  it("adds leave and additions, subtracts deductions and withholdings: net = gross - withholdings", () => {
    const result = computePayroll(
      input({
        manualLines: [
          manual({ id: "a", kind: "leave", amountBani: 70_000n }),
          manual({ id: "b", kind: "addition", amountBani: 30_000n }),
          manual({ id: "c", kind: "deduction", amountBani: 100_000n }),
          manual({ id: "d", kind: "withholding", subkind: "income_tax", amountBani: 180_000n }),
          manual({
            id: "e",
            kind: "withholding",
            subkind: "health_insurance",
            amountBani: 135_000n,
          }),
        ],
      }),
    );
    expect(result.employees[0]).toMatchObject({
      baseBani: 1_500_000n,
      leaveBani: 70_000n,
      additionsBani: 30_000n,
      deductionsBani: 100_000n,
      grossBani: 1_500_000n,
      withholdingsBani: 315_000n,
      netBani: 1_185_000n,
    });
  });

  it("flags withholdings above gross as a negative net, which blocks approval", () => {
    const result = computePayroll(
      input({
        manualLines: [manual({ kind: "withholding", subkind: "other", amountBani: 1_600_000n })],
      }),
    );
    expect(result.employees[0]?.netBani).toBe(-100_000n);
    expect(result.employees[0]?.warnings).toContain("NEGATIVE_NET");
    expect(result.blocking).toBe(true);
  });

  it("warns about a missing base salary and a missing IBAN", () => {
    const result = computePayroll(input({ employees: [employee({ salaries: [], iban: null })] }));
    expect(result.lines).toEqual([]);
    expect(result.employees[0]?.warnings).toEqual(["NO_BASE_SALARY"]);
    const paid = computePayroll(input({ employees: [employee({ iban: null })] }));
    expect(paid.employees[0]?.warnings).toEqual(["NO_IBAN"]);
    expect(paid.blocking).toBe(false);
  });

  it("leaves out people not employed in the month, unless they have lines", () => {
    const gone = employee({ id: "gone", employedTo: "2027-01-31" });
    const later = employee({ id: "later", employedFrom: "2027-03-01" });
    expect(computePayroll(input({ employees: [gone, later] })).employees).toEqual([]);
    const settled = computePayroll(
      input({ employees: [gone], manualLines: [manual({ employeeId: "gone" })] }),
    );
    expect(settled.employees.map((e) => [e.employeeId, e.netBani])).toEqual([["gone", 10_000n]]);
  });

  it("hashes its inputs independently of row order", () => {
    const a = input({
      employees: [employee(), employee({ id: "e2" })],
      manualLines: [manual({ id: "x" }), manual({ id: "y", amountBani: 5n })],
    });
    const b = {
      ...a,
      employees: [...a.employees].reverse(),
      manualLines: [...a.manualLines].reverse(),
    };
    expect(computePayroll(a).inputsHash).toBe(computePayroll(b).inputsHash);
    expect(computePayroll(input({ bonusRateBani: 1n })).inputsHash).not.toBe(
      computePayroll(input()).inputsHash,
    );
    // Manual lines don't feed the computed lines, so they don't make a generation stale.
    expect(computePayroll({ ...a, manualLines: [] }).inputsHash).toBe(computePayroll(a).inputsHash);
  });

  it("handles December (31 days, the next month in the next year)", () => {
    const result = computePayroll(
      input({ month: "2026-12-01", employees: [employee({ employedFrom: "2026-12-17" })] }),
    );
    // 1 500 000 x 15 / 31 = 725 806.45 -> 725 806.
    expect(result.lines[0]?.amountBani).toBe(725_806n);
  });

  it("refuses a month that isn't a first day and a line for an unknown employee", () => {
    expect(() => computePayroll(input({ manualLines: [manual({ amountBani: 0n })] }))).toThrow(
      RangeError,
    );
    expect(() => computePayroll(input({ month: "2027-02-02" }))).toThrow(RangeError);
    expect(() =>
      computePayroll(input({ manualLines: [manual({ employeeId: "nobody" })] })),
    ).toThrow(RangeError);
  });

  it("never pays more than the monthly salary, and the full salary for a full month (property)", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 0, max: 27 }),
        (amount, startDay, stayDays) => {
          const from = `2027-02-${String(startDay).padStart(2, "0")}`;
          const lastDay = Math.min(28, startDay + stayDays);
          const to = `2027-02-${String(lastDay).padStart(2, "0")}`;
          const result = computePayroll(
            input({
              employees: [
                employee({
                  employedFrom: from,
                  employedTo: to,
                  salaries: [{ amountBani: amount, from: "2026-01-01", to: null }],
                }),
              ],
            }),
          );
          const base = result.employees[0]?.baseBani ?? 0n;
          const days = BigInt(lastDay - startDay + 1);
          const exact = (amount * days * 2n + 28n) / 56n;
          return base === exact && base <= amount && (days !== 28n || base === amount);
        },
      ),
      { numRuns: 300 },
    );
  });
});
