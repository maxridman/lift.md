import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import {
  baseSalary,
  bonusRate,
  employee,
  installationCredit,
  payrollLine,
  payrollMonth,
} from "./schema";

/** Data access for payroll (ADR-061). Only this folder touches the payroll schema. */

export type EmployeeRow = typeof employee.$inferSelect;
export type PayrollMonthRow = typeof payrollMonth.$inferSelect;
export type PayrollLineRow = typeof payrollLine.$inferSelect;
export type CreditRow = typeof installationCredit.$inferSelect;

export interface DatedAmountRow {
  id: string;
  employeeId: string | null;
  amountBani: bigint;
  from: string;
  /** Exclusive; null while it lasts. */
  to: string | null;
}

// Employees ------------------------------------------------------------------

export async function selectEmployees(
  db: DbExecutor,
  options: { includeArchived?: boolean } = {},
): Promise<EmployeeRow[]> {
  return db
    .select()
    .from(employee)
    .where(options.includeArchived ? undefined : isNull(employee.archivedAt))
    .orderBy(asc(employee.name), asc(employee.id));
}

export async function selectEmployee(
  db: DbExecutor,
  id: string,
  options: { lock?: boolean } = {},
): Promise<EmployeeRow | undefined> {
  const query = db.select().from(employee).where(eq(employee.id, id));
  const [row] = await (options.lock ? query.for("update") : query);
  return row;
}

export async function insertEmployee(tx: Tx, row: typeof employee.$inferInsert): Promise<void> {
  await tx.insert(employee).values(row);
}

export async function updateEmployeeRow(
  tx: Tx,
  id: string,
  set: Partial<typeof employee.$inferInsert>,
): Promise<void> {
  await tx
    .update(employee)
    .set({ ...set, version: sql`${employee.version} + 1` })
    .where(eq(employee.id, id));
}

// Salaries and bonus rates -----------------------------------------------------

const salaryColumns = {
  id: baseSalary.id,
  employeeId: baseSalary.employeeId,
  amountBani: baseSalary.amountBani,
  from: sql<string>`lower(${baseSalary.effective})::text`,
  to: sql<string | null>`upper(${baseSalary.effective})::text`,
};

export async function selectSalaries(
  db: DbExecutor,
  employeeId?: string,
): Promise<DatedAmountRow[]> {
  return db
    .select(salaryColumns)
    .from(baseSalary)
    .where(employeeId ? eq(baseSalary.employeeId, employeeId) : undefined)
    .orderBy(asc(baseSalary.employeeId), asc(sql`lower(${baseSalary.effective})`));
}

export async function insertSalary(
  tx: Tx,
  row: { id: string; employeeId: string; amountBani: bigint; from: string; by: string },
): Promise<void> {
  await tx.insert(baseSalary).values({
    id: row.id,
    employeeId: row.employeeId,
    amountBani: row.amountBani,
    effective: `[${row.from},)`,
    createdBy: row.by,
  });
}

/** Ends a dated amount before `to` (the trigger allows ending earlier only). */
export async function endSalary(tx: Tx, id: string, from: string, to: string): Promise<void> {
  await tx
    .update(baseSalary)
    .set({ effective: `[${from},${to})` })
    .where(eq(baseSalary.id, id));
}

export async function selectBonusRates(db: DbExecutor): Promise<DatedAmountRow[]> {
  const rows = await db
    .select({
      id: bonusRate.id,
      amountBani: bonusRate.amountBani,
      from: sql<string>`lower(${bonusRate.effective})::text`,
      to: sql<string | null>`upper(${bonusRate.effective})::text`,
    })
    .from(bonusRate)
    .orderBy(desc(sql`lower(${bonusRate.effective})`));
  return rows.map((r) => ({ ...r, employeeId: null }));
}

export async function insertBonusRate(
  tx: Tx,
  row: { id: string; amountBani: bigint; from: string; by: string },
): Promise<void> {
  await tx.insert(bonusRate).values({
    id: row.id,
    amountBani: row.amountBani,
    effective: `[${row.from},)`,
    createdBy: row.by,
  });
}

export async function endBonusRate(tx: Tx, id: string, from: string, to: string): Promise<void> {
  await tx
    .update(bonusRate)
    .set({ effective: `[${from},${to})` })
    .where(eq(bonusRate.id, id));
}

