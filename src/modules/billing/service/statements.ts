import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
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

export type PeriodSummary = Awaited<ReturnType<typeof selectPeriodSummaries>>[number];
export type { StatementReviewRow };

/** The last three years of months, newest first. */
export async function listPeriods(db: DbExecutor, ctx: ActorContext): Promise<PeriodSummary[]> {
  authorize(ctx, READ);
  return selectPeriodSummaries(db, 36);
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
  /** The manual charge behind a manual line (to remove it). */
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
    versions.find((v) => !["superseded", "cancelled"].includes(v.status)) ??
    versions[0];
  if (!current) throw new NotFound();
  const snapshot = current.snapshot as {
    contract?: { number?: string };
    units?: { elevatorId: string; elevatorCode: string }[];
  };
  const codes = new Map((snapshot.units ?? []).map((u) => [u.elevatorId, u.elevatorCode]));
  const lines: StatementLineView[] = (await selectLines(db, current.id)).map((l) => {
    const calc = l.calculation as {
      idleDays?: number;
      billableDays?: number;
      daysInMonth?: number;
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
    };
  });
  return {
    id: statement.id,
    contractId: statement.contractId,
    clientId: statement.clientId,
    /** The sales milestone it bills (source `milestone`, M8), else null. */
    milestoneId: statement.milestoneId,
    month: statement.periodMonth.slice(0, 7),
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
