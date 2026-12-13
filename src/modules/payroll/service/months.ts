import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listCompletedInstallations } from "@/modules/projects";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { lastDayOfMonth } from "@/platform/dates";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type CreditRow,
  deleteComputedLines,
  deleteCredit,
  ensureMonth,
  insertCredit,
  insertLines,
  lockPayrollInputs,
  type PayrollLineRow,
  type PayrollMonthRow,
  selectBonusRates,
  selectCredit,
  selectCredits,
  selectEmployee,
  selectEmployees,
  selectLine,
  selectLines,
  selectMonth,
  selectMonths,
  selectSalaries,
  updateMonthRow,
  voidLineRow,
} from "../db/payroll";
import {
  computePayroll,
  type EmployeeResult,
  type ManualLineInput,
  nextMonth,
  type PayrollInput,
  payrollInputsHash,
  summarize,
} from "../engine/compute";
import type { LineKind, Payee, WithholdingSubkind } from "../engine/model";
import {
  addLineSchema,
  creditIdSchema,
  creditSchema,
  monthRefSchema,
  monthStepSchema,
  reopenSchema,
  voidLineSchema,
} from "../schemas";
import { clock, type Deps, READ, WRITE } from "./employees";

/**
 * Payroll months (ADR-061): generate the computed lines from salaries and
 * credited installations, add and void manual lines, approve, reopen with a
 * reason, mark paid. The database freezes approved and paid months; these
 * services refuse first with readable codes. Audit rows carry ids, kinds and
 * counts, never amounts or names.
 */
const APPROVE = "payroll.approve" as const;

export type PayrollMonth = PayrollMonthRow;
export type PayrollLine = PayrollLineRow;
export type InstallationCredit = CreditRow;

export interface PayrollMonthView {
  month: string;
  /** Null until the month is first generated or given a line. */
  record: PayrollMonthRow | null;
  lines: PayrollLineRow[];
  credits: CreditRow[];
  employees: (EmployeeResult & { name: string; iban: string | null })[];
  totals: { grossBani: bigint; withholdingsBani: bigint; netBani: bigint };
  /** Salaries, credits, the bonus rate or employment changed since generation. */
  stale: boolean;
  /** A negative net: the month can't be approved. */
  blocking: boolean;
}

/** Everything the computed lines of a month depend on, plus its live manual lines. */
async function loadInputs(db: DbExecutor, month: string): Promise<PayrollInput> {
  const first = month;
  const last = lastDayOfMonth(month.slice(0, 7));
  const [people, salaries, rates, credits, lines] = await Promise.all([
    selectEmployees(db, { includeArchived: true }),
    selectSalaries(db),
    selectBonusRates(db),
    selectCredits(db, month),
    selectLines(db, month),
  ]);
  const manualLines: ManualLineInput[] = lines
    .filter((l) => !l.computed && l.voidedAt === null)
    .map((l) => ({
      id: l.id,
      employeeId: l.employeeId,
      kind: l.kind as ManualLineInput["kind"],
      ...(l.subkind ? { subkind: l.subkind as WithholdingSubkind } : {}),
      amountBani: l.amountBani,
    }));
  const withLines = new Set(manualLines.map((l) => l.employeeId));
  const credited = new Map<string, number>();
  for (const c of credits) credited.set(c.employeeId, (credited.get(c.employeeId) ?? 0) + 1);
  // The rate in force on the month's last day (installations completed in it).
  const rate = rates.find((r) => r.from <= last && (r.to === null || r.to > last));
  return {
    month,
    bonusRateBani: rate ? rate.amountBani : null,
    employees: people
      .filter(
        (p) =>
          withLines.has(p.id) ||
          credited.has(p.id) ||
          (p.employedFrom <= last && (p.employedTo === null || p.employedTo >= first)),
      )
      .map((p) => ({
        id: p.id,
        employedFrom: p.employedFrom,
        employedTo: p.employedTo,
        iban: p.iban,
        salaries: salaries
          .filter((s) => s.employeeId === p.id && s.from < nextMonth(month))
          .map(({ amountBani, from, to }) => ({ amountBani, from, to })),
        credits: credited.get(p.id) ?? 0,
      })),
    manualLines,
  };
}

