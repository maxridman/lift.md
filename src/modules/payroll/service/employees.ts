import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type DatedAmountRow,
  type EmployeeRow,
  endBonusRate,
  endSalary,
  insertBonusRate,
  insertEmployee,
  insertSalary,
  lockPayrollInputs,
  selectBonusRates,
  selectEmployee,
  selectEmployees,
  selectLastFrozenMonth,
  selectSalaries,
  updateEmployeeRow,
} from "../db/payroll";
import { nextMonth } from "../engine/compute";
import {
  createEmployeeSchema,
  employeeIdSchema,
  listEmployeesSchema,
  setBaseSalarySchema,
  setBonusRateSchema,
  updateEmployeeSchema,
} from "../schemas";

/**
 * Employees, their dated base salaries and the company's bonus rate per
 * installation (ADR-061). Everything needs an explicit payroll.* grant.
 * Audit rows carry ids, dates and which fields changed: never names,
 * amounts or IBANs.
 */
export const READ = "payroll.read" as const;
export const WRITE = "payroll.write" as const;

export interface Deps {
  now?: () => Date;
}
export const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export interface Employee extends EmployeeRow {
  salaries: { amountBani: bigint; from: string; to: string | null }[];
}

export type DatedAmount = Omit<DatedAmountRow, "employeeId">;

const AUDITED_FIELDS = [
  "name",
  "position",
  "iban",
  "userId",
  "employedFrom",
  "employedTo",
] as const;

function mapEmployeeConflicts(error: unknown): never {
  const pg = postgresError(error);
  if (pg?.code === "23505" && pg.constraint === "employee_user_unique") {
    throw new Conflict("employee_user_taken", [{ path: "userId", code: "employee_user_taken" }]);
  }
  if (pg?.code === "23503" && pg.constraint === "employee_user_id_fk") {
    throw new Conflict("unknown_user", [{ path: "userId", code: "unknown_user" }]);
  }
  throw error;
}

export async function listEmployees(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listEmployeesSchema> = {},
): Promise<Employee[]> {
  authorize(ctx, READ);
  const data = listEmployeesSchema.parse(input);
  const [rows, salaries] = await Promise.all([selectEmployees(db, data), selectSalaries(db)]);
  return rows.map((row) => ({
    ...row,
    salaries: salaries
      .filter((s) => s.employeeId === row.id)
      .map(({ amountBani, from, to }) => ({ amountBani, from, to })),
  }));
}

export async function createEmployee(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createEmployeeSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = createEmployeeSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const id = newId();
  const at = clock(deps);
  await db
    .transaction(async (tx) => {
      await lockPayrollInputs(tx);
      await insertEmployee(tx, {
        id,
        ...data,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      });
      await recordAudit(tx, ctx, {
        action: "payroll.employee.create",
        entityType: "payroll_employee",
        entityId: id,
        before: null,
        after: {
          employedFrom: data.employedFrom,
          employedTo: data.employedTo,
          linkedUser: data.userId !== null,
          hasIban: data.iban !== null,
        },
      });
    })
    .catch(mapEmployeeConflicts);
  return { id };
}

export async function updateEmployee(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateEmployeeSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { id, version, ...data } = updateEmployeeSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  await db
    .transaction(async (tx) => {
      await lockPayrollInputs(tx);
      const old = await selectEmployee(tx, id, { lock: true });
      if (!old) throw new NotFound();
      if (old.version !== version) throw new Conflict("stale_employee");
      if (old.archivedAt) throw new Conflict("employee_archived");
      const changed = AUDITED_FIELDS.filter((k) => data[k] !== old[k]);
      if (changed.length === 0) return;
      await updateEmployeeRow(tx, id, { ...data, updatedBy: by, updatedAt: at });
      await recordAudit(tx, ctx, {
        action: "payroll.employee.update",
        entityType: "payroll_employee",
        entityId: id,
        before: { employedFrom: old.employedFrom, employedTo: old.employedTo },
        after: { changed, employedFrom: data.employedFrom, employedTo: data.employedTo },
      });
    })
    .catch(mapEmployeeConflicts);
}

export async function archiveEmployee(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof employeeIdSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { id } = employeeIdSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    await lockPayrollInputs(tx);
    const old = await selectEmployee(tx, id, { lock: true });
    if (!old) throw new NotFound();
    if (old.archivedAt) throw new Conflict("already_archived");
    await updateEmployeeRow(tx, id, { archivedAt: at, updatedBy: by, updatedAt: at });
    await recordAudit(tx, ctx, {
      action: "payroll.employee.archive",
      entityType: "payroll_employee",
      entityId: id,
      before: { archivedAt: null },
      after: { archivedAt: at.toISOString() },
    });
  });
}

/**
 * The first day a dated amount may start: after the last approved or paid
 * month, whose result must stay reproducible.
 */
async function assertOpenFrom(tx: Tx, from: string): Promise<void> {
  const frozen = await selectLastFrozenMonth(tx);
  if (frozen && from < nextMonth(frozen)) {
    throw new Conflict("payroll_month_frozen", [{ path: "from", code: "payroll_month_frozen" }]);
  }
}

/**
 * Appends a dated amount: it must start after every existing one; the one
 * still running (or running past `from`) ends before it.
 */
async function appendDated(
  existing: readonly DatedAmountRow[],
  from: string,
  end: (row: DatedAmountRow) => Promise<void>,
): Promise<void> {
  if (existing.some((row) => row.from >= from)) {
    throw new Conflict("amount_not_latest", [{ path: "from", code: "amount_not_latest" }]);
  }
  for (const row of existing) {
    if (row.to === null || row.to > from) await end(row);
  }
}

export async function setBaseSalary(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setBaseSalarySchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const data = setBaseSalarySchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await db.transaction(async (tx) => {
    await lockPayrollInputs(tx);
    const person = await selectEmployee(tx, data.employeeId, { lock: true });
    if (!person) throw new NotFound();
    if (person.archivedAt) throw new Conflict("employee_archived");
    await assertOpenFrom(tx, data.from);
    const existing = await selectSalaries(tx, data.employeeId);
    await appendDated(existing, data.from, (row) => endSalary(tx, row.id, row.from, data.from));
    await insertSalary(tx, { id: newId(), ...data, by });
    await recordAudit(tx, ctx, {
      action: "payroll.salary.set",
      entityType: "payroll_employee",
      entityId: data.employeeId,
      before: null,
      after: { from: data.from },
    });
  });
}

export async function listBonusRates(db: DbExecutor, ctx: ActorContext): Promise<DatedAmount[]> {
  authorize(ctx, READ);
  return (await selectBonusRates(db)).map(({ id, amountBani, from, to }) => ({
    id,
    amountBani,
    from,
    to,
  }));
}

export async function setBonusRate(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setBonusRateSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const data = setBonusRateSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const id = newId();
  await db.transaction(async (tx) => {
    await lockPayrollInputs(tx);
    await assertOpenFrom(tx, data.from);
    const existing = await selectBonusRates(tx);
    await appendDated(existing, data.from, (row) => endBonusRate(tx, row.id, row.from, data.from));
    await insertBonusRate(tx, { id, ...data, by });
    await recordAudit(tx, ctx, {
      action: "payroll.bonus_rate.set",
      entityType: "payroll_bonus_rate",
      entityId: id,
      before: null,
      after: { from: data.from },
    });
  });
}
