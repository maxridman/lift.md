import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { ageReceivables, agingBucket } from "./aging";
import { addMonths, daysBetween, monthOf } from "./calendar";
import { forecast, type ForecastInput } from "./forecast";
import { rankProblems } from "./problems";

describe("calendar", () => {
  it("counts days across months, years and leap days", () => {
    expect(daysBetween("2026-12-13", "2026-12-13")).toBe(0);
    expect(daysBetween("2026-11-30", "2026-12-01")).toBe(1);
    expect(daysBetween("2027-12-31", "2028-03-01")).toBe(61);
    expect(daysBetween("2026-12-13", "2026-12-01")).toBe(-12);
  });

  it("moves months and keeps the first day", () => {
    expect(monthOf("2026-12-13")).toBe("2026-12-01");
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
    expect(addMonths("2026-03-01", -15)).toBe("2024-12-01");
  });
});

describe("aging", () => {
  const today = "2026-12-13";
  it.each([
    ["2026-12-13", "current"],
    ["2027-01-10", "current"],
    ["2026-12-12", "d1_30"],
    ["2026-11-13", "d1_30"],
    ["2026-11-12", "d31_60"],
    ["2026-10-14", "d31_60"],
    ["2026-10-13", "d61_90"],
    ["2026-09-14", "d61_90"],
    ["2026-09-13", "d90_plus"],
  ] as const)("due %s is %s", (due, bucket) => {
    expect(agingBucket(due, today)).toBe(bucket);
  });

  it("totals per bucket and per client, most overdue first", () => {
    const result = ageReceivables(
      [
        { clientId: "a", dueDate: "2026-12-20", outstandingBani: 1_000n },
        { clientId: "a", dueDate: "2026-11-01", outstandingBani: 500n },
        { clientId: "b", dueDate: "2026-08-01", outstandingBani: 2_000n },
        { clientId: "c", dueDate: "2026-12-01", outstandingBani: 0n },
      ],
      today,
    );
    expect(result.buckets).toEqual({
      current: 1_000n,
      d1_30: 0n,
      d31_60: 500n,
      d61_90: 0n,
      d90_plus: 2_000n,
    });
    expect(result.overdueBani).toBe(2_500n);
    expect(result.overdueClients).toBe(2);
    expect(result.clients).toEqual([
      { clientId: "b", outstandingBani: 2_000n, overdueBani: 2_000n, oldestDue: "2026-08-01" },
      { clientId: "a", outstandingBani: 1_500n, overdueBani: 500n, oldestDue: "2026-11-01" },
    ]);
  });

  it("splits outstanding and overdue by department", () => {
    const result = ageReceivables(
      [
        { clientId: "a", dueDate: "2026-12-20", outstandingBani: 1_000n, department: "servicing" },
        { clientId: "a", dueDate: "2026-11-01", outstandingBani: 500n, department: "servicing" },
        { clientId: "b", dueDate: "2026-08-01", outstandingBani: 2_000n, department: "projects" },
        { clientId: "c", dueDate: "2026-12-01", outstandingBani: 300n },
      ],
      today,
    );
    expect(result.byDepartment).toEqual({
      servicing: { outstandingBani: 1_500n, overdueBani: 500n },
      projects: { outstandingBani: 2_000n, overdueBani: 2_000n },
      installation: { outstandingBani: 0n, overdueBani: 0n },
      other: { outstandingBani: 300n, overdueBani: 300n },
    });
  });

  it("buckets always add up to the outstanding total", () => {
    const row = fc.record({
      clientId: fc.constantFrom("a", "b", "c"),
      dueDate: fc.integer({ min: -400, max: 60 }).map((d) => addDaysForTest("2026-12-13", d)),
      outstandingBani: fc.bigInt({ min: 0n, max: 10_000_000_000n }),
    });
    fc.assert(
      fc.property(fc.array(row, { maxLength: 40 }), (rows) => {
        const r = ageReceivables(rows, "2026-12-13");
        const total = rows.reduce((s, x) => s + x.outstandingBani, 0n);
        const sum = Object.values(r.buckets).reduce((s, x) => s + x, 0n);
        expect(sum).toBe(total);
        expect(r.overdueBani).toBe(total - r.buckets.current);
      }),
    );
  });
});

