import type { PayrollWarning } from "../engine/compute";
import type { LineKind, MonthStatus, WithholdingSubkind } from "../engine/model";

/*
 * What the payroll screens get from the server pages (M8 phase 7): plain,
 * serializable shapes, amounts in bani. Plain helpers only, so server
 * pages may import this file.
 */

/** A payroll month in the list. */
export interface PayrollMonthListItem {
  /** "YYYY-MM". */
  month: string;
  status: MonthStatus;
  generatedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  reopenCount: number;
}

/** One employee's totals in a month, as approved once the month is approved. */
export interface PayrollEmployeeRow {
  employeeId: string;
  name: string;
  iban: string | null;
  baseBani: bigint;
  bonusBani: bigint;
  leaveBani: bigint;
  additionsBani: bigint;
  deductionsBani: bigint;
  grossBani: bigint;
  withholdingsBani: bigint;
  netBani: bigint;
  warnings: PayrollWarning[];
}

export interface PayrollLineRow {
  id: string;
  employeeId: string;
  employeeName: string;
  kind: LineKind;
  subkind: WithholdingSubkind | null;
  amountBani: bigint;
  /** Leave days (manual leave) or credited installations (bonus). */
  days: string | null;
  quantity: number | null;
  note: string | null;
  computed: boolean;
  voided: boolean;
  voidReason: string | null;
}

export interface PayrollCreditRow {
  id: string;
  projectId: string;
  employeeId: string;
  employeeName: string;
}

/** An installation completed in the month, with whom to credit. */
export interface InstallationSuggestionRow {
  projectId: string;
  number: string;
  title: string;
  completedAt: string;
  suggested: { id: string; name: string }[];
  creditedIds: string[];
}

export interface PayrollMonthScreenView {
  /** "YYYY-MM". */
  month: string;
  /** Null until the month is first calculated or given a line. */
  status: MonthStatus | null;
  version: number | null;
  generatedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  stale: boolean;
  blocking: boolean;
  totals: { grossBani: bigint; withholdingsBani: bigint; netBani: bigint };
  employees: PayrollEmployeeRow[];
  lines: PayrollLineRow[];
  credits: PayrollCreditRow[];
}

/** An employee in the employees list. */
export interface EmployeeView {
  id: string;
  version: number;
  name: string;
  position: string | null;
  iban: string | null;
  userId: string | null;
  employedFrom: string;
  employedTo: string | null;
  archived: boolean;
  /** The salary in force today or the latest one, if any. */
  salary: { amountBani: bigint; from: string } | null;
}

export interface BonusRateView {
  id: string;
  amountBani: bigint;
  from: string;
  /** Exclusive; null while it lasts. */
  to: string | null;
}

/** "MD24 AG00 0225 ..." for reading; stored without spaces. */
export function groupIban(iban: string): string {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}

/** The salary in force on `today`, else the latest one to start. */
export function currentSalary(
  salaries: readonly { amountBani: bigint; from: string; to: string | null }[],
  today: string,
): { amountBani: bigint; from: string } | null {
  const now = salaries.find((s) => s.from <= today && (s.to === null || s.to > today));
  const pick = now ?? [...salaries].sort((a, b) => b.from.localeCompare(a.from))[0];
  return pick ? { amountBani: pick.amountBani, from: pick.from } : null;
}
