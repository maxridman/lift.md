import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { updateContractSchema } from "../schemas";
import { type ObjectStorage, readStoredFile, storeFile } from "@/modules/documents";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";
import {
  checkZipArchive,
  readWorkbook,
  SpreadsheetLimitError,
  WORKBOOK_ZIP_LIMITS,
  writeWorkbook,
} from "@/platform/spreadsheet";

import {
  insertBatch,
  lockImports,
  replaceRows,
  selectBatch,
  selectBatchPage,
  IMPORT_ROW_SORTS,
  selectRowPage,
  selectRows,
  transitionBatch,
  updateBatch,
} from "../db/import";
import {
  type Action,
  type Existing,
  type InputRow,
  planImport,
  type PlannedRow,
  summarize,
} from "../engine/import-plan";
import {
  mapSheetHeader,
  matchSheet,
  type RowError,
  rowRecord,
  SHEET_ORDER,
  TEMPLATE,
  type SheetKey,
} from "../engine/import-template";
import {
  createBuilding,
  createElevator,
  setBuildingType,
  updateBuilding,
  updateElevator,
} from "./buildings";
import { createClient, updateClient } from "./clients";
import { actingUserId, type Deps, nowOf } from "./common";
import {
  attachElevatorToContract,
  createContract,
  setMonthlyFee,
  updateContract,
} from "./contracts";
import { loadExisting } from "./import-existing";
import { placeImportedPin } from "./locations";

/**
 * Register XLSX import (M1 phase 10, docs/API.md "Imports"). Upload stores
 * the file and queues a dry run; the worker parses and plans it without
 * touching the register; a commit, on request, re-plans inside one
 * transaction against the register as it is then and applies every row
 * through the register's own services (so each change is checked,
 * authorized and audited like a change made in the app). Any error, then or
 * at commit, means nothing is written.
 */
const IMPORT = "register.import" satisfies PermissionCode;
export const IMPORT_REQUESTED = "register.import.requested.v1";
export const IMPORT_COMMIT_REQUESTED = "register.import.commit_requested.v1";
export const VALIDATE_SUBSCRIBER = "register.import.validate";
export const COMMIT_SUBSCRIBER = "register.import.commit";

export const IMPORT_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  /** Data rows per sheet. */
  maxRows: 5_000,
  maxColumns: 60,
} as const;

const batchIdSchema = z.object({ batchId: z.uuid() });

export async function startRegisterImport(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: { originalName: string; bytes: Uint8Array },
  deps: Deps = {},
): Promise<{ batchId: string }> {
  authorize(ctx, IMPORT);
  const by = actingUserId(ctx, IMPORT);
  const stored = await storeFile(
    db,
    ctx,
    storage,
    {
      ownerModule: "register",
      permission: IMPORT,
      originalName: input.originalName,
      bytes: input.bytes,
      allowedTypes: ["xlsx"],
      maxBytes: IMPORT_LIMITS.maxBytes,
    },
    deps,
  );
  const batchId = newId();
  await db.transaction(async (tx) => {
    await insertBatch(tx, {
      id: batchId,
      fileId: stored.fileId,
      status: "queued",
      createdAt: nowOf(deps),
      createdBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.import.upload",
      entityType: "import_batch",
      entityId: batchId,
      after: { fileId: stored.fileId, sha256: stored.sha256, sizeBytes: stored.sizeBytes },
    });
    await emit(tx, ctx, {
      type: IMPORT_REQUESTED,
      aggregateType: "import_batch",
      aggregateId: batchId,
      payload: { batchId },
    });
  });
  return { batchId };
}

type ReadResult =
  | { ok: true; rows: InputRow[]; headerErrors: (InputRow & { errors: RowError[] })[] }
  | { ok: false; failureCode: "file_unreadable" | "too_many_rows" | "no_known_sheets" };

