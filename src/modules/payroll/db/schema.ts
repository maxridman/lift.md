import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { daterange } from "@/platform/db/columns";

import { LINE_KINDS, MONTH_STATUSES, type Payee, WITHHOLDING_SUBKINDS } from "../engine/model";

/**
 * Postgres schema owned by the payroll module (docs/DATABASE.md section 8,
 * ADR-061). Salaries are personal data: only `lift_app` reaches this schema
 * (no `lift_readonly`, no `v_public_*` view) and every service needs an
 * explicit `payroll.*` grant. Cross-schema FKs, exclusion constraints, grants
 * and guard triggers are in the hand-written part of migration 0051. Rows are
 * never deleted, except computed lines of a draft month on regeneration.
 */
export const payrollSchema = pgSchema("payroll");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const bani = (name: string) => bigint(name, { mode: "bigint" });

export const employee = payrollSchema.table(
  "employee",
  {
    id: uuid().primaryKey(),
    /** The staff login, when the employee has one. */
    userId: uuid("user_id"),
    name: text().notNull(),
    position: text(),
    iban: text(),
    employedFrom: date("employed_from", { mode: "string" }).notNull(),
    /** Last day employed, inclusive; null while employed. */
    employedTo: date("employed_to", { mode: "string" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("employee_name_ck", sql`length(trim(${t.name})) BETWEEN 1 AND 200`),
    check("employee_position_ck", sql`${t.position} IS NULL OR length(${t.position}) <= 120`),
    check("employee_iban_ck", sql`${t.iban} IS NULL OR ${t.iban} ~ '^MD[0-9]{2}[A-Z0-9]{20}$'`),
    check(
      "employee_range_ck",
      sql`${t.employedTo} IS NULL OR ${t.employedTo} >= ${t.employedFrom}`,
    ),
    check("employee_version_ck", sql`${t.version} >= 1`),
    unique("employee_user_unique").on(t.userId),
  ],
);

/** Monthly gross per employee, dated `[from, to)`; no two overlap for one employee. */
export const baseSalary = payrollSchema.table(
  "base_salary",
  {
    id: uuid().primaryKey(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employee.id),
    amountBani: bani("amount_bani").notNull(),
    effective: daterange().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("base_salary_amount_ck", sql`${t.amountBani} > 0 AND ${t.amountBani} < 100000000000`),
    check(
      "base_salary_range_ck",
      sql`NOT isempty(${t.effective}) AND NOT lower_inf(${t.effective})`,
    ),
  ],
);

/** Company-wide amount paid per credited installation, dated `[from, to)`, no overlap. */
export const bonusRate = payrollSchema.table(
  "bonus_rate",
  {
    id: uuid().primaryKey(),
    amountBani: bani("amount_bani").notNull(),
    effective: daterange().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("bonus_rate_amount_ck", sql`${t.amountBani} >= 0 AND ${t.amountBani} < 100000000000`),
    check(
      "bonus_rate_range_ck",
      sql`NOT isempty(${t.effective}) AND NOT lower_inf(${t.effective})`,
    ),
  ],
);

export const payrollMonth = payrollSchema.table(
  "payroll_month",
  {
    month: date({ mode: "string" }).primaryKey(),
    status: text().notNull().default("draft"),
    /** Hash of the inputs of the last generation (engine version included). */
    inputsHash: text("inputs_hash"),
    generatedBy: uuid("generated_by"),
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    paidBy: uuid("paid_by"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /**
     * Who is paid, as approved: name and IBAN per employee, frozen at approval
     * so a later edit of an employee can't redirect an approved month's export.
     * Null while the month is a draft.
     */
    payees: jsonb().$type<Payee[]>(),
    reopenCount: integer("reopen_count").notNull().default(0),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("payroll_month_month_ck", sql`extract(day FROM ${t.month}) = 1`),
    check("payroll_month_status_ck", sql.raw(`status IN (${list(MONTH_STATUSES)})`)),
    check(
      "payroll_month_generated_ck",
      sql`(${t.generatedAt} IS NULL) = (${t.generatedBy} IS NULL) AND (${t.generatedAt} IS NULL) = (${t.inputsHash} IS NULL)`,
    ),
    check(
      "payroll_month_approved_ck",
      sql`(${t.status} IN ('approved','paid')) = (${t.approvedAt} IS NOT NULL AND ${t.approvedBy} IS NOT NULL) AND (${t.status} = 'draft' OR ${t.generatedAt} IS NOT NULL)`,
    ),
    check(
      "payroll_month_paid_ck",
      sql`(${t.status} = 'paid') = (${t.paidAt} IS NOT NULL AND ${t.paidBy} IS NOT NULL)`,
    ),
    check("payroll_month_payees_ck", sql`(${t.status} = 'draft') = (${t.payees} IS NULL)`),
    check("payroll_month_counts_ck", sql`${t.reopenCount} >= 0 AND ${t.version} >= 1`),
  ],
);

/**
 * An employee credited for a completed installation project in a month (the
 * accountant credits; suggestions come from the installation-stage assignees).
 * Once per project and employee.
 */
export const installationCredit = payrollSchema.table(
  "installation_credit",
  {
    id: uuid().primaryKey(),
    month: date({ mode: "string" })
      .notNull()
      .references(() => payrollMonth.month),
    projectId: uuid("project_id").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employee.id),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("installation_credit_project_employee_unique").on(t.projectId, t.employeeId),
    index("installation_credit_month_idx").on(t.month),
  ],
);

export const payrollLine = payrollSchema.table(
  "payroll_line",
  {
    id: uuid().primaryKey(),
    month: date({ mode: "string" })
      .notNull()
      .references(() => payrollMonth.month),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employee.id),
    kind: text().notNull(),
    subkind: text(),
    amountBani: bani("amount_bani").notNull(),
    /** Leave days, for the record (amounts are entered, never derived from days). */
    days: numeric({ precision: 4, scale: 1 }),
    /** Installations behind a bonus line. */
    quantity: integer(),
    note: text(),
    computed: boolean().notNull().default(false),
    voidedBy: uuid("voided_by"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("payroll_line_kind_ck", sql.raw(`kind IN (${list(LINE_KINDS)})`)),
    check(
      "payroll_line_subkind_ck",
      sql.raw(
        `(kind = 'withholding') = (subkind IS NOT NULL) AND (subkind IS NULL OR subkind IN (${list(WITHHOLDING_SUBKINDS)}))`,
      ),
    ),
    check("payroll_line_amount_ck", sql`${t.amountBani} > 0 AND ${t.amountBani} < 100000000000`),
    check("payroll_line_computed_ck", sql`${t.computed} = (${t.kind} IN ('base','bonus'))`),
    check(
      "payroll_line_days_ck",
      sql`(${t.days} IS NULL OR (${t.kind} = 'leave' AND ${t.days} > 0 AND ${t.days} <= 31))`,
    ),
    check(
      "payroll_line_quantity_ck",
      sql`(${t.kind} = 'bonus') = (${t.quantity} IS NOT NULL) AND (${t.quantity} IS NULL OR ${t.quantity} > 0)`,
    ),
    check("payroll_line_note_ck", sql`${t.note} IS NULL OR length(${t.note}) <= 500`),
    check(
      "payroll_line_void_ck",
      sql`(${t.voidedAt} IS NULL) = (${t.voidedBy} IS NULL) AND (${t.voidedAt} IS NULL) = (${t.voidReason} IS NULL) AND NOT (${t.computed} AND ${t.voidedAt} IS NOT NULL)`,
    ),
    check(
      "payroll_line_void_reason_ck",
      sql`${t.voidReason} IS NULL OR length(${t.voidReason}) BETWEEN 3 AND 500`,
    ),
    index("payroll_line_month_employee_idx").on(t.month, t.employeeId),
  ],
);
