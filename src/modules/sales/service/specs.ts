import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";
import { newId } from "@/platform/ids";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import { type OpportunityRow, selectOpportunity } from "../db/opportunities";
import {
  deleteElevatorSpec,
  type ElevatorSpecRow,
  insertElevatorSpec,
  insertSalesFiles,
  selectAttachedFileIds,
  selectElevatorSpec,
  selectElevatorSpecs,
  selectSalesFiles,
  selectSpecRequests,
  type SpecRequestRow,
  updateElevatorSpecRow,
} from "../db/specs";
import { isOpen, type OpportunityStage } from "../engine/pipeline";
import {
  addElevatorSpecSchema,
  attachSalesFilesSchema,
  opportunityIdSchema,
  removeElevatorSpecSchema,
  updateElevatorSpecSchema,
} from "../schemas";
import { recordOpportunityEvent } from "./history";

/**
 * The client's elevator specification and sales files (ADR-059; CRM revision 2,
 * ADR-079). Sales records what the client wants as blocks, one per kind of
 * elevator; an offer needs at least one. Vendor specification requests from
 * before revision 2 stay readable; new ones are no longer made.
 */
export type SpecRequest = SpecRequestRow;
export type ElevatorSpec = ElevatorSpecRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "sales.read" as const;
const WRITE = "sales.write" as const;

/** Files on opportunities: what can be uploaded, and who may (documents). */
export const SALES_FILES: UploadPolicy = {
  ownerModule: "sales",
  permission: WRITE,
  allowedTypes: ["pdf", "jpg", "png", "webp", "heic"],
};

class SpecRefused extends DomainError {
  constructor(code: string) {
    super({ code, status: 409 });
  }
}

/** The files must be this user's sales uploads that no opportunity holds yet. */
async function assertFreeFiles(tx: Tx, ctx: ActorContext, fileIds: readonly string[]) {
  await assertAttachable(tx, ctx, { fileIds }, SALES_FILES);
  if ((await selectAttachedFileIds(tx, fileIds)).length) {
    throw new Conflict("file_already_attached", [
      { path: "fileIds", code: "file_already_attached" },
    ]);
  }
}

/** Locks the opportunity (one writer at a time) and checks it is still open. */
async function lockOpen(tx: Tx, id: string): Promise<OpportunityRow> {
  const row = await selectOpportunity(tx, id, { lock: true });
  if (!row) throw new NotFound();
  if (!isOpen(row.stage as OpportunityStage)) throw new SpecRefused("opportunity_closed");
  return row;
}

type SpecFields = Pick<
  ElevatorSpecRow,
  | "quantity"
  | "kind"
  | "loadKg"
  | "speed"
  | "stops"
  | "travelHeightMm"
  | "shaftWidthMm"
  | "shaftDepthMm"
  | "pitDepthMm"
  | "headroomMm"
  | "machineRoom"
  | "doorType"
  | "doorWidthMm"
  | "cabinFinish"
  | "notes"
>;

/** The block's fields as stored. */
function specColumns(d: SpecFields): SpecFields {
  return {
    quantity: d.quantity,
    kind: d.kind,
    loadKg: d.loadKg,
    speed: d.speed,
    stops: d.stops,
    travelHeightMm: d.travelHeightMm,
    shaftWidthMm: d.shaftWidthMm,
    shaftDepthMm: d.shaftDepthMm,
    pitDepthMm: d.pitDepthMm,
    headroomMm: d.headroomMm,
    machineRoom: d.machineRoom,
    doorType: d.doorType,
    doorWidthMm: d.doorWidthMm,
    cabinFinish: d.cabinFinish,
    notes: d.notes,
  };
}
const specAudit = (c: SpecFields): JsonObject => ({ ...c });

/** Locks a block and its open opportunity (opportunity first, as every writer does). */
async function lockSpec(tx: Tx, id: string): Promise<ElevatorSpecRow> {
  const row = await selectElevatorSpec(tx, id);
  if (!row) throw new NotFound();
  await lockOpen(tx, row.opportunityId);
  // Removed meanwhile by someone holding the opportunity before us.
  const locked = await selectElevatorSpec(tx, id, { lock: true });
  if (!locked) throw new NotFound();
  return locked;
}