async function readRows(bytes: Uint8Array): Promise<ReadResult> {
  const rows: InputRow[] = [];
  const headerErrors: (InputRow & { errors: RowError[] })[] = [];
  const found = new Set<SheetKey>();
  // Checked at upload too; checked again here because this loads the whole workbook in memory.
  if (!checkZipArchive(bytes, WORKBOOK_ZIP_LIMITS).ok)
    return { ok: false, failureCode: "file_unreadable" };
  try {
    for await (const stream of readWorkbook(bytes, {
      maxRows: IMPORT_LIMITS.maxRows + 1,
      maxColumns: IMPORT_LIMITS.maxColumns,
    })) {
      const sheet = matchSheet(stream.name);
      if (!sheet || found.has(sheet)) {
        for await (const _row of stream.rows) void _row; // drain: the file is read front to back
        continue;
      }
      found.add(sheet);
      let header: ReturnType<typeof mapSheetHeader> | null = null;
      for await (const row of stream.rows) {
        if (!header) {
          header = mapSheetHeader(sheet, row.cells);
          if (header.errors.length) {
            headerErrors.push({ sheet, rowNo: row.number, raw: {}, errors: header.errors });
          }
          continue;
        }
        if (header.errors.length) continue;
        const raw = rowRecord(header.columns, row.cells);
        if (Object.keys(raw).length > 0) rows.push({ sheet, rowNo: row.number, raw });
      }
    }
  } catch (error) {
    if (error instanceof SpreadsheetLimitError) return { ok: false, failureCode: "too_many_rows" };
    return { ok: false, failureCode: "file_unreadable" };
  }
  if (found.size === 0) return { ok: false, failureCode: "no_known_sheets" };
  return { ok: true, rows, headerErrors };
}

const ENTITY: Record<SheetKey, string> = {
  clients: "client",
  buildings: "building",
  elevators: "elevator",
  contracts: "contract",
  units: "contract_unit",
};

function rowsToStore(
  batchId: string,
  planned: readonly PlannedRow[],
  headerErrors: readonly (InputRow & { errors: RowError[] })[] = [],
  created: ReadonlyMap<PlannedRow, string> | null = null,
) {
  // Once committed the cell values live in the register; the row keeps only its outcome.
  const committed = created !== null;
  return [
    ...headerErrors.map((h) => ({
      batchId,
      sheet: h.sheet,
      rowNo: h.rowNo,
      raw: {},
      externalRef: null,
      outcome: "error",
      errors: h.errors,
      entityType: null,
      entityId: null,
    })),
    ...planned.map((p) => {
      const entityId = created?.get(p) ?? p.entityId;
      return {
        batchId,
        sheet: p.sheet,
        rowNo: p.rowNo,
        raw: committed ? {} : p.raw,
        externalRef: p.key?.slice(0, 200) ?? null,
        outcome: p.outcome,
        errors: p.errors,
        entityType: entityId ? ENTITY[p.sheet] : null,
        entityId,
      };
    }),
  ];
}

/** rowCount counts data rows only; errorCount also counts header rows with errors. */
function counts(planned: readonly PlannedRow[], headerErrors: number) {
  const rowErrors = planned.filter((p) => p.outcome === "error").length;
  return {
    rowCount: planned.length,
    okCount: planned.length - rowErrors,
    errorCount: rowErrors + headerErrors,
  };
}

/**
 * Worker: the dry run. Reads the stored file, plans every row and records
 * the outcomes; writes nothing to the register. Safe to repeat.
 */
export async function validateRegisterImport(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof batchIdSchema>,
  deps: Deps = {},
): Promise<"validated" | "failed" | "skipped"> {
  authorize(ctx, IMPORT);
  const { batchId } = batchIdSchema.parse(input);
  const batch = await selectBatch(db, batchId);
  if (!batch) throw new NotFound();
  if (batch.status !== "queued" && batch.status !== "parsing") return "skipped";
  // A retry finds it in parsing; another worker that got here first wins.
  if (!(await transitionBatch(db, batchId, batch.status, { status: "parsing" }))) return "skipped";

  const file = await readStoredFile(db, ctx, storage, {
    fileId: batch.fileId,
    ownerModule: "register",
    permission: IMPORT,
    maxBytes: IMPORT_LIMITS.maxBytes,
  });
  const read = await readRows(file.bytes);
  if (!read.ok) {
    await db.transaction(async (tx) => {
      await transitionBatch(tx, batchId, "parsing", {
        status: "failed",
        failureCode: read.failureCode,
        finishedAt: nowOf(deps),
      });
    });
    return "failed";
  }
  const planned = planImport(read.rows, await loadExisting(db, read.rows));
  await db.transaction(async (tx) => {
    await replaceRows(tx, batchId, rowsToStore(batchId, planned, read.headerErrors));
    await transitionBatch(tx, batchId, "parsing", {
      status: "validated",
      ...counts(planned, read.headerErrors.length),
      summary: summarize(planned),
      failureCode: null,
      finishedAt: nowOf(deps),
    });
  });
  return "validated";
}

