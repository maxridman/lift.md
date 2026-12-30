import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { describeElevators, listUpsElevators } from "@/modules/register";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import {
  appendLogFiles,
  type HistoryRow,
  insertLogEntry,
  lockLogEntry,
  nextLogFilePosition,
  softDeleteLogEntry,
  insertLogFiles,
  selectBillableIdle,
  selectBillableParts,
  selectElevatorsWithOpenItems,
  selectHistory,
  selectLinkedElevators,
  selectLinkedLogFiles,
  selectLogFiles,
  countMonthOpenItems,
} from "../db/records";
import {
  addServiceLogEntrySchema,
  attachLogFilesSchema,
  billingInputsSchema,
  elevatorHistorySchema,
  removeServiceLogEntrySchema,
} from "../schemas";
import { actingUserId, type Deps, mapConflicts, nowOf } from "./common";
import { LOG_FILES_ATTACHED } from "./transcripts";
import { selectTranscripts } from "../db/transcripts";

/**
 * The service log, the elevator history read model and the billing inputs
 * (docs/DATABASE.md section 4). Log entries bill nothing, so they need no
 * period lock. A visit carries the photos, videos and PDFs its author
 * uploaded for it (direct uploads, ADR-022).
 */
const LOG = "servicing.log.write" satisfies PermissionCode;
const READ = "servicing.read" satisfies PermissionCode;

/** Files on service log entries: what can be uploaded, and who may (documents); m4a and webm are voice notes. */
export const SERVICING_MEDIA: UploadPolicy = {
  ownerModule: "servicing",
  permission: LOG,
  allowedTypes: ["jpg", "png", "webp", "heic", "pdf", "mp4", "mov", "m4a", "webm"],
};

export async function addServiceLogEntry(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof addServiceLogEntrySchema>,
  deps: Pick<Deps, "source" | "now"> & {
    /**
     * Files the caller already handed to servicing in this transaction (a
     * confirmed Telegram report's photos, documents `transferFiles`): they
     * need not be the caller's own uploads, but must be servicing's verified files.
     */
    transferredFileIds?: readonly string[];
  } = {},
): Promise<{ id: string }> {
  authorize(ctx, LOG);
  const data = addServiceLogEntrySchema.parse(input);
  const by = actingUserId(ctx, LOG);
  if (data.kind === "ups_discharge") await assertUpsDischarge(db, ctx, data, nowOf(deps));
  const id = newId();
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      // A linked idle period or part must belong to the same elevator.
      const linked = await selectLinkedElevators(tx, data.idlePeriodId, data.sparePartChargeId);
      if (linked.some((elevatorId) => elevatorId !== data.elevatorId)) {
        throw new Conflict("link_other_elevator");
      }
      await insertLogEntry(tx, {
        id,
        elevatorId: data.elevatorId,
        kind: data.kind,
        occurredAt: new Date(data.occurredAt),
        body: data.body ?? null,
        idlePeriodId: data.idlePeriodId ?? null,
        sparePartChargeId: data.sparePartChargeId ?? null,
        authorId: by,
        ...(deps.source ? { source: deps.source.kind } : {}),
      });
      // Only the author's own, not rejected uploads for servicing (NotFound otherwise).
      await assertAttachable(tx, ctx, { fileIds: data.fileIds }, SERVICING_MEDIA);
      const transferred = [...new Set(deps.transferredFileIds ?? [])].filter(
        (f) => !data.fileIds.includes(f),
      );
      const owned = await describeFiles(
        tx,
        ctx,
        { fileIds: transferred },
        { ownerModule: "servicing", permission: LOG },
      );
      if (owned.length !== transferred.length) throw new NotFound();
      if ((await selectLinkedLogFiles(tx, transferred)).length > 0) {
        throw new Conflict("file_already_linked");
      }
      await insertLogFiles(tx, id, [...data.fileIds, ...transferred]);
      await recordAudit(tx, ctx, {
        action: "servicing.log.add",
        entityType: "service_log_entry",
        entityId: id,
        after: {
          elevatorId: data.elevatorId,
          kind: data.kind,
          occurredAt: data.occurredAt,
          fileIds: data.fileIds,
          ...(transferred.length > 0 ? { transferredFileIds: transferred } : {}),
        },
      });
      if (VISIT_KINDS.has(data.kind)) {
        await emit(tx, ctx, {
          type: VISIT_RECORDED,
          aggregateType: "service_log_entry",
          aggregateId: id,
          payload: {
            entryId: id,
            elevatorId: data.elevatorId,
            authorId: by,
            occurredAt: new Date(data.occurredAt).toISOString(),
          },
        });
      }
      // The worker turns voice notes among the uploads into text (a file
      // handed over from Telegram was transcribed there already).
      if (data.fileIds.length > 0) {
        await emit(tx, ctx, {
          type: LOG_FILES_ATTACHED,
          aggregateType: "service_log_entry",
          aggregateId: id,
          payload: { entryId: id, fileIds: [...data.fileIds] },
        });
      }
    }),
  );
  return { id };
}

