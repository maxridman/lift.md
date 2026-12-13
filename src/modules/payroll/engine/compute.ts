import { canonicalJson, compare, sha256Hex } from "@/platform/calc/canonical";
import {
  type DateRange,
  dayNumber,
  intersect,
  type IsoDate,
  length,
  span,
} from "@/platform/calc/days";
import { roundDiv } from "@/platform/money/arith";

import type { LineKind, WithholdingSubkind } from "./model";

/**
 * The payroll engine (ADR-061, M8): pure, no I/O, no clock. One month at a
 * time:
 * - base: each dated monthly salary × days employed under it ÷ days in the
 *   month, rounded half up per salary period (calendar days, last day of
 *   employment included);
 * - bonus: credited installations × the bonus rate the service picked;
 * - gross = base + bonus + leave + additions − deductions; net = gross −
 *   withholdings. No tax rates: withholdings are entered by hand.
 * A negative net blocks approval; a missing salary, bonus rate or IBAN is a
 * warning.
 */
export const PAYROLL_ENGINE_VERSION = "payroll-engine@1" as const;

export interface SalaryInput {
  amountBani: bigint;
  from: IsoDate;
  /** Exclusive; null while it lasts. */
  to: IsoDate | null;
}

export interface EmployeeInput {
  id: string;
  employedFrom: IsoDate;
  /** Last day employed, inclusive. */
  employedTo: IsoDate | null;
  iban: string | null;
  salaries: readonly SalaryInput[];
  /** Installations credited to the employee in the month. */
  credits: number;
}

export type ManualKind = Exclude<LineKind, "base" | "bonus">;

export interface ManualLineInput {
  id: string;
  employeeId: string;
  kind: ManualKind;
  subkind?: WithholdingSubkind;
  amountBani: bigint;
}

export interface PayrollInput {
  /** First day of the month. */
  month: IsoDate;
  /** Per credited installation; null when no rate covers the month. */
  bonusRateBani: bigint | null;
  employees: readonly EmployeeInput[];
  /** Live (not voided) manual lines of the month. */
  manualLines: readonly ManualLineInput[];
}

export type PayrollWarning = "NO_BASE_SALARY" | "NO_BONUS_RATE" | "NEGATIVE_NET" | "NO_IBAN";

export interface ComputedLine {
  employeeId: string;
  kind: "base" | "bonus";
  amountBani: bigint;
  quantity?: number;
}

export interface EmployeeResult {
  employeeId: string;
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

export interface PayrollResult {
  engineVersion: typeof PAYROLL_ENGINE_VERSION;
  inputsHash: string;
  lines: ComputedLine[];
  employees: EmployeeResult[];
  /** True when the month can't be approved (a negative net). */
  blocking: boolean;
}

const FIRST_DAY = /^[0-9]{4}-[0-9]{2}-01$/;

/** First day of the following month. */
export function nextMonth(month: IsoDate): IsoDate {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

export function computePayroll(input: PayrollInput): PayrollResult {
  if (!FIRST_DAY.test(input.month)) throw new RangeError(`bad payroll month ${input.month}`);
  const monthRange: DateRange = { from: input.month, to: nextMonth(input.month) };
  const month = span(monthRange);
  const monthDays = BigInt(length(month));
  const known = new Set(input.employees.map((e) => e.id));
  for (const line of input.manualLines) {
    if (!known.has(line.employeeId)) throw new RangeError(`line ${line.id} has no employee`);
    if (line.amountBani <= 0n) throw new RangeError(`line ${line.id} needs a positive amount`);
  }

  const lines: ComputedLine[] = [];
  /** Employees in the month, with their generation warnings. */
  const computed = new Map<string, PayrollWarning[]>();
  const sorted = [...input.employees].sort((a, b) => compare(a.id, b.id));
  for (const person of sorted) {
    const employed = intersect(month, {
      start: dayNumber(person.employedFrom),
      end: person.employedTo === null ? Number.POSITIVE_INFINITY : dayNumber(person.employedTo) + 1,
    });
    const own = input.manualLines.filter((l) => l.employeeId === person.id);
    if (!employed && own.length === 0) continue;

    const warnings: PayrollWarning[] = [];
    let baseBani = 0n;
    if (employed) {
      for (const salary of person.salaries) {
        const paid = intersect(employed, span({ from: salary.from, to: salary.to }));
        if (paid) baseBani += roundDiv(salary.amountBani * BigInt(length(paid)), monthDays);
      }
      if (baseBani === 0n) warnings.push("NO_BASE_SALARY");
    }
    let bonusBani = 0n;
    if (person.credits > 0) {
      if (input.bonusRateBani === null) warnings.push("NO_BONUS_RATE");
      else bonusBani = input.bonusRateBani * BigInt(person.credits);
    }
    if (baseBani > 0n) lines.push({ employeeId: person.id, kind: "base", amountBani: baseBani });
    if (bonusBani > 0n) {
      lines.push({
        employeeId: person.id,
        kind: "bonus",
        amountBani: bonusBani,
        quantity: person.credits,
      });
    }

    computed.set(person.id, warnings);
  }

  const employees = summarize(
    sorted.filter((p) => computed.has(p.id)).map((p) => ({ id: p.id, iban: p.iban })),
    [...lines, ...input.manualLines],
    computed,
  );

  return {
    engineVersion: PAYROLL_ENGINE_VERSION,
    inputsHash: payrollInputsHash(input),
    lines,
    employees,
    blocking: employees.some((e) => e.warnings.includes("NEGATIVE_NET")),
  };
}

/**
 * Hash of everything the computed lines depend on (month, bonus rate,
 * employees with their salaries and credits), engine version included.
 * Manual lines are left out: adding one doesn't make the generation stale.
 */
export function payrollInputsHash(input: PayrollInput): string {
  const { month, bonusRateBani, employees } = input;
  return sha256Hex(
    canonicalJson({ engine: PAYROLL_ENGINE_VERSION, month, bonusRateBani, employees }),
  );
}

export interface LineAmount {
  employeeId: string;
  kind: LineKind;
  amountBani: bigint;
}

/**
 * Totals per employee from a month's lines (computed and live manual ones),
 * in the given order: the one rule for gross and net, used on generation and
 * when a stored month is shown, approved or exported.
 */
export function summarize(
  people: readonly { id: string; iban: string | null }[],
  lines: readonly LineAmount[],
  warnings: ReadonlyMap<string, readonly PayrollWarning[]> = new Map(),
): EmployeeResult[] {
  return people.map((person) => {
    const own = lines.filter((l) => l.employeeId === person.id);
    const sum = (kind: LineKind) =>
      own.filter((l) => l.kind === kind).reduce((total, l) => total + l.amountBani, 0n);
    const baseBani = sum("base");
    const bonusBani = sum("bonus");
    const leaveBani = sum("leave");
    const additionsBani = sum("addition");
    const deductionsBani = sum("deduction");
    const withholdingsBani = sum("withholding");
    const grossBani = baseBani + bonusBani + leaveBani + additionsBani - deductionsBani;
    const netBani = grossBani - withholdingsBani;
    const flags = [...(warnings.get(person.id) ?? [])];
    if (netBani < 0n) flags.push("NEGATIVE_NET");
    if (netBani > 0n && person.iban === null) flags.push("NO_IBAN");
    return {
      employeeId: person.id,
      baseBani,
      bonusBani,
      leaveBani,
      additionsBani,
      deductionsBani,
      grossBani,
      withholdingsBani,
      netBani,
      warnings: flags,
    };
  });
}