/** Asks the worker to commit a clean dry run; refused while any row has an error. */
export async function requestImportCommit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof batchIdSchema>,
): Promise<void> {
  authorize(ctx, IMPORT);
  const { batchId } = batchIdSchema.parse(input);
  const by = actingUserId(ctx, IMPORT);
  await db.transaction(async (tx) => {
    const batch = await selectBatch(tx, batchId, true);
    if (!batch) throw new NotFound();
    if (batch.status !== "validated") throw new Conflict("import_not_ready");
    if ((batch.errorCount ?? 0) > 0) throw new Conflict("import_has_errors");
    await updateBatch(tx, batchId, {
      status: "committing",
      committedBy: by,
      failureCode: null,
    });
    await recordAudit(tx, ctx, {
      action: "register.import.commit_request",
      entityType: "import_batch",
      entityId: batchId,
      after: { summary: batch.summary as Record<string, Record<string, number>> },
    });
    await emit(tx, ctx, {
      type: IMPORT_COMMIT_REQUESTED,
      aggregateType: "import_batch",
      aggregateId: batchId,
      payload: { batchId, userId: by },
    });
  });
}

class PlanChanged extends Error {
  constructor(readonly planned: PlannedRow[]) {
    super("the register changed since the dry run");
  }
}

const IMPORT_REASON = "Import din Excel";

async function apply(
  tx: Db,
  ctx: ActorContext,
  plan: PlannedRow[],
  existing: Existing,
  batchId: string,
  deps: Deps,
) {
  // Parents may live only in the register (a file of buildings for existing clients).
  const fromRegister = (m: Map<string, { id: string }>) =>
    new Map([...m].map(([ref, row]) => [ref, row.id]));
  const ids = {
    clients: fromRegister(existing.clients),
    buildings: fromRegister(existing.buildings),
    elevators: fromRegister(existing.elevators),
    contracts: fromRegister(existing.contracts),
  };
  const created = new Map<PlannedRow, string>();
  for (const row of plan) {
    if (row.key && row.entityId && row.sheet !== "units") ids[row.sheet].set(row.key, row.entityId);
  }
  const idOf = (sheet: keyof typeof ids, ref: string) => {
    const id = ids[sheet].get(ref);
    if (!id) throw new Error(`import: ${sheet} ${ref} was not resolved`);
    return id;
  };
  const reason = `${IMPORT_REASON} ${batchId}`;
  const ordered = [...plan].sort(
    (a, b) => SHEET_ORDER.indexOf(a.sheet) - SHEET_ORDER.indexOf(b.sheet) || a.rowNo - b.rowNo,
  );
  for (const row of ordered) {
    const action: Action | null = row.action;
    if (!action) continue;
    let id: string | undefined;
    switch (action.sheet) {
      case "clients":
        if (action.op === "create") id = (await createClient(tx, ctx, action.value, deps)).id;
        else await updateClient(tx, ctx, { clientId: action.id, ...action.value }, deps);
        break;
      case "buildings": {
        const { clientRef, type, pin, ...fields } = action.value;
        if (action.op === "create") {
          id = (
            await createBuilding(
              tx,
              ctx,
              { clientId: idOf("clients", clientRef), type, ...fields },
              deps,
            )
          ).id;
        } else {
          if (action.changed.some((f) => f !== "type" && f !== "pin")) {
            await updateBuilding(tx, ctx, { buildingId: action.id, ...fields }, deps);
          }
          if (action.changed.includes("type")) {
            await setBuildingType(tx, ctx, { buildingId: action.id, type, reason }, deps);
          }
        }
        if (pin) {
          const buildingId = action.op === "create" ? id! : action.id;
          await placeImportedPin(tx, ctx, buildingId, pin, deps);
        }
        break;
      }
      case "elevators": {
        const { buildingRef, externalRef, ...fields } = action.value;
        if (action.op === "create") {
          id = (
            await createElevator(
              tx,
              ctx,
              { buildingId: idOf("buildings", buildingRef), externalRef, ...fields },
              deps,
            )
          ).id;
        } else {
          await updateElevator(
            tx,
            ctx,
            {
              elevatorId: action.id,
              status: action.status === "decommissioned" ? "decommissioned" : "active",
              ...fields,
            },
            deps,
          );
        }
        break;
      }
      case "contracts": {
        const v = action.value;
        if (action.op === "create") {
          id = (
            await createContract(
              tx,
              ctx,
              {
                clientId: idOf("clients", v.clientRef),
                kind: v.kind,
                number: v.number,
                signedOn: v.signedOn,
                validFrom: v.validFrom,
                validUntil: v.validUntil,
                paymentTermsDays: v.paymentTermsDays,
                idleFeePolicy: v.idleFeePolicy ?? "pro_rata_calendar_days",
              },
              deps,
            )
          ).id;
        } else {
          // The stored policy and its parameters go back through updateContract's own schema.
          const input = {
            contractId: action.id,
            number: v.number,
            signedOn: v.signedOn,
            paymentTermsDays: v.paymentTermsDays,
            ...(action.keepPolicy
              ? {
                  idleFeePolicy: action.keepPolicy.policy,
                  idleFeeParams: action.keepPolicy.params,
                }
              : { idleFeePolicy: v.idleFeePolicy ?? "pro_rata_calendar_days" }),
          } as z.input<typeof updateContractSchema>;
          await updateContract(tx, ctx, input, deps);
        }
        break;
      }
      case "units": {
        const v = action.value;
        let unitId: string;
        if (action.op === "create") {
          unitId = (
            await attachElevatorToContract(
              tx,
              ctx,
              {
                contractId: idOf("contracts", v.contractNumber),
                elevatorId: idOf("elevators", v.elevatorRef),
                coverageFrom: v.coverageFrom,
                coverageUntil: v.coverageUntil,
              },
              deps,
            )
          ).id;
          id = unitId;
        } else unitId = action.id;
        if (v.monthlyFeeBani !== null) {
          await setMonthlyFee(
            tx,
            ctx,
            { contractUnitId: unitId, fromMonth: v.feeFromMonth, monthlyFeeBani: v.monthlyFeeBani },
            deps,
          );
        }
        break;
      }
    }
    if (id) {
      created.set(row, id);
      if (row.key && row.sheet !== "units") ids[row.sheet].set(row.key, id);
    }
  }
  return created;
}