/**
 * Serializes payroll writes that read other months (dated amounts against
 * approvals, generation against new salaries): one transaction-scoped key.
 */
export async function lockPayrollInputs(tx: Tx): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('payroll.inputs'))`);
}

// Months ---------------------------------------------------------------------

export async function selectMonths(db: DbExecutor): Promise<PayrollMonthRow[]> {
  return db.select().from(payrollMonth).orderBy(desc(payrollMonth.month));
}

export async function selectMonth(
  db: DbExecutor,
  month: string,
  options: { lock?: boolean } = {},
): Promise<PayrollMonthRow | undefined> {
  const query = db.select().from(payrollMonth).where(eq(payrollMonth.month, month));
  const [row] = await (options.lock ? query.for("update") : query);
  return row;
}

/** Creates the month as a draft if it doesn't exist yet. */
export async function ensureMonth(tx: Tx, month: string, by: string): Promise<void> {
  await tx.insert(payrollMonth).values({ month, createdBy: by }).onConflictDoNothing();
}

export async function updateMonthRow(
  tx: Tx,
  month: string,
  set: Partial<typeof payrollMonth.$inferInsert>,
): Promise<void> {
  await tx
    .update(payrollMonth)
    .set({ ...set, version: sql`${payrollMonth.version} + 1` })
    .where(eq(payrollMonth.month, month));
}

/** The latest month that is approved or paid, if any. */
export async function selectLastFrozenMonth(db: DbExecutor): Promise<string | undefined> {
  const [row] = await db
    .select({ month: payrollMonth.month })
    .from(payrollMonth)
    .where(ne(payrollMonth.status, "draft"))
    .orderBy(desc(payrollMonth.month))
    .limit(1);
  return row?.month;
}

// Lines ----------------------------------------------------------------------

export async function selectLines(db: DbExecutor, month: string): Promise<PayrollLineRow[]> {
  return db
    .select()
    .from(payrollLine)
    .where(eq(payrollLine.month, month))
    .orderBy(asc(payrollLine.employeeId), asc(payrollLine.createdAt), asc(payrollLine.id));
}

/** Lock only after the month row: generation locks the month, then its lines. */
export async function selectLine(
  tx: Tx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<PayrollLineRow | undefined> {
  const query = tx.select().from(payrollLine).where(eq(payrollLine.id, id));
  const [row] = options.lock ? await query.for("update") : await query;
  return row;
}

export async function insertLines(
  tx: Tx,
  rows: (typeof payrollLine.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await tx.insert(payrollLine).values(rows);
}

export async function deleteComputedLines(tx: Tx, month: string): Promise<number> {
  const deleted = await tx
    .delete(payrollLine)
    .where(and(eq(payrollLine.month, month), eq(payrollLine.computed, true)))
    .returning({ id: payrollLine.id });
  return deleted.length;
}

export async function voidLineRow(tx: Tx, id: string, by: string, reason: string): Promise<void> {
  // voided_at is set by the trigger to the database's time.
  await tx
    .update(payrollLine)
    .set({ voidedBy: by, voidedAt: sql`now()`, voidReason: reason })
    .where(eq(payrollLine.id, id));
}

// Installation credits ---------------------------------------------------------

export async function selectCredits(db: DbExecutor, month: string): Promise<CreditRow[]> {
  return db
    .select()
    .from(installationCredit)
    .where(eq(installationCredit.month, month))
    .orderBy(asc(installationCredit.createdAt), asc(installationCredit.id));
}

/** Lock only after the month row (same order as generation). */
export async function selectCredit(
  tx: Tx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<CreditRow | undefined> {
  const query = tx.select().from(installationCredit).where(eq(installationCredit.id, id));
  const [row] = options.lock ? await query.for("update") : await query;
  return row;
}

export async function insertCredit(
  tx: Tx,
  row: typeof installationCredit.$inferInsert,
): Promise<void> {
  await tx.insert(installationCredit).values(row);
}

export async function deleteCredit(tx: Tx, id: string): Promise<void> {
  await tx.delete(installationCredit).where(eq(installationCredit.id, id));
}