describe("forecast", () => {
  const base: ForecastInput = {
    today: "2026-12-13",
    fees: [],
    quarterly: [],
    receivables: [],
    milestones: [],
    debits: [],
    excludedCategories: ["own_transfer"],
  };

  it("has the current month and the next two, all zero without data", () => {
    const f = forecast(base);
    expect(f.months.map((m) => m.month)).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(f.months.every((m) => m.netBani === 0n)).toBe(true);
    expect(f.atRiskBani).toBe(0n);
  });

  it("expects fees a month after service, only for months not billed yet", () => {
    const f = forecast({
      ...base,
      fees: [
        { contractId: "m", fromDay: "2025-01-01", untilDay: null, monthlyFeeBani: 100_000n },
        // ends during January: serves December, not January
        { contractId: "m", fromDay: "2026-06-01", untilDay: "2027-01-15", monthlyFeeBani: 50_000n },
        // starts in January: serves January
        { contractId: "m", fromDay: "2027-01-01", untilDay: null, monthlyFeeBani: 20_000n },
      ],
    });
    // December's inflow comes from November's statements (receivables), not from fees.
    expect(f.months.map((m) => m.feesBani)).toEqual([0n, 150_000n, 170_000n]);
  });

  it("expects a quarterly contract's three months after the quarter ends (ADR-113)", () => {
    const fee = { contractId: "q", monthlyFeeBani: 10_000n };
    const f = forecast({
      ...base,
      today: "2027-02-10",
      fees: [
        { ...fee, fromDay: "2026-01-01", untilDay: "2027-03-01", monthlyFeeBani: 10_000n },
        { ...fee, fromDay: "2027-03-01", untilDay: null, monthlyFeeBani: 12_000n },
        { contractId: "m", fromDay: "2026-01-01", untilDay: null, monthlyFeeBani: 1_000n },
      ],
      quarterly: [{ contractId: "q", fromDay: "2027-01-01", untilDay: null }],
    });
    // March brings February's monthly fees only; April the whole quarter.
    expect(f.months.map((m) => m.feesBani)).toEqual([0n, 1_000n, 33_000n]);
  });

  it("puts open receivables in their due month and overdue ones apart as at risk", () => {
    const f = forecast({
      ...base,
      receivables: [
        { dueDate: "2026-12-13", outstandingBani: 10n },
        { dueDate: "2026-12-31", outstandingBani: 20n },
        { dueDate: "2027-02-28", outstandingBani: 30n },
        { dueDate: "2027-03-01", outstandingBani: 40n },
        { dueDate: "2026-12-12", outstandingBani: 50n },
      ],
    });
    expect(f.months.map((m) => m.receivablesBani)).toEqual([30n, 0n, 30n]);
    expect(f.atRiskBani).toBe(50n);
  });

  it("places milestones by kind; ones not yet due without a date are unscheduled", () => {
    const f = forecast({
      ...base,
      milestones: [
        { amountBani: 1n, dueKind: "date", dueOn: "2027-01-20", dueReachedOn: null },
        { amountBani: 2n, dueKind: "date", dueOn: "2026-11-30", dueReachedOn: null },
        { amountBani: 4n, dueKind: "signing", dueOn: null, dueReachedOn: "2026-12-02" },
        { amountBani: 8n, dueKind: "stage", dueOn: null, dueReachedOn: null },
        { amountBani: 16n, dueKind: "signing", dueOn: null, dueReachedOn: null },
        { amountBani: 32n, dueKind: "date", dueOn: "2027-05-01", dueReachedOn: null },
      ],
    });
    expect(f.months.map((m) => m.milestonesBani)).toEqual([6n, 1n, 0n]);
    expect(f.unscheduledMilestonesBani).toBe(24n);
  });

  it("spends the average of the last three complete months, by category", () => {
    const f = forecast({
      ...base,
      debits: [
        { month: "2026-09-01", categoryKey: "salaries", amountBani: 100n },
        { month: "2026-10-01", categoryKey: "salaries", amountBani: 100n },
        { month: "2026-11-01", categoryKey: "salaries", amountBani: 101n },
        { month: "2026-11-01", categoryKey: "rent_utilities", amountBani: 30n },
        // outside the window, excluded or uncategorized
        { month: "2026-08-01", categoryKey: "salaries", amountBani: 900n },
        { month: "2026-12-01", categoryKey: "salaries", amountBani: 900n },
        { month: "2026-11-01", categoryKey: "own_transfer", amountBani: 5_000n },
        { month: "2026-11-01", categoryKey: "~none", amountBani: 70n },
      ],
    });
    expect(f.spendingByCategory).toEqual([
      { categoryKey: "salaries", monthlyBani: 100n },
      { categoryKey: "rent_utilities", monthlyBani: 10n },
    ]);
    expect(f.months.map((m) => m.outflowBani)).toEqual([110n, 110n, 110n]);
    expect(f.uncategorizedDebitsBani).toBe(70n);
  });

  it("nets inflows against outflow, which may go negative", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 1_000_000_000n }),
        fc.bigInt({ min: 0n, max: 1_000_000_000n }),
        (fee, spend) => {
          const f = forecast({
            ...base,
            fees: [{ contractId: "m", fromDay: "2020-01-01", untilDay: null, monthlyFeeBani: fee }],
            debits: ["2026-09-01", "2026-10-01", "2026-11-01"].map((month) => ({
              month,
              categoryKey: "suppliers",
              amountBani: spend,
            })),
          });
          for (const m of f.months) {
            expect(m.netBani).toBe(
              m.feesBani + m.receivablesBani + m.milestonesBani - m.outflowBani,
            );
          }
          expect(f.months[1]!.netBani).toBe(fee - spend);
        },
      ),
    );
  });
});

describe("problems", () => {
  it("keeps only open items, in a fixed order of urgency", () => {
    expect(
      rankProblems([
        { key: "offersAwaitingApproval", n: 2 },
        { key: "efacturaFailed", n: 1 },
        { key: "bankToReview", n: 0 },
        { key: "statementsStale", n: 3 },
      ]),
    ).toEqual([
      { key: "efacturaFailed", n: 1 },
      { key: "statementsStale", n: 3 },
      { key: "offersAwaitingApproval", n: 2 },
    ]);
  });
});

function addDaysForTest(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
