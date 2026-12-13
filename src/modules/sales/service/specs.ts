import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import { type OpportunityRow, selectOpportunity } from "../db/opportunities";
import {
  insertSalesFiles,
  insertSpecRequest,
  selectAttachedFileIds,
  selectSalesFiles,
  selectSpecRequest,
  selectSpecRequests,
  type SpecRequestRow,
  updateSpecRequestRow,
} from "../db/specs";
import { isOpen, type OpportunityStage } from "../engine/pipeline";
import {
  attachSalesFilesSchema,
  cancelSpecSchema,
  opportunityIdSchema,
  receiveSpecSchema,
  requestSpecSchema,
} from "../schemas";
import { recordOpportunityEvent } from "./history";

/**
 * Vendor specification requests and sales files (M6 phase 2, ADR-059). Sales
 * asks a vendor outside the platform; the platform records the request and,
 * once it arrives, the specification file. Received and cancelled are final.
 */
export type SpecRequest = SpecRequestRow;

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

/** Locks a request of this opportunity that is still waiting. */
async function lockWaiting(tx: Tx, id: string): Promise<SpecRequestRow> {
  const row = await selectSpecRequest(tx, id);
  if (!row) throw new NotFound();
  await lockOpen(tx, row.opportunityId);
  const locked = (await selectSpecRequest(tx, id, { lock: true }))!;
  if (locked.status !== "requested") throw new SpecRefused("spec_final");
  return locked;
}

export async function requestSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof requestSpecSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = requestSpecSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const id = newId();
  await db.transaction(async (tx) => {
    const o = await lockOpen(tx, data.opportunityId);
    await insertSpecRequest(tx, {
      id,
      opportunityId: o.id,
      vendorName: data.vendorName,
      requirements: data.requirements,
      neededBy: data.neededBy ?? null,
      requestedBy: by,
      requestedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "sales.spec.request",
      entityType: "vendor_spec_request",
      entityId: id,
      before: null,
      after: { opportunityId: o.id, vendorName: data.vendorName, neededBy: data.neededBy ?? null },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: o.id,
      type: "spec.requested",
      data: { specId: id, vendorName: data.vendorName },
      at,
    });
  });
  return { id };
}

export async function cancelSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof cancelSpecSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = cancelSpecSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const s = await lockWaiting(tx, data.id);
    await updateSpecRequestRow(tx, s.id, {
      status: "cancelled",
      cancelledBy: by,
      cancelledAt: at,
      cancelReason: data.reason,
    });
    await recordAudit(tx, ctx, {
      action: "sales.spec.cancel",
      entityType: "vendor_spec_request",
      entityId: s.id,
      before: { status: s.status },
      after: { status: "cancelled" },
      reason: data.reason,
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: s.opportunityId,
      type: "spec.cancelled",
      data: { specId: s.id, vendorName: s.vendorName, reason: data.reason },
      at,
    });
  });
}

/** The vendor's specification arrived: its files are attached and the request is final. */
export async function receiveSpec(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof receiveSpecSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const data = receiveSpecSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  const fileIds = [...new Set(data.fileIds)];
  await db.transaction(async (tx) => {
    const s = await lockWaiting(tx, data.id);
    await assertFreeFiles(tx, ctx, fileIds);
    await insertSalesFiles(
      tx,
      fileIds.map((fileId) => ({
        fileId,
        opportunityId: s.opportunityId,
        specRequestId: s.id,
        purpose: "spec",
        createdBy: by,
        createdAt: at,
      })),
    );
    await updateSpecRequestRow(tx, s.id, { status: "received", receivedBy: by, receivedAt: at });
    await recordAudit(tx, ctx, {
      action: "sales.spec.receive",
      entityType: "vendor_spec_request",
      entityId: s.id,
      before: { status: s.status },
      after: { status: "received", fileIds },
    });
    await recordOpportunityEvent(tx, ctx, {
      opportunityId: s.opportunityId,
      type: "spec.received",
      data: { specId: s.id, vendorName: s.vendorName, count: fileIds.length },
      at,
    });
    // The opportunity's owner hears about it, unless they recorded it themselves.
    const o = (await selectOpportunity(tx, s.opportunityId))!;
    if (o.ownerId !== by && can(ctx, READ)) {
      await notifyUsers(tx, ctx, {
        template: "sales.spec.received",
        userIds: [o.ownerId],
        data: { opportunityId: o.id, number: o.number },
      });
    }
  });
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

/** Is there a received specification? (Offers need one, phase 4.) */
export function hasReceivedSpec(specs: readonly Pick<SpecRequest, "status">[]): boolean {
  return specs.some((s) => s.status === "received");
}
