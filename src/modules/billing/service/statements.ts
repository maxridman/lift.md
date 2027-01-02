import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { monthsBetween, previousMonth, todayInChisinau } from "@/platform/dates";
import { NotFound } from "@/platform/problem";

import {
  selectLines,
  selectPeriodSummaries,
  selectReviewRows,
  selectStatement,
  selectVersions,
  type StatementReviewRow,
  selectStatementSummaries,
} from "../db/statements";
import { generatePeriodSchema } from "../schemas";

/**
 * Read models for the billing screens (M2 phase 7). All need `billing.read`;
 * names of clients and contracts come from the register in the page.
 */
const READ = "billing.read" as const;

type GeneratedPeriod = Awaited<ReturnType<typeof selectPeriodSummaries>>[number];
/** A month's billing state; `not_generated` when no statement was ever generated for it. */
export type PeriodSummary = Omit<GeneratedPeriod, "status"> & {
  status: GeneratedPeriod["status"] | "not_generated";
};
export type { StatementReviewRow };

const MONTHS_LISTED = 36;

/**
 * The last three years of months, newest first. Every month from the first
 * one billed (or the month just ended) up to the current month is listed,
 * so a month never generated shows as `not_generated` (CRM revision 2 PR F).
 */
export async function listPeriods(
  db: DbExecutor,
  ctx: ActorContext,
  deps: { now?: () => Date } = {},
): Promise<PeriodSummary[]> {
  authorize(ctx, READ);
  const rows = await selectPeriodSummaries(db, MONTHS_LISTED);
  const current = todayInChisinau((deps.now ?? (() => new Date()))()).slice(0, 7);
  const oldest = rows.at(-1)?.month;
  const from = oldest && oldest < previousMonth(current) ? oldest : previousMonth(current);
  const known = new Map(rows.map((r) => [r.month, r]));
  const months = new Set([...monthsBetween(from, current), ...known.keys()]);
  return [...months]
    .sort()
    .reverse()
    .slice(0, MONTHS_LISTED)
    .map((month): PeriodSummary => {
      const row = known.get(month);
      // Opened for a milestone statement, or all its drafts were deleted (ADR-104).
      if (row) return row.generatedAt === null ? { ...row, status: "not_generated" } : row;
      return {
        month,
        status: "not_generated",
        generatedAt: null,
        closedAt: null,
        statements: 0,
        drafts: 0,
        live: 0,
        sent: 0,
        flagged: 0,
        totalBani: 0n,
      };
    });
}

/** Every statement of a month with its current version, for the review table. */
export async function listMonthStatements(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof generatePeriodSchema>,
): Promise<StatementReviewRow[]> {
  authorize(ctx, READ);
  const { month } = generatePeriodSchema.parse(input);
  return selectReviewRows(db, `${month}-01`);
}

export interface StatementLineView {
  id: string;
  lineNo: number;
  kind: string;
  /** The manual charge behind a manual line (to remove it), or the contract unit of a fee line. */
  sourceId: string | null;
  elevatorId: string | null;
  elevatorCode: string | null;
  description: string;
  quantity: string;
  unit: string;
  unitPriceBani: bigint;
  netBani: bigint;
  vatTreatment: string | null;
  vatRateBp: number;
  vatBani: bigint;
  totalBani: bigint;
  idleDays: number | null;
  billableDays: number | null;
  daysInMonth: number | null;
  /** The contract's monthly fee behind a fee line. */
  monthlyFeeBani: bigint | null;
  /** A quarter's fee month by month (ADR-113), else null. */
  months: { month: string; billableDays: number; daysInMonth: number; netBani: bigint }[] | null;
  /** The computed amount, when the line's amount was set by hand (ADR-104). */
  computedBani: bigint | null;
}

