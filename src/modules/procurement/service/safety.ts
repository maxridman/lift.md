import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import {
  selectLines,
  selectRequest,
  type RequestLineRow,
  type RequestRow,
  updateRequestRow,
} from "../db/requests";
import {
  anyCertificateUsed,
  insertCertificates,
  removeCertificateRow,
  selectCertificates,
  setLineSafetyKind,
} from "../db/safety";
import { safetyGap } from "../engine/safety";
import { addCertificatesSchema, removeCertificateSchema, setSafetyKindSchema } from "../schemas";

/**
 * Safety parts (ADR-106 step 1b, approved by Max 2026-12-26): a part such as
 * a door lock or an overspeed governor can't be ordered before its
 * declaration of conformity is attached, with or without a quote. A person
 * says what an item is; an item whose name looks like a safety part can't be
 * ordered before someone has answered.
 */
export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "procurement.read" as const;
const MANAGE = "procurement.manage" as const;

/** Their own file owner, so they are told apart from the photos of what to buy. */
export const CERTIFICATE_FILES: UploadPolicy = {
  ownerModule: "purchasecert",
  permission: MANAGE,
  allowedTypes: ["pdf", "jpg", "png"],
};

export interface LineCertificate extends FileSummary {
  lineId: string;
}

/** The checked certificates of a request's lines, for whoever holds `permission`. */
export async function certificatesOf(
  db: DbExecutor,
  ctx: ActorContext,
  lineIds: readonly string[],
  permission: typeof READ | typeof MANAGE = READ,
): Promise<LineCertificate[]> {
  const rows = await selectCertificates(db, lineIds);
  if (rows.length === 0) return [];
  const files = await describeFiles(
    db,
    ctx,
    { fileIds: rows.map((r) => r.fileId) },
    { ownerModule: CERTIFICATE_FILES.ownerModule, permission },
  );
  const byId = new Map(files.map((f) => [f.id, f]));
  return rows.flatMap((r) => {
    const file = byId.get(r.fileId);
    return file ? [{ ...file, lineId: r.requestLineId }] : [];
  });
}

/** The request, locked as every other change of it does, and its line. */
async function lockLine(
  tx: Tx,
  input: { id: string; version: number; lineId: string },
): Promise<{ request: RequestRow; line: RequestLineRow }> {
  const request = await selectRequest(tx, input.id, { lock: true });
  const line = request
    ? (await selectLines(tx, request.id)).find((l) => l.id === input.lineId)
    : undefined;
  if (!request || !line) throw new NotFound();
  if (request.version !== input.version) throw new Conflict("stale_request");
  return { request, line };
}

/** Says what safety part an item is, or that it isn't one. */
export async function setSafetyKind(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setSafetyKindSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setSafetyKindSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { request, line } = await lockLine(tx, data);
    if (request.status !== "new") throw new Conflict("request_not_new");
    if (line.safetyKind === data.kind) return;
    await setLineSafetyKind(tx, line.id, data.kind);
    await updateRequestRow(tx, request.id, {}, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.request.safety",
      entityType: "purchase_request",
      entityId: request.id,
      before: { lineId: line.id, safetyKind: line.safetyKind },
      after: { lineId: line.id, safetyKind: data.kind },
    });
  });
}

export async function addCertificates(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addCertificatesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = addCertificatesSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { request, line } = await lockLine(tx, data);
    if (request.status === "cancelled") throw new Conflict("request_closed");
    await assertAttachable(tx, ctx, { fileIds: data.fileIds }, CERTIFICATE_FILES);
    // Only checked files count: one still being scanned must not open the way to an order.
    const ready = await describeFiles(tx, ctx, { fileIds: data.fileIds }, CERTIFICATE_FILES);
    if (ready.length !== data.fileIds.length) throw new Conflict("certificate_not_ready");
    if (await anyCertificateUsed(tx, data.fileIds)) throw new Conflict("certificate_attached");
    await insertCertificates(
      tx,
      data.fileIds.map((fileId) => ({
        fileId,
        requestLineId: line.id,
        createdAt: at,
        createdBy: by,
      })),
    );
    // A received request is final; a late certificate changes nothing in it.
    if (request.status !== "received") await updateRequestRow(tx, request.id, {}, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.certificate.add",
      entityType: "purchase_request",
      entityId: request.id,
      after: { lineId: line.id, fileIds: data.fileIds },
    });
  });
}

/** Only before ordering: what an order was placed on stays with it. */
export async function removeCertificate(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeCertificateSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = removeCertificateSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const { request, line } = await lockLine(tx, data);
    if (request.status !== "new") throw new Conflict("request_not_new");
    const live = await selectCertificates(tx, [line.id]);
    if (!live.some((c) => c.fileId === data.fileId)) throw new NotFound();
    await removeCertificateRow(tx, data.fileId, by, at);
    await updateRequestRow(tx, request.id, {}, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.certificate.remove",
      entityType: "purchase_request",
      entityId: request.id,
      before: { lineId: line.id, fileId: data.fileId },
    });
  });
}

/** Part of ordering (`markOrdered`, the request locked): refuses while an item lacks an answer or a certificate. */
export async function assertSafeToOrder(
  tx: Tx,
  ctx: ActorContext,
  requestId: string,
): Promise<void> {
  const lines = await selectLines(tx, requestId);
  // Only files that can be opened: one found infected since then doesn't count.
  const certificates = await certificatesOf(
    tx,
    ctx,
    lines.map((l) => l.id),
    MANAGE,
  );
  const gaps = lines.map((l) =>
    safetyGap({ ...l, certificates: certificates.filter((c) => c.lineId === l.id).length }),
  );
  if (gaps.includes("kind")) throw new Conflict("safety_kind_missing");
  if (gaps.includes("certificate")) throw new Conflict("certificate_missing");
}
