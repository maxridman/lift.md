import type { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { toDecimalLei } from "@/platform/money";
import { writeWorkbook } from "@/platform/spreadsheet";

import { selectComparisonRows, selectLinesOfVersions, selectVersionsPage } from "../db/reproduce";
import {
  computeStatement,
  ENGINE_VERSION,
  reviveStatementInput,
  type StatementLineDraft,
} from "../engine";
import { billingMonthSchema, reproduceSchema } from "../schemas";

const READ = "billing.read";

export interface ReproduceMismatch {
  versionId: string;
  statementId: string;
  month: string;
  versionNo: number;
  status: string;
  reason: "engine_version" | "engine_error" | "inputs_hash" | "totals" | "lines";
  detail?: string;
}

type StoredLine = Awaited<ReturnType<typeof selectLinesOfVersions>>[number];

/** The fields a line must keep when recomputed, as one comparable string. */
const lineKey = (l: {
  lineNo: number;
  kind: string;
  sourceId: string | null;
  elevatorId: string | null;
  description: string;
  quantity: string;
  unit: string;
  unitPriceBani: bigint;
  netBani: bigint;
  vatRuleId: string | null;
  vatRateBp: number;
  vatBani: bigint;
  totalBani: bigint;
}) =>
  [
    l.lineNo,
    l.kind,
    l.sourceId,
    l.elevatorId,
    l.description,
    l.quantity,
    l.unit,
    l.unitPriceBani,
    l.netBani,
    l.vatRuleId,
    l.vatRateBp,
    l.vatBani,
    l.totalBani,
  ].join("|");

function firstLineDifference(
  stored: readonly StoredLine[],
  computed: readonly StatementLineDraft[],
): string | undefined {
  const n = Math.max(stored.length, computed.length);
  for (let i = 0; i < n; i++) {
    const a = stored[i] ? lineKey(stored[i]!) : "(none)";
    const b = computed[i] ? lineKey(computed[i]!) : "(none)";
    if (a !== b) return `line ${i + 1}: stored ${a} / computed ${b}`;
  }
  return undefined;
}

/**
 * Recomputes every statement version (or one month's) from the input it
 * stored and compares hash, totals and lines with what was saved (M2
 * phase 12, `pnpm billing:reproduce`). Read only. A version made by an
 * engine this build no longer has is reported, not guessed (ADR-003).
 */
export async function reproduceStatements(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reproduceSchema> = {},
  opts: { pageSize?: number } = {},
): Promise<{ checked: number; mismatches: ReproduceMismatch[] }> {
  authorize(ctx, READ);
  const { month } = reproduceSchema.parse(input);
  const limit = opts.pageSize ?? 200;
  const mismatches: ReproduceMismatch[] = [];
  let checked = 0;
  let after: string | undefined;
  for (;;) {
    const page = await selectVersionsPage(db, { month, after, limit });
    if (page.length === 0) break;
    after = page[page.length - 1]!.id;
    const lines = new Map<string, StoredLine[]>();
    for (const l of await selectLinesOfVersions(
      db,
      page.map((v) => v.id),
    )) {
      lines.set(l.statementVersionId, [...(lines.get(l.statementVersionId) ?? []), l]);
    }
    for (const v of page) {
      checked++;
      const base = {
        versionId: v.id,
        statementId: v.statementId,
        month: v.periodMonth.slice(0, 7),
        versionNo: v.versionNo,
        status: v.status,
      };
      const miss = (reason: ReproduceMismatch["reason"], detail?: string) =>
        mismatches.push({ ...base, reason, ...(detail ? { detail } : {}) });
      let result;
      try {
        const engineInput = reviveStatementInput(v.snapshot);
        if (engineInput.engineVersion !== ENGINE_VERSION) {
          miss("engine_version", String(engineInput.engineVersion));
          continue;
        }
        result = computeStatement(engineInput);
      } catch (error) {
        miss("engine_error", error instanceof Error ? error.message : undefined);
        continue;
      }
      if (result.inputsHash !== v.inputsHash.trim()) {
        miss("inputs_hash");
        continue;
      }
      if (
        result.netBani !== v.netBani ||
        result.vatBani !== v.vatBani ||
        result.totalBani !== v.totalBani
      ) {
        miss("totals", `stored ${v.totalBani} / computed ${result.totalBani}`);
        continue;
      }
      const diff = firstLineDifference(lines.get(v.id) ?? [], result.lines);
      if (diff) miss("lines", diff);
    }
    if (page.length < limit) break;
  }
  return { checked, mismatches };
}

/**
 * The month's statements line by line as XLSX (M2 phase 12): what the
 * accountant compares with the hand-made statements during the parallel
 * run. Titles come from the caller in the UI language; client names come
 * from `clientNames` (the register, through the app), blank without access.
 */
export async function exportPeriodComparisonXlsx(
  db: Db,
  ctx: ActorContext,
  input: {
    month: string;
    sheet: string;
    header: readonly string[];
    statuses: Readonly<Record<string, string>>;
    kinds: Readonly<Record<string, string>>;
  },
  clientNames: (ids: string[]) => Promise<ReadonlyMap<string, string>>,
): Promise<Uint8Array> {
  authorize(ctx, "billing.export");
  const month = billingMonthSchema.parse(input.month);
  const rows = await selectComparisonRows(db, month);
  const names = await clientNames([...new Set(rows.map((r) => r.clientId))]);
  const lei = (v: bigint | null) => (v === null ? "" : Number(toDecimalLei(v)));
  return writeWorkbook([
    {
      name: input.sheet,
      header: input.header,
      rows: rows.map((r) => [
        names.get(r.clientId) ?? "",
        r.contractNumber ?? "",
        r.number ?? "",
        input.statuses[r.status] ?? r.status,
        r.versionNo,
        r.elevatorCode ?? "",
        r.address ?? "",
        r.kind ? (input.kinds[r.kind] ?? r.kind) : "",
        r.description ?? "",
        r.billableDays ?? "",
        r.idleDays ?? "",
        r.quantity === null ? "" : Number(r.quantity),
        r.unit ?? "",
        lei(r.unitPriceBani),
        lei(r.netBani),
        r.vatRateBp === null ? "" : r.vatRateBp / 100,
        lei(r.vatBani),
        lei(r.totalBani),
      ]),
    },
  ]);
}