function liveLines(lines: readonly PayrollLineRow[]) {
  return lines
    .filter((l) => l.voidedAt === null)
    .map((l) => ({ employeeId: l.employeeId, kind: l.kind as LineKind, amountBani: l.amountBani }));
}

export async function listPayrollMonths(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<PayrollMonthRow[]> {
  authorize(ctx, READ);
  return selectMonths(db);
}

export async function getPayrollMonth(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof monthRefSchema>,
): Promise<PayrollMonthView> {
  authorize(ctx, READ);
  const { month } = monthRefSchema.parse(input);
  const [record, lines, credits, people, inputs] = await Promise.all([
    selectMonth(db, month),
    selectLines(db, month),
    selectCredits(db, month),
    selectEmployees(db, { includeArchived: true }),
    loadInputs(db, month),
  ]);
  const live = liveLines(lines);
  const ids = new Set(live.map((l) => l.employeeId));
  // An approved or paid month shows who was paid as approved, not as edited since.
  const frozen = new Map((record?.payees ?? []).map((p) => [p.employeeId, p]));
  const involved = people
    .filter((p) => ids.has(p.id))
    .map((p) => frozen.get(p.id) ?? { employeeId: p.id, name: p.name, iban: p.iban });
  const employees = summarize(
    involved.map((p) => ({ id: p.employeeId, iban: p.iban })),
    live,
  ).map((e, i) => ({ ...e, name: involved[i]!.name, iban: involved[i]!.iban }));
  const sum = (key: "grossBani" | "withholdingsBani" | "netBani") =>
    employees.reduce((total, e) => total + e[key], 0n);
  return {
    month,
    record: record ?? null,
    lines,
    credits,
    employees,
    totals: {
      grossBani: sum("grossBani"),
      withholdingsBani: sum("withholdingsBani"),
      netBani: sum("netBani"),
    },
    stale: record?.inputsHash != null && record.inputsHash !== payrollInputsHash(inputs),
    blocking: employees.some((e) => e.netBani < 0n),
  };
}

/** Employed for at least one day of the month. */
function employedIn(
  person: { employedFrom: string; employedTo: string | null },
  month: string,
): boolean {
  const last = lastDayOfMonth(month.slice(0, 7));
  return person.employedFrom <= last && (person.employedTo === null || person.employedTo >= month);
}

/** Locks the month row and checks it is a draft (creating it as one if missing). */
async function draftMonth(tx: Tx, month: string, by: string): Promise<PayrollMonthRow> {
  await ensureMonth(tx, month, by);
  const row = await selectMonth(tx, month, { lock: true });
  if (!row) throw new NotFound();
  if (row.status !== "draft") throw new Conflict("payroll_month_not_draft");
  return row;
}

export async function generatePayroll(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof monthRefSchema>,
  deps: Deps = {},
): Promise<{ lines: number; employees: number; warnings: number }> {
  authorize(ctx, WRITE);
  const { month } = monthRefSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    await lockPayrollInputs(tx);
    await draftMonth(tx, month, by);
    const result = computePayroll(await loadInputs(tx, month));
    const removed = await deleteComputedLines(tx, month);
    await insertLines(
      tx,
      result.lines.map((l) => ({
        id: newId(),
        month,
        employeeId: l.employeeId,
        kind: l.kind,
        amountBani: l.amountBani,
        quantity: l.quantity ?? null,
        computed: true,
        createdBy: by,
        createdAt: at,
      })),
    );
    await updateMonthRow(tx, month, {
      inputsHash: result.inputsHash,
      generatedBy: by,
      generatedAt: at,
    });
    const warnings = result.employees.reduce((n, e) => n + e.warnings.length, 0);
    await recordAudit(tx, ctx, {
      action: "payroll.month.generate",
      entityType: "payroll_month",
      entityId: month,
      before: { computedLines: removed },
      after: {
        computedLines: result.lines.length,
        employees: result.employees.length,
        warnings,
        engine: result.engineVersion,
      },
    });
    return { lines: result.lines.length, employees: result.employees.length, warnings };
  });
}