/** Adds a block to the client's elevator specification. */
export async function addElevatorSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addElevatorSpecSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const { opportunityId, ...fields } = addElevatorSpecSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const id = newId();
  const columns = specColumns(fields);
  await db.transaction(async (tx) => {
    const o = await lockOpen(tx, opportunityId);
    await insertElevatorSpec(tx, {
      id,
      opportunityId: o.id,
      ...columns,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "sales.elevator_spec.add",
      entityType: "elevator_spec",
      entityId: id,
      before: null,
      after: { opportunityId: o.id, ...specAudit(columns) },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "elevator_spec.added",
      data: { specId: id, kind: columns.kind, quantity: columns.quantity },
      at,
    });
  });
  return { id };
}

/** Changes a block; a stale version (someone else saved first) is refused. */
export async function updateElevatorSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateElevatorSpecSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { id, version, ...fields } = updateElevatorSpecSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const columns = specColumns(fields);
  await db.transaction(async (tx) => {
    const old = await lockSpec(tx, id);
    if (old.version !== version) throw new Conflict("stale_elevator_spec");
    await updateElevatorSpecRow(tx, id, { ...columns, updatedBy: by, updatedAt: at });
    await recordAudit(tx, ctx, {
      action: "sales.elevator_spec.update",
      entityType: "elevator_spec",
      entityId: id,
      before: specAudit(specColumns(old)),
      after: specAudit(columns),
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: old.opportunityId,
      type: "elevator_spec.updated",
      data: { specId: id, kind: columns.kind, quantity: columns.quantity },
      at,
    });
  });
}

/** Removes a block; the audit row keeps what it held. */
export async function removeElevatorSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeElevatorSpecSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const { id } = removeElevatorSpecSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await lockSpec(tx, id);
    await deleteElevatorSpec(tx, id);
    await recordAudit(tx, ctx, {
      action: "sales.elevator_spec.remove",
      entityType: "elevator_spec",
      entityId: id,
      before: { opportunityId: old.opportunityId, ...specAudit(specColumns(old)) },
      after: null,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: old.opportunityId,
      type: "elevator_spec.removed",
      data: { specId: id, kind: old.kind, quantity: old.quantity },
      at,
    });
  });
}

export async function listElevatorSpecs(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityIdSchema>,
): Promise<ElevatorSpec[]> {
  authorize(ctx, READ);
  const { id } = opportunityIdSchema.parse(input);
  return selectElevatorSpecs(db, id);
}

/** Other files on an opportunity (photos, drawings, scans). */
export async function attachSalesFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof attachSalesFilesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = attachSalesFilesSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const fileIds = [...new Set(data.fileIds)];
  await db.transaction(async (tx) => {
    const o = await lockOpen(tx, data.opportunityId);
    await assertFreeFiles(tx, ctx, fileIds);
    await insertSalesFiles(
      tx,
      fileIds.map((fileId) => ({
        fileId,
        opportunityId: o.id,
        specRequestId: null,
        purpose: "other",
        createdBy: by,
        createdAt: at,
      })),
    );
    await recordAudit(tx, ctx, {
      action: "sales.file.attach",
      entityType: "opportunity",
      entityId: o.id,
      before: null,
      after: { fileIds },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "files.attached",
      data: { count: fileIds.length },
      at,
    });
  });
}

/** Vendor requests made before CRM revision 2 (history only). */
export async function listSpecRequests(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityIdSchema>,
): Promise<SpecRequest[]> {
  authorize(ctx, READ);
  const { id } = opportunityIdSchema.parse(input);
  return selectSpecRequests(db, id);
}

export type SalesFile = FileSummary & {
  specRequestId: string | null;
  purpose: string;
  createdAt: Date;
};

/** An opportunity's verified files, with the request each specification answers. */
export async function listSalesFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof opportunityIdSchema>,
): Promise<SalesFile[]> {
  authorize(ctx, READ);
  const { id } = opportunityIdSchema.parse(input);
  const rows = await selectSalesFiles(db, id);
  const files = await describeFiles(
    db,
    ctx,
    { fileIds: rows.map((r) => r.fileId) },
    { ownerModule: "sales", permission: READ },
  );
  const byId = new Map(rows.map((r) => [r.fileId, r]));
  return files.map((f) => {
    const r = byId.get(f.id)!;
    return { ...f, specRequestId: r.specRequestId, purpose: r.purpose, createdAt: r.createdAt };
  });
}
