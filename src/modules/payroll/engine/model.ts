/**
 * Payroll vocabulary (ADR-061, M8): month statuses, line kinds and the
 * withholding subkinds. Shared by the schema checks, the engine and the
 * screens. No tax rates live in code: withholdings are entered by hand.
 */
export const MONTH_STATUSES = ["draft", "approved", "paid"] as const;
export type MonthStatus = (typeof MONTH_STATUSES)[number];

/** `base` and `bonus` are computed on generation; the rest are entered by hand. */
export const LINE_KINDS = [
  "base",
  "bonus",
  "leave",
  "addition",
  "deduction",
  "withholding",
] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const COMPUTED_KINDS: readonly LineKind[] = ["base", "bonus"];

export const WITHHOLDING_SUBKINDS = [
  "income_tax",
  "health_insurance",
  "social_insurance",
  "other",
] as const;
export type WithholdingSubkind = (typeof WITHHOLDING_SUBKINDS)[number];

/** An employee as paid in an approved month (frozen at approval). */
export interface Payee {
  employeeId: string;
  name: string;
  iban: string | null;
}