export async function addPayrollLine(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addLineSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = addLineSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const id = newId();
  await db.transaction(async (tx) => {
    await draftMonth(tx, data.month, by);
    const person = await selectEmployee(tx, data.employeeId);
    if (!person) throw new NotFound();
    await insertLines(tx, [
      {
        id,
        month: data.month,
        employeeId: data.employeeId,
        kind: data.kind,
        subkind: data.kind === "withholding" ? data.subkind : null,
        amountBani: data.amountBani,
        days: data.kind === "leave" && data.days !== null ? String(data.days) : null,
        note: data.note,
        computed: false,
        createdBy: by,
        createdAt: clock(deps),
      },
    ]);
    // A new version: an approval made against what the approver saw is refused.
    await updateMonthRow(tx, data.month, {});
    await recordAudit(tx, ctx, {
      action: "payroll.line.add",
      entityType: "payroll_month",
      entityId: data.month,
      before: null,
      after: {
        lineId: id,
        employeeId: data.employeeId,
        kind: data.kind,
        ...(data.kind === "withholding" ? { subkind: data.subkind } : {}),
      },
    });
  });
  return { id };
}

export async function voidPayrollLine(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof voidLineSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const data = voidLineSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await db.transaction(async (tx) => {
    // The month row first, then the line: the order generation uses.
    const found = await selectLine(tx, data.id);
    if (!found) throw new NotFound();
    await draftMonth(tx, found.month, by);
    const line = await selectLine(tx, data.id, { lock: true });
    if (!line) throw new NotFound();
    if (line.computed) throw new Conflict("computed_line");
    if (line.voidedAt) throw new Conflict("already_voided");
    await voidLineRow(tx, line.id, by, data.reason);
    await updateMonthRow(tx, line.month, {});
    await recordAudit(tx, ctx, {
      action: "payroll.line.void",
      entityType: "payroll_month",
      entityId: line.month,
      reason: data.reason,
      before: { lineId: line.id, kind: line.kind },
      after: { voided: true },
    });
  });
}

export interface InstallationSuggestion {
  projectId: string;
  number: string;
  title: string;
  completedAt: Date;
  /** Employees linked to the installation tasks' assignees. */
  suggestedEmployeeIds: string[];
  creditedEmployeeIds: string[];
}

/**
 * Installations completed in the month, with who to credit: needs
 * payroll.write and projects.read (the project list is the projects module's).
 */
export async function listInstallationSuggestions(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof monthRefSchema>,
): Promise<InstallationSuggestion[]> {
  authorize(ctx, WRITE);
  const { month } = monthRefSchema.parse(input);
  const [installations, people, credits] = await Promise.all([
    listCompletedInstallations(db, ctx, { month }),
    selectEmployees(db, { includeArchived: true }),
    selectCredits(db, month),
  ]);
  const byUser = new Map(people.filter((p) => p.userId).map((p) => [p.userId!, p.id]));
  return installations.map((i) => ({
    projectId: i.projectId,
    number: i.number,
    title: i.title,
    completedAt: i.completedAt,
    suggestedEmployeeIds: i.assigneeIds.flatMap((u) => byUser.get(u) ?? []),
    creditedEmployeeIds: credits
      .filter((c) => c.projectId === i.projectId)
      .map((c) => c.employeeId),
  }));
}

export async function creditInstallation(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof creditSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = creditSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  // The project's installation stage must have been completed in that month.
  const [done] = await listCompletedInstallations(db, ctx, {
    month: data.month,
    projectIds: [data.projectId],
  });
  if (!done) throw new Conflict("installation_not_completed");
  const id = newId();
  await db
    .transaction(async (tx) => {
      await draftMonth(tx, data.month, by);
      const person = await selectEmployee(tx, data.employeeId);
      if (!person) throw new NotFound();
      if (!employedIn(person, data.month)) throw new Conflict("employee_not_employed");
      await insertCredit(tx, { id, ...data, createdBy: by, createdAt: clock(deps) });
      await updateMonthRow(tx, data.month, {});
      await recordAudit(tx, ctx, {
        action: "payroll.credit.add",
        entityType: "payroll_month",
        entityId: data.month,
        before: null,
        after: { creditId: id, projectId: data.projectId, employeeId: data.employeeId },
      });
    })
    .catch((error: unknown) => {
      const pg = postgresError(error);
      if (pg?.code === "23505" && pg.constraint === "installation_credit_project_employee_unique") {
        throw new Conflict("already_credited");
      }
      throw error;
    });
  return { id };
}