/** A UPS discharge moves the next reminder (ADR-118): only on a lift with a UPS, never ahead. */
async function assertUpsDischarge(
  db: DbExecutor,
  ctx: ActorContext,
  data: { elevatorId: string; occurredAt: string },
  now: Date,
): Promise<void> {
  if (new Date(data.occurredAt) > now) {
    throw new ValidationFailed([{ path: "occurredAt", code: "in_future" }]);
  }
  if ((await listUpsElevators(db, ctx, { elevatorId: data.elevatorId })).length > 0) return;
  const [known] = await describeElevators(db, ctx, { ids: [data.elevatorId] });
  throw known ? new Conflict("no_ups") : new NotFound();
}

/**
 * Takes back an entry the Telegram bot wrote at once (bot v2, ADR-091: a
 * technician's note or a visit's extra status goes into the history before the
 * office looks; the office may reject it). Only Telegram entries on the lift
 * named, never a Rescue; the row is kept, marked deleted, and the reason is
 * audited. Answers false when the entry was already gone.
 */
export async function removeServiceLogEntry(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof removeServiceLogEntrySchema>,
  deps: Pick<Deps, "now"> = {},
): Promise<boolean> {
  authorize(ctx, LOG);
  const data = removeServiceLogEntrySchema.parse(input);
  const now = (deps.now ?? (() => new Date()))();
  return db.transaction(async (tx) => {
    const row = await lockLogEntry(tx, data.entryId);
    // Already gone (removed before): nothing to take back.
    if (!row) return false;
    if (row.elevatorId !== data.elevatorId) throw new NotFound();
    // A rescue is recorded for good (CRM revision 2 T1); only notes and visit statuses go back.
    if (row.source !== "telegram" || row.kind === "rescue") {
      throw new Conflict("log_entry_not_removable");
    }
    await softDeleteLogEntry(tx, row.id, now);
    await recordAudit(tx, ctx, {
      action: "servicing.log.remove",
      entityType: "service_log_entry",
      entityId: row.id,
      before: { deletedAt: null },
      after: { deletedAt: now.toISOString(), reason: data.reason },
    });
    return true;
  });
}

/**
 * Adds files handed over to servicing (documents `transferFiles`) to a
 * Telegram entry already in the history (bot v2: the note was written at once,
 * its photos follow when the office confirms it).
 */
export async function attachLogFiles(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof attachLogFilesSchema>,
  deps: { transferredFileIds: readonly string[] },
): Promise<boolean> {
  authorize(ctx, LOG);
  const data = attachLogFilesSchema.parse(input);
  const fileIds = [...new Set(deps.transferredFileIds)];
  return db.transaction(async (tx) => {
    const row = await lockLogEntry(tx, data.entryId);
    // Gone meanwhile: the caller writes a new entry instead.
    if (!row) return false;
    if (row.elevatorId !== data.elevatorId) throw new NotFound();
    if (row.source !== "telegram") throw new Conflict("log_entry_not_telegram");
    if (fileIds.length === 0) return true;
    const owned = await describeFiles(
      tx,
      ctx,
      { fileIds },
      { ownerModule: "servicing", permission: LOG },
    );
    if (owned.length !== fileIds.length) throw new NotFound();
    if ((await selectLinkedLogFiles(tx, fileIds)).length > 0) {
      throw new Conflict("file_already_linked");
    }
    await appendLogFiles(tx, row.id, fileIds, await nextLogFilePosition(tx, row.id));
    await recordAudit(tx, ctx, {
      action: "servicing.log.attach",
      entityType: "service_log_entry",
      entityId: row.id,
      after: { transferredFileIds: fileIds },
    });
    return true;
  });
}

/**
 * A field check was recorded on a lift (CRM revision 2 PR C, ADR-081): the
 * roster marks the author's day for that lift as Visited. Payload
 * `{entryId, elevatorId, authorId, occurredAt}`.
 */
export const VISIT_RECORDED = "servicing.visit.recorded.v1";
/**
 * Log kinds that are a visit on site (a note or a document is not). A UPS
 * discharge alone is not either: it does not complete a planned maintenance.
 */