/**
 * Worker, on the requesting user's behalf (their permissions as they are
 * now): re-plans against the register inside one transaction and applies
 * it. If the register changed so that a row now fails, nothing is written
 * and the batch goes back to `validated` with the new errors.
 */
export async function commitRegisterImport(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof batchIdSchema>,
  deps: Deps = {},
): Promise<"committed" | "changed" | "skipped"> {
  authorize(ctx, IMPORT);
  const { batchId } = batchIdSchema.parse(input);
  try {
    return await db.transaction(async (tx) => {
      await lockImports(tx);
      const batch = await selectBatch(tx, batchId, true);
      if (!batch) throw new NotFound();
      if (batch.status !== "committing") return "skipped" as const;
      const stored = await selectRows(tx, batchId);
      const rows: InputRow[] = stored.map((r) => ({
        sheet: r.sheet as SheetKey,
        rowNo: r.rowNo,
        raw: r.raw as Record<string, string>,
      }));
      const existing = await loadExisting(tx, rows);
      const planned = planImport(rows, existing);
      if (planned.some((p) => p.outcome === "error")) throw new PlanChanged(planned);
      // Services take a Db; inside this transaction each opens a savepoint.
      const created = await apply(tx as unknown as Db, ctx, planned, existing, batchId, deps);
      await replaceRows(tx, batchId, rowsToStore(batchId, planned, [], created));
      const summary = summarize(planned);
      const now = nowOf(deps);
      await updateBatch(tx, batchId, { status: "committed", summary, committedAt: now });
      await recordAudit(tx, ctx, {
        action: "register.import.commit",
        entityType: "import_batch",
        entityId: batchId,
        after: { summary },
      });
      return "committed" as const;
    });
  } catch (error) {
    if (!(error instanceof PlanChanged)) throw error;
    await db.transaction(async (tx) => {
      await replaceRows(tx, batchId, rowsToStore(batchId, error.planned));
      await transitionBatch(tx, batchId, "committing", {
        status: "validated",
        ...counts(error.planned, 0),
        summary: summarize(error.planned),
        failureCode: "changed_since_validation",
      });
    });
    return "changed";
  }
}

/**
 * Worker: a commit that can't succeed (the user lost a permission or was
 * deactivated, or the last retry failed) goes back to `validated` with the
 * reason, so it can be committed again once fixed. Nothing was written.
 */
export async function failImportCommit(
  db: DbExecutor,
  ctx: ActorContext,
  batchId: string,
  failureCode: string,
): Promise<void> {
  authorize(ctx, IMPORT);
  await transitionBatch(db, batchId, "committing", {
    status: "validated",
    failureCode: failureCode.slice(0, 60),
  });
}