export async function removeCredit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof creditIdSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const { id } = creditIdSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  await db.transaction(async (tx) => {
    const found = await selectCredit(tx, id);
    if (!found) throw new NotFound();
    await draftMonth(tx, found.month, by);
    const credit = await selectCredit(tx, id, { lock: true });
    if (!credit) throw new NotFound();
    await deleteCredit(tx, id);
    await updateMonthRow(tx, credit.month, {});
    await recordAudit(tx, ctx, {
      action: "payroll.credit.remove",
      entityType: "payroll_month",
      entityId: credit.month,
      before: { creditId: id, projectId: credit.projectId, employeeId: credit.employeeId },
      after: null,
    });
  });
}

/** Locks the month and checks the version the user saw. */
async function monthAt(tx: Tx, month: string, version: number): Promise<PayrollMonthRow> {
  const row = await selectMonth(tx, month, { lock: true });
  if (!row) throw new NotFound();
  if (row.version !== version) throw new Conflict("stale_payroll_month");
  return row;
}

export async function approvePayroll(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof monthStepSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, APPROVE);
  const data = monthStepSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  await db.transaction(async (tx) => {
    await lockPayrollInputs(tx);
    const row = await monthAt(tx, data.month, data.version);
    if (row.status !== "draft") throw new Conflict("payroll_month_not_draft");
    if (!row.inputsHash) throw new Conflict("payroll_not_generated");
    const inputs = await loadInputs(tx, data.month);
    if (payrollInputsHash(inputs) !== row.inputsHash) throw new Conflict("payroll_stale");
    const [lines, everyone] = await Promise.all([
      selectLines(tx, data.month),
      selectEmployees(tx, { includeArchived: true }),
    ]);
    const live = liveLines(lines);
    const ids = new Set(live.map((l) => l.employeeId));
    const payees: Payee[] = everyone
      .filter((p) => ids.has(p.id))
      .map((p) => ({ employeeId: p.id, name: p.name, iban: p.iban }));
    const totals = summarize(
      payees.map((p) => ({ id: p.employeeId, iban: p.iban })),
      live,
    );
    if (totals.some((e) => e.netBani < 0n)) throw new Conflict("negative_net");
    // The bank sheet needs an account for everyone paid.
    if (totals.some((e) => e.warnings.includes("NO_IBAN"))) throw new Conflict("missing_iban");
    await updateMonthRow(tx, data.month, {
      status: "approved",
      approvedBy: by,
      approvedAt: clock(deps),
      payees,
    });
    await recordAudit(tx, ctx, {
      action: "payroll.month.approve",
      entityType: "payroll_month",
      entityId: data.month,
      before: { status: "draft" },
      after: { status: "approved", employees: totals.length, lines: live.length },
    });
  });
}

export async function reopenPayroll(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reopenSchema>,
): Promise<void> {
  authorize(ctx, APPROVE);
  const data = reopenSchema.parse(input);
  await db.transaction(async (tx) => {
    const row = await monthAt(tx, data.month, data.version);
    if (row.status !== "approved") throw new Conflict("payroll_month_not_approved");
    await updateMonthRow(tx, data.month, {
      status: "draft",
      approvedBy: null,
      approvedAt: null,
      payees: null,
      reopenCount: row.reopenCount + 1,
    });
    await recordAudit(tx, ctx, {
      action: "payroll.month.reopen",
      entityType: "payroll_month",
      entityId: data.month,
      reason: data.reason,
      before: { status: "approved" },
      after: { status: "draft", reopenCount: row.reopenCount + 1 },
    });
  });
}

export async function markPayrollPaid(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof monthStepSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, APPROVE);
  const data = monthStepSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  await db.transaction(async (tx) => {
    const row = await monthAt(tx, data.month, data.version);
    if (row.status !== "approved") throw new Conflict("payroll_month_not_approved");
    await updateMonthRow(tx, data.month, { status: "paid", paidBy: by, paidAt: clock(deps) });
    await recordAudit(tx, ctx, {
      action: "payroll.month.paid",
      entityType: "payroll_month",
      entityId: data.month,
      before: { status: "approved" },
      after: { status: "paid" },
    });
  });
}