const VISIT_KINDS: ReadonlySet<string> = new Set([
  "maintenance_visit",
  "repair",
  "inspection",
  "emergency_call",
  "false_call",
  "rescue",
]);

/** A history row; a log entry carries its verified files (pending ones show once checked). */
/** A file of a history item; a voice note carries its text once transcribed. */
export type HistoryFile = FileSummary & { transcript?: string };
export type HistoryItem = HistoryRow & { files: HistoryFile[] };

const CURSOR_AT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The cursor keeps `at` exactly as Postgres printed it (microseconds), so no row is skipped. */
function decodeCursor(cursor: string): { at: string; id: string } {
  const parts = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const [at, id] = parts;
  if (parts.length !== 2 || !at || !id || !CURSOR_AT.test(at) || !UUID.test(id)) {
    throw new ValidationFailed([{ path: "cursor", code: "invalid" }]);
  }
  return { at, id };
}

/** One elevator's history, newest first: log entries, idle periods and parts. */
export async function getElevatorHistory(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof elevatorHistorySchema>,
): Promise<{ items: HistoryItem[]; nextCursor: string | null }> {
  authorize(ctx, READ);
  const data = elevatorHistorySchema.parse(input);
  const after = data.cursor ? decodeCursor(data.cursor) : null;
  const rows = await selectHistory(db, data.elevatorId, data.limit + 1, after);
  const page = rows.slice(0, data.limit);
  const links = await selectLogFiles(
    db,
    page.filter((r) => r.kind === "log").map((r) => r.id),
  );
  const files = new Map(
    (
      await describeFiles(
        db,
        ctx,
        { fileIds: links.map((l) => l.fileId) },
        { ownerModule: "servicing", permission: READ },
      )
    ).map((f) => [f.id, f]),
  );
  const transcripts = new Map(
    (await selectTranscripts(db, [...files.keys()])).flatMap((t) =>
      t.text ? [[t.fileId, t.text] as const] : [],
    ),
  );
  const items: HistoryItem[] = page.map((row) => ({
    ...row,
    files: links.flatMap((l) => {
      const found = l.entryId === row.id ? files.get(l.fileId) : undefined;
      if (!found) return [];
      const transcript = transcripts.get(found.id);
      return [transcript ? { ...found, transcript } : found];
    }),
  }));
  const last = items.at(-1);
  const nextCursor =
    rows.length > data.limit && last
      ? Buffer.from(`${last.at}|${last.id}`, "utf8").toString("base64url")
      : null;
  return { items, nextCursor };
}

/**
 * What billing needs for one month (phase 6): confirmed, fee-affecting idle
 * periods overlapping it and approved billable parts billed in it, with
 * their prices, so it needs billing's generate permission. Pass a
 * transaction for one consistent snapshot of both.
 */
export async function getBillingInputs(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof billingInputsSchema>,
) {
  authorize(ctx, "billing.statement.generate");
  const data = billingInputsSchema.parse(input);
  const start = `${data.month}-01`;
  const next = new Date(`${start}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = next.toISOString().slice(0, 10);
  const idlePeriods = await selectBillableIdle(db, data.elevatorIds, start, end);
  const parts = await selectBillableParts(db, data.elevatorIds, start, end);
  return { idlePeriods, parts };
}

/**
 * Which of the elevators still have a stop to decide or a part to decide or
 * price in the months `fromMonth` to `toMonth` (a statement over a quarter).
 */
export async function getElevatorsWithOpenItems(
  db: DbExecutor,
  ctx: ActorContext,
  input: { elevatorIds: readonly string[]; fromMonth: string; toMonth: string },
): Promise<string[]> {
  authorize(ctx, "billing.read");
  const month = billingInputsSchema.shape.month;
  const { elevatorIds, fromMonth, toMonth } = z
    .object({ elevatorIds: z.array(z.uuid()).max(20_000), fromMonth: month, toMonth: month })
    .parse(input);
  const next = new Date(`${toMonth}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return selectElevatorsWithOpenItems(
    db,
    [...new Set(elevatorIds)],
    `${fromMonth}-01`,
    next.toISOString().slice(0, 10),
  );
}

/** Counts for billing's month checklist (no prices, no names): `billing.read`. */
export async function getMonthOpenItems(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
): Promise<{
  reportedIdle: number;
  openEndedIdle: number;
  requestedParts: number;
  unpricedParts: number;
}> {
  authorize(ctx, "billing.read");
  const { month } = billingInputsSchema.pick({ month: true }).parse(input);
  const start = `${month}-01`;
  const next = new Date(`${start}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return countMonthOpenItems(db, start, next.toISOString().slice(0, 10));
}