/** A statement with its versions and the lines of the current one. */
export async function getStatement(
  db: DbExecutor,
  ctx: ActorContext,
  input: { statementId: string },
) {
  authorize(ctx, READ);
  const parsed = z.object({ statementId: z.uuid() }).safeParse(input);
  if (!parsed.success) throw new NotFound();
  const statement = await selectStatement(db, parsed.data.statementId);
  if (!statement) throw new NotFound();
  const versions = await selectVersions(db, statement.id);
  const current =
    versions.find((v) => v.status === "draft") ??
    // A split act shows what it billed, not a correction that was dropped.
    (statement.splitAt ? versions.find((v) => v.status === "superseded") : undefined) ??
    versions.find((v) => !["superseded", "cancelled"].includes(v.status)) ??
    versions[0];
  if (!current) throw new NotFound();
  const snapshot = current.snapshot as {
    contract?: { number?: string };
    periodFrom?: string;
    units?: {
      elevatorId: string;
      elevatorCode: string;
      building?: { id: string; address: string };
    }[];
  };
  const codes = new Map((snapshot.units ?? []).map((u) => [u.elevatorId, u.elevatorCode]));
  const lines: StatementLineView[] = (await selectLines(db, current.id)).map((l) => {
    const calc = l.calculation as {
      idleDays?: number;
      billableDays?: number;
      daysInMonth?: number;
      monthlyFeeBani?: string;
      months?: { month: string; billableDays: number; daysInMonth: number; netBani: string }[];
      override?: { computedBani: string };
    };
    const fee = l.kind === "service_fee";
    return {
      id: l.id,
      lineNo: l.lineNo,
      kind: l.kind,
      sourceId: l.sourceId,
      elevatorId: l.elevatorId,
      elevatorCode: l.elevatorId ? (codes.get(l.elevatorId) ?? null) : null,
      description: l.description,
      quantity: l.quantity,
      unit: l.unit,
      unitPriceBani: l.unitPriceBani,
      netBani: l.netBani,
      vatTreatment: l.vatTreatment,
      vatRateBp: l.vatRateBp,
      vatBani: l.vatBani,
      totalBani: l.totalBani,
      idleDays: fee ? (calc.idleDays ?? 0) : null,
      billableDays: fee ? (calc.billableDays ?? null) : null,
      daysInMonth: fee ? (calc.daysInMonth ?? null) : null,
      monthlyFeeBani: fee && calc.monthlyFeeBani ? BigInt(calc.monthlyFeeBani) : null,
      months:
        calc.months?.map((m) => ({
          month: m.month,
          billableDays: m.billableDays,
          daysInMonth: m.daysInMonth,
          netBani: BigInt(m.netBani),
        })) ?? null,
      computedBani: fee && calc.override ? BigInt(calc.override.computedBani) : null,
    };
  });
  return {
    id: statement.id,
    contractId: statement.contractId,
    clientId: statement.clientId,
    /** The address it bills (ADR-115); null for a whole contract's act or a milestone. */
    address: statement.buildingId ? (snapshot.units?.[0]?.building?.address ?? null) : null,
    /** An act for several addresses, from before acts were made per address. */
    severalAddresses:
      statement.buildingId === null &&
      new Set((snapshot.units ?? []).map((u) => u.building?.id)).size > 1,
    /** It was split into one act per address: no debt any more, its number stays used. */
    replacedByAddress: statement.splitAt !== null,
    /** The sales milestone it bills (source `milestone`, M8), else null. */
    milestoneId: statement.milestoneId,
    month: statement.periodMonth.slice(0, 7),
    /** Covers the calendar quarter that ends with `month` (ADR-113). */
    quarterly: snapshot.periodFrom !== undefined,
    number: statement.number,
    needsRegeneration: statement.needsRegeneration,
    inputsStale: statement.inputsStale,
    contractNumber: snapshot.contract?.number ?? null,
    current: {
      id: current.id,
      versionNo: current.versionNo,
      status: current.status,
      netBani: current.netBani,
      vatBani: current.vatBani,
      totalBani: current.totalBani,
      warnings: current.warnings as { code: string; ref: string }[],
      issueDate: current.issueDate,
      dueDate: current.dueDate,
      pdfFileId: current.pdfFileId,
    },
    versions: versions.map((v) => ({
      id: v.id,
      versionNo: v.versionNo,
      status: v.status,
      totalBani: v.totalBani,
      correctionReason: v.correctionReason,
      approvedAt: v.approvedAt?.toISOString() ?? null,
      updatedAt: v.updatedAt.toISOString(),
    })),
    lines,
  };
}

export type StatementDetail = Awaited<ReturnType<typeof getStatement>>;

/** Number, total and payment status of the given statements, for other modules' lists (M8). */
export async function describeStatements(
  db: DbExecutor,
  ctx: ActorContext,
  input: { ids: readonly string[] },
) {
  authorize(ctx, READ);
  const ids = z.array(z.uuid()).max(2000).parse(input.ids);
  return selectStatementSummaries(db, [...new Set(ids)]);
}

/**
 * What is paid against these statements, by id, for projects' prepayment gate
 * through src/composition (ADR-080). Not a service: no actor; the project
 * service that asks has authorized its own caller.
 */
export async function statementPaidAmounts(
  db: DbExecutor,
  ids: readonly string[],
): Promise<Map<string, bigint>> {
  const unique = [...new Set(z.array(z.uuid()).max(200).parse(ids))];
  const rows = await selectStatementSummaries(db, unique);
  return new Map(rows.map((r) => [r.id, BigInt(r.paidBani)]));
}
