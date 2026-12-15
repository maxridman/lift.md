import { type Day, daysBetween } from "./calendar";

/** Days past due: 0 (not yet due), 1-30, 31-60, 61-90, over 90 (plan question 7). */
export const AGING_BUCKETS = ["current", "d1_30", "d31_60", "d61_90", "d90_plus"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

export function agingBucket(dueDate: Day, today: Day): AgingBucket {
  const late = daysBetween(dueDate, today);
  if (late <= 0) return "current";
  if (late <= 30) return "d1_30";
  if (late <= 60) return "d31_60";
  if (late <= 90) return "d61_90";
  return "d90_plus";
}

/** Who chases the debt (CRM revision 2 PR H, ADR-085); from the item's type. */
export const RECEIVABLE_DEPARTMENTS = ["servicing", "projects", "installation", "other"] as const;
export type ReceivableDepartment = (typeof RECEIVABLE_DEPARTMENTS)[number];

export interface ReceivableRow {
  clientId: string;
  dueDate: Day;
  outstandingBani: bigint;
  /** Missing counts as "other". */
  department?: ReceivableDepartment;
}

export interface DepartmentAging {
  outstandingBani: bigint;
  overdueBani: bigint;
}

export interface ClientAging {
  clientId: string;
  outstandingBani: bigint;
  overdueBani: bigint;
  oldestDue: Day;
}

export interface Aging {
  buckets: Record<AgingBucket, bigint>;
  overdueBani: bigint;
  overdueClients: number;
  byDepartment: Record<ReceivableDepartment, DepartmentAging>;
  /** Clients with something overdue, most overdue first. */
  clients: ClientAging[];
}

/** Overdue is judged on `today`, never stored (ADR-060). */
export function ageReceivables(rows: readonly ReceivableRow[], today: Day): Aging {
  const buckets = Object.fromEntries(AGING_BUCKETS.map((b) => [b, 0n])) as Record<
    AgingBucket,
    bigint
  >;
  const byDepartment = Object.fromEntries(
    RECEIVABLE_DEPARTMENTS.map((d) => [d, { outstandingBani: 0n, overdueBani: 0n }]),
  ) as Record<ReceivableDepartment, DepartmentAging>;
  const byClient = new Map<string, Omit<ClientAging, "oldestDue"> & { oldestDue: Day | null }>();
  for (const row of rows) {
    if (row.outstandingBani <= 0n) continue;
    const bucket = agingBucket(row.dueDate, today);
    buckets[bucket] += row.outstandingBani;
    const dept = byDepartment[row.department ?? "other"];
    dept.outstandingBani += row.outstandingBani;
    if (bucket !== "current") dept.overdueBani += row.outstandingBani;
    const c = byClient.get(row.clientId) ?? {
      clientId: row.clientId,
      outstandingBani: 0n,
      overdueBani: 0n,
      oldestDue: null,
    };
    c.outstandingBani += row.outstandingBani;
    if (bucket !== "current") {
      c.overdueBani += row.outstandingBani;
      if (c.oldestDue === null || row.dueDate < c.oldestDue) c.oldestDue = row.dueDate;
    }
    byClient.set(row.clientId, c);
  }
  const clients = [...byClient.values()]
    .flatMap((c) => (c.oldestDue === null ? [] : [{ ...c, oldestDue: c.oldestDue }]))
    .sort((a, b) =>
      a.overdueBani === b.overdueBani
        ? a.oldestDue.localeCompare(b.oldestDue)
        : a.overdueBani > b.overdueBani
          ? -1
          : 1,
    );
  return {
    buckets,
    overdueBani: buckets.d1_30 + buckets.d31_60 + buckets.d61_90 + buckets.d90_plus,
    overdueClients: clients.length,
    byDepartment,
    clients,
  };
}
