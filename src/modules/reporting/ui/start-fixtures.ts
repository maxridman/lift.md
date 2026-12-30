import type { StartFigures } from "../service/overview";

/** Figures for the start page's component tests (made-up names and amounts). */
const billed = (month: string, billedBani: bigint, collectedBani: bigint) => ({
  month,
  statements: 1,
  draft: 0,
  approved: 1,
  uploaded: 0,
  signed: 0,
  other: 0,
  stale: 0,
  billedBani,
  collectedBani,
});

export const CLIENT = "0194f1c2-0000-7000-8000-0000000000c1";
export const emptyFigures: StartFigures = {
  today: "2026-12-13",
  refresh: { asOf: null, lastFailedAt: null },
  counts: {},
  problems: [],
  bankToReviewBani: null,
  debtors: null,
  creditors: { credits: null, supplierOrders: null, lastMonthSpending: null },
  idle: null,
  projects: null,
  accounting: null,
  sales: null,
  forecast: null,
};

export const fullFigures: StartFigures = {
  ...emptyFigures,
  problems: [
    { key: "efacturaFailed", n: 2 },
    { key: "tasksOverdue", n: 3 },
  ],
  debtors: {
    buckets: { current: 100n, d1_30: 200n, d31_60: 0n, d61_90: 0n, d90_plus: 5_000n },
    overdueBani: 5_200n,
    overdueClients: 1,
    byDepartment: {
      servicing: { outstandingBani: 5_300n, overdueBani: 5_200n },
      projects: { outstandingBani: 0n, overdueBani: 0n },
      installation: { outstandingBani: 0n, overdueBani: 0n },
      other: { outstandingBani: 0n, overdueBani: 0n },
    },
    clients: [
      {
        clientId: CLIENT,
        clientName: "Debtor SRL",
        outstandingBani: 5_300n,
        overdueBani: 5_200n,
        oldestDue: "2026-08-01",
      },
    ],
  },
  creditors: {
    credits: {
      totalBani: 900n,
      clients: [{ clientId: CLIENT, clientName: "Debtor SRL", creditBani: 900n }],
    },
    supplierOrders: [{ supplierId: null, supplierName: "Kone SRL", n: 2, late: 1 }],
    lastMonthSpending: {
      month: "2026-11-01",
      byCategory: [
        { categoryKey: "salaries", amountBani: 10_000n },
        { categoryKey: "~none", amountBani: 500n },
      ],
    },
  },
  idle: {
    open: 4,
    affectingFee: 3,
    daysStopped: 20,
    long: 1,
    weekAgo: 7,
    byMonth: [{ month: "2026-12-01", idleDays: 20, elevators: 4 }],
  },
  projects: [{ stage: "ordering", status: "active", n: 2 }],
  accounting: {
    lastClosedMonth: "2026-10-01",
    currentMonth: "2026-12-01",
    currentMonthStatus: null,
    months: [
      billed("2026-10-01", 100_000n, 100_000n),
      billed("2026-11-01", 200_000n, 137_000n),
      billed("2026-12-01", 0n, 0n),
    ],
    nextVatChange: null,
  },
  sales: {
    leadsSince: "2026-11-14",
    leadsBySource: [{ source: "phone", n: 3 }],
    pipeline: [{ stage: "lead", n: 3, estimatedBani: 0n }],
  },
};