/** Worker: the last retry of a dry run failed; the batch stops polling as failed. */
export async function failImportValidation(
  db: DbExecutor,
  ctx: ActorContext,
  batchId: string,
): Promise<void> {
  authorize(ctx, IMPORT);
  for (const from of ["queued", "parsing"]) {
    await transitionBatch(db, batchId, from, { status: "failed", failureCode: "validate_failed" });
  }
}

// ---------- queries ----------

export interface ImportBatchView {
  id: string;
  status: string;
  rowCount: number | null;
  okCount: number | null;
  errorCount: number | null;
  summary: Record<string, Record<string, number>>;
  failureCode: string | null;
  createdAt: Date;
  createdBy: string;
  finishedAt: Date | null;
  committedAt: Date | null;
}

function view(b: NonNullable<Awaited<ReturnType<typeof selectBatch>>>): ImportBatchView {
  return {
    id: b.id,
    status: b.status,
    rowCount: b.rowCount,
    okCount: b.okCount,
    errorCount: b.errorCount,
    summary: b.summary as ImportBatchView["summary"],
    failureCode: b.failureCode,
    createdAt: b.createdAt,
    createdBy: b.createdBy,
    finishedAt: b.finishedAt,
    committedAt: b.committedAt,
  };
}

export async function getImportBatch(db: Db, ctx: ActorContext, batchId: string) {
  authorize(ctx, IMPORT);
  if (!z.uuid().safeParse(batchId).success) throw new NotFound();
  const batch = await selectBatch(db, batchId);
  if (!batch) throw new NotFound();
  return view(batch);
}

export async function listImportBatches(db: Db, ctx: ActorContext): Promise<ImportBatchView[]> {
  authorize(ctx, IMPORT);
  return (await selectBatchPage(db, 20)).map(view);
}

export const listImportRowsSchema = z.object({
  batchId: z.uuid(),
  onlyErrors: z.boolean().default(true),
  /** Left out: the file's own order. */
  sort: z.object({ by: z.enum(IMPORT_ROW_SORTS), desc: z.boolean() }).optional(),
  /** `sheet:row` of the last row, or with `sort` the number of rows before the page. */
  cursor: z
    .string()
    .regex(/^([1-5]:)?[0-9]{1,7}$/)
    .nullable()
    .default(null),
  limit: z.number().int().min(1).max(200).default(100),
});

export async function listImportRows(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listImportRowsSchema>,
) {
  authorize(ctx, IMPORT);
  const q = listImportRowsSchema.parse(input);
  if (!(await selectBatch(db, q.batchId))) throw new NotFound();
  // A cursor of the other order (an edited link) starts again from the first page.
  const [rank, rowNo] = q.cursor?.includes(":") ? q.cursor.split(":").map(Number) : [];
  const after = !q.sort && rank !== undefined && rowNo !== undefined ? { rank, rowNo } : null;
  const offset = q.sort && q.cursor && !q.cursor.includes(":") ? Number(q.cursor) : 0;
  const rows = await selectRowPage(db, q.batchId, {
    onlyErrors: q.onlyErrors,
    after,
    sort: q.sort,
    offset,
    limit: q.limit + 1,
  });
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  const next = () => (q.sort ? String(offset + q.limit) : `${last!.rank}:${last!.rowNo}`);
  return {
    items: page.map((r) => ({
      sheet: r.sheet as SheetKey,
      rowNo: r.rowNo,
      key: r.externalRef,
      outcome: r.outcome,
      errors: r.errors as RowError[],
    })),
    nextCursor: rows.length > q.limit && last ? next() : null,
  };
}

/** The original upload, for the person who imports (same permission). */
export async function downloadImportFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  batchId: string,
) {
  authorize(ctx, IMPORT);
  if (!z.uuid().safeParse(batchId).success) throw new NotFound();
  const batch = await selectBatch(db, batchId);
  if (!batch) throw new NotFound();
  return readStoredFile(db, ctx, storage, {
    fileId: batch.fileId,
    ownerModule: "register",
    permission: IMPORT,
    maxBytes: IMPORT_LIMITS.maxBytes,
  });
}

/** The empty template: one sheet per register level, header row only. */
export async function importTemplate(ctx: ActorContext): Promise<Uint8Array> {
  authorize(ctx, IMPORT);
  return writeWorkbook(
    SHEET_ORDER.map((key) => ({
      name: TEMPLATE[key].sheetName,
      header: TEMPLATE[key].columns.map((c) => c.key),
    })),
  );
}
