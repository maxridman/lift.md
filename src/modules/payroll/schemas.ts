import { z } from "zod";

import { baniSchema } from "@/platform/money/schema";

import { WITHHOLDING_SUBKINDS } from "./engine/model";

/** Inputs of the payroll services (ADR-061). Amounts are integer bani. */
const isoDate = z.iso.date().refine((d) => d >= "2020-01-01", "errors.dateTooOld");
export const monthSchema = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])-01$/);
const amount = baniSchema.refine((v) => v > 0n && v < 100_000_000_000n, "errors.amountRange");
const reason = z.string().trim().min(3).max(500);
const iban = z
  .string()
  .trim()
  .transform((v) => v.replaceAll(" ", "").toUpperCase())
  .pipe(z.string().regex(/^MD[0-9]{2}[A-Z0-9]{20}$/));

/** An empty form field ("" from a text box or the "none" option) means no value. */
const empty = z.literal("").transform(() => null);

const employeeFields = {
  name: z.string().trim().min(1).max(200),
  position: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  iban: empty
    .or(iban)
    .nullish()
    .transform((v) => v ?? null),
  userId: empty
    .or(z.uuid())
    .nullish()
    .transform((v) => v ?? null),
  employedFrom: isoDate,
  employedTo: isoDate.nullish().transform((v) => v ?? null),
};

const endAfterStart = {
  check: (e: { employedFrom: string; employedTo: string | null }) =>
    e.employedTo === null || e.employedTo >= e.employedFrom,
  options: { path: ["employedTo"], message: "errors.endBeforeStart" },
};

export const createEmployeeSchema = z
  .object(employeeFields)
  .refine(endAfterStart.check, endAfterStart.options);

export const updateEmployeeSchema = z
  .object({ id: z.uuid(), version: z.number().int().min(1), ...employeeFields })
  .refine(endAfterStart.check, endAfterStart.options);

export const employeeIdSchema = z.object({ id: z.uuid() });

export const listEmployeesSchema = z.object({
  includeArchived: z.boolean().optional(),
});

/** A new monthly gross from a day on; the current one ends the day before. */
export const setBaseSalarySchema = z.object({
  employeeId: z.uuid(),
  amountBani: amount,
  from: isoDate,
});

/** A new amount per credited installation from a day on (0 stops the bonus). */
export const setBonusRateSchema = z.object({
  amountBani: baniSchema.refine((v) => v < 100_000_000_000n, "errors.amountRange"),
  from: isoDate,
});

export const monthRefSchema = z.object({ month: monthSchema });

export const creditSchema = z.object({
  month: monthSchema,
  projectId: z.uuid(),
  employeeId: z.uuid(),
});

export const creditIdSchema = z.object({ id: z.uuid() });

const manualBase = {
  month: monthSchema,
  employeeId: z.uuid(),
  amountBani: amount,
  note: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
};

export const addLineSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("leave"),
    ...manualBase,
    days: z
      .number()
      .positive()
      .max(31)
      .multipleOf(0.5)
      .nullish()
      .transform((v) => v ?? null),
  }),
  z.object({ kind: z.literal("addition"), ...manualBase }),
  z.object({ kind: z.literal("deduction"), ...manualBase }),
  z.object({
    kind: z.literal("withholding"),
    subkind: z.enum(WITHHOLDING_SUBKINDS),
    ...manualBase,
  }),
]);

export const voidLineSchema = z.object({ id: z.uuid(), reason });

/** The version the user saw: two approvals or a stale screen never act twice. */
export const monthStepSchema = z.object({ month: monthSchema, version: z.number().int().min(1) });

export const reopenSchema = monthStepSchema.extend({ reason });
