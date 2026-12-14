import { randomBytes } from "node:crypto";

import QRCode from "qrcode";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import type { PdfRenderer } from "@/modules/documents";
import { type LabelPreview, previewZpl, queuePrintJob } from "@/modules/printing";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { todayInChisinau } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { markProcessed } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  elevatorsWithoutTag,
  insertTag,
  markPrinted,
  revokeTag,
  selectLabelRows,
  selectLiveTag,
  selectTag,
  selectTagByToken,
} from "../db/qr";
import { selectElevator } from "../db/register";
import {
  labelSheetHtml,
  LABELS_PER_PAGE,
  QR_TOKEN_BYTES,
  QR_TOKEN_PATTERN,
  qrToken,
  qrUrl,
} from "../engine/qr";
import { labelsZpl } from "../engine/zpl";
import { actingUserId, type Deps, mapConflicts, nowOf } from "./common";

/**
 * QR stickers (docs/ARCHITECTURE.md section 6). A token is an opaque
 * identifier, never a credential: resolving it needs a session with
 * `register.read`. Issuing, printing and rotating need `register.qr.manage`.
 */
const READ = "register.read" satisfies PermissionCode;
const MANAGE = "register.qr.manage" satisfies PermissionCode;
/** One sheet download holds at most this many labels (25 pages). */
export const MAX_LABELS = LABELS_PER_PAGE * 25;

export interface QrDeps extends Deps {
  random?: (size: number) => Uint8Array;
}
const tokenOf = (deps: QrDeps) => qrToken((deps.random ?? randomBytes)(QR_TOKEN_BYTES));

/**
 * Inside the caller's transaction: gives an elevator its first live tag.
 * Used by createElevator (permission checked there) and issueQrTags.
 */
export async function issueTagInTx(
  tx: DbExecutor,
  ctx: ActorContext,
  elevatorId: string,
  by: string,
  now: Date,
  deps: QrDeps = {},
): Promise<string> {
  const id = newId();
  await insertTag(tx, { id, elevatorId, token: tokenOf(deps), issuedAt: now, issuedBy: by });
  await recordAudit(tx, ctx, {
    action: "register.qr.issue",
    entityType: "elevator",
    entityId: elevatorId,
    after: { tagId: id },
  });
  return id;
}

/** Issues tags for every serviced elevator that has none (about 600 at go-live). */
export async function issueQrTags(
  db: Db,
  ctx: ActorContext,
  deps: QrDeps = {},
): Promise<{ issued: number }> {
  authorize(ctx, MANAGE);
  const by = actingUserId(ctx, MANAGE);
  const now = nowOf(deps);
  return mapConflicts(() =>
    db.transaction(async (tx) => {
      const ids = await elevatorsWithoutTag(tx, todayInChisinau(now));
      for (const elevatorId of ids) await issueTagInTx(tx, ctx, elevatorId, by, now, deps);
      return { issued: ids.length };
    }),
  );
}

export const rotateQrTagSchema = z.object({
  elevatorId: z.uuid(),
  /** The live tag the user saw; a rotation of another tag in between is a conflict. */
  tagId: z.uuid().nullable(),
  reason: z.string().trim().min(3).max(500),
});

/**
 * Revokes the live tag (if any) and issues a new one in one transaction. Two
 * rotations at once: the second finds the tag already revoked and gets
 * `qr_tag_changed`, so only one new sticker exists.
 */
export async function rotateQrTag(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof rotateQrTagSchema>,
  deps: QrDeps = {},
): Promise<{ tagId: string }> {
  authorize(ctx, MANAGE);
  const { elevatorId, tagId, reason } = rotateQrTagSchema.parse(input);
  const by = actingUserId(ctx, MANAGE);
  const now = nowOf(deps);
  return mapConflicts(() =>
    db.transaction(async (tx) => {
      const target = await selectElevator(tx, elevatorId);
      if (!target || target.archivedAt) throw new NotFound();
      if (target.status !== "active") throw new Conflict("elevator_decommissioned");
      if (tagId) {
        const old = await selectTag(tx, tagId, true);
        if (!old || old.elevatorId !== elevatorId) throw new NotFound();
        if (!(await revokeTag(tx, tagId, { revokedAt: now, revokedReason: reason, revokedBy: by })))
          throw new Conflict("qr_tag_changed");
        await recordAudit(tx, ctx, {
          action: "register.qr.revoke",
          entityType: "elevator",
          entityId: elevatorId,
          before: { tagId },
          reason,
        });
      } else if (await selectLiveTag(tx, elevatorId)) {
        throw new Conflict("qr_tag_changed");
      }
      return { tagId: await issueTagInTx(tx, ctx, elevatorId, by, now, deps) };
    }),
  );
}

export type QrResolution =
  { kind: "live"; elevatorId: string; tagId: string } | { kind: "revoked" };

/** The scan entry: which elevator a sticker opens. Unknown or malformed tokens are 404. */
export async function resolveQrToken(
  db: DbExecutor,
  ctx: ActorContext,
  token: string,
): Promise<QrResolution> {
  authorize(ctx, READ);
  if (!QR_TOKEN_PATTERN.test(token)) throw new NotFound();
  const tag = await selectTagByToken(db, token);
  if (!tag) throw new NotFound();
  if (tag.revokedAt) return { kind: "revoked" };
  return { kind: "live", elevatorId: tag.elevatorId, tagId: tag.id };
}

/** The live sticker of one elevator; the token and URL only for `register.qr.manage`. */
export async function getElevatorQr(db: Db, ctx: ActorContext, elevatorId: string, origin: string) {
  authorize(ctx, READ);
  const id = z.uuid().parse(elevatorId);
  const tag = await selectLiveTag(db, id);
  if (!tag) return null;
  const manager = can(ctx, MANAGE);
  return {
    tagId: tag.id,
    issuedAt: tag.issuedAt.toISOString(),
    printedAt: tag.printedAt?.toISOString() ?? null,
    url: manager ? qrUrl(origin, tag.token) : null,
  };
}
export type ElevatorQr = Awaited<ReturnType<typeof getElevatorQr>>;

export const qrLabelsSchema = z
  .object({
    elevatorIds: z.array(z.uuid()).min(1).max(MAX_LABELS).optional(),
    buildingId: z.uuid().optional(),
    unprinted: z.boolean().optional(),
  })
  .refine((f) => Boolean(f.elevatorIds) || Boolean(f.buildingId) || f.unprinted === true, {
    message: "choose elevators, a building or unprinted",
  });

/**
 * Renders an A4 label sheet and marks the tags printed once the PDF exists.
 * Gotenberg is called during the request because the sheet is a
 * synchronous download (docs/ARCHITECTURE.md section 6); it changes nothing
 * outside, so no outbox is needed.
 */
export async function renderQrLabels(
  db: Db,
  ctx: ActorContext,
  renderer: PdfRenderer,
  input: z.input<typeof qrLabelsSchema>,
  settings: QrLabelSettings,
  deps: QrDeps = {},
): Promise<{ pdf: Uint8Array; count: number }> {
  authorize(ctx, MANAGE);
  const filter = qrLabelsSchema.parse(input);
  const by = actingUserId(ctx, MANAGE);
  const rows = await selectLabelRows(db, { ...filter, limit: MAX_LABELS });
  if (rows.length === 0) throw new Conflict("no_labels");
  const labels = await Promise.all(
    rows.map(async (r) => ({
      internalCode: r.internalCode,
      address: `${r.addressLine}, ${r.locality}`,
      entrance: r.entrance,
      qrSvg: await QRCode.toString(qrUrl(settings.origin, r.token), {
        type: "svg",
        errorCorrectionLevel: "M",
        margin: 0,
      }),
    })),
  );
  const pdf = await renderer.render(
    labelSheetHtml(labels, { entrance: settings.entranceLabel, phone: settings.phone, lang: "ro" }),
    { paper: "A4" },
  );
  await recordPrinted(db, ctx, rows, { by, format: "pdf" }, nowOf(deps));
  return { pdf, count: rows.length };
}

export interface QrLabelSettings {
  origin: string;
  phone: string | null;
  entranceLabel: string;
}

type LabelRow = Awaited<ReturnType<typeof selectLabelRows>>[number];

/** Marks the tags printed and writes `register.qr.print`, in one transaction. */
async function recordPrinted(
  db: Db,
  ctx: ActorContext,
  rows: readonly LabelRow[],
  details: Record<string, unknown>,
  now: Date,
): Promise<void> {
  const tagIds = rows.map((r) => r.tagId);
  await db.transaction(async (tx) => {
    await markPrinted(tx, tagIds, now);
    await recordAudit(tx, ctx, {
      action: "register.qr.print",
      entityType: "qr_label_sheet",
      entityId: newId(),
      after: { count: rows.length, tagIds, ...details },
    });
  });
}

/** The 70 x 32 mm roll labels in ZPL (ADR-072), in the documents' language. */
function rowsToZpl(rows: readonly LabelRow[], settings: QrLabelSettings): string {
  return labelsZpl(
    rows.map((r) => ({
      url: qrUrl(settings.origin, r.token),
      internalCode: r.internalCode,
      address: `${r.addressLine}, ${r.locality}`,
      entrance: r.entrance,
    })),
    {
      entrance: settings.entranceLabel,
      footer: settings.phone ? `lift.md · ${settings.phone}` : "lift.md",
    },
  );
}

/**
 * The same stickers as a `.zpl` file for a Zebra printer (ADR-072), sent from
 * the Zebra Setup Utilities or by USB. Like the PDF sheet, the download marks
 * the tags printed.
 */
export async function renderQrLabelsZpl(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof qrLabelsSchema>,
  settings: QrLabelSettings,
  deps: QrDeps = {},
): Promise<{ zpl: string; count: number }> {
  authorize(ctx, MANAGE);
  const filter = qrLabelsSchema.parse(input);
  const by = actingUserId(ctx, MANAGE);
  const rows = await selectLabelRows(db, { ...filter, limit: MAX_LABELS });
  if (rows.length === 0) throw new Conflict("no_labels");
  const zpl = rowsToZpl(rows, settings);
  await recordPrinted(db, ctx, rows, { by, format: "zpl" }, nowOf(deps));
  return { zpl, count: rows.length };
}

/**
 * A picture of the elevator's live sticker (CRM revision 1, remark 4), drawn
 * from the same ZPL the printer gets. Only for sticker managers, since the
 * QR holds the tag's secret URL; nothing is marked printed. Null without a
 * live tag.
 */
export async function getElevatorQrLabel(
  db: Db,
  ctx: ActorContext,
  elevatorId: string,
  settings: QrLabelSettings,
): Promise<LabelPreview | null> {
  authorize(ctx, MANAGE);
  const id = z.uuid().parse(elevatorId);
  const rows = await selectLabelRows(db, { elevatorIds: [id], limit: 1 });
  if (rows.length === 0) return null;
  return previewZpl(rowsToZpl(rows, settings))[0] ?? null;
}

export const printQrLabelsSchema = z.object({
  printerId: z.uuid(),
  filter: qrLabelsSchema,
});

/** The source name on sticker jobs; the done-event consumer handles only these. */
export const QR_PRINT_SOURCE = "register.qr";
export const MARK_PRINTED_SUBSCRIBER = "register.qr.mark-printed";

/**
 * Sends the stickers to a label printer (ADR-072): one print job with the
 * ZPL, queued in one transaction. The tags are marked printed only when the
 * printer is done (`markQrJobPrinted`).
 */
export async function printQrLabels(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof printQrLabelsSchema>,
  settings: QrLabelSettings,
): Promise<{ jobId: string; count: number }> {
  authorize(ctx, MANAGE);
  const { printerId, filter } = printQrLabelsSchema.parse(input);
  actingUserId(ctx, MANAGE);
  const rows = await selectLabelRows(db, { ...filter, limit: MAX_LABELS });
  if (rows.length === 0) throw new Conflict("no_labels");
  const payload = rowsToZpl(rows, settings);
  return db.transaction(async (tx) => {
    const { jobId } = await queuePrintJob(tx, ctx, {
      printerId,
      sourceModule: QR_PRINT_SOURCE,
      sourceRef: { tagIds: rows.map((r) => r.tagId) },
      payload,
      labelCount: rows.length,
    });
    return { jobId, count: rows.length };
  });
}

const jobDonePayload = z.object({
  jobId: z.uuid(),
  sourceModule: z.string(),
  sourceRef: z.object({ tagIds: z.array(z.uuid()).max(MAX_LABELS) }).loose(),
  requestedBy: z.uuid(),
});

/**
 * Worker side of `printing.job.done.v1` for sticker jobs: marks the job's
 * tags printed, once per event, and only those still live (a tag replaced
 * while the job waited stays unprinted).
 */
export async function markQrJobPrinted(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown },
  deps: QrDeps = {},
): Promise<"marked" | "skipped" | "duplicate"> {
  authorize(ctx, MANAGE);
  const raw = z.object({ sourceModule: z.string() }).loose().parse(job.payload);
  return db.transaction(async (tx) => {
    if (!(await markProcessed(tx, MARK_PRINTED_SUBSCRIBER, job.eventId))) return "duplicate";
    if (raw.sourceModule !== QR_PRINT_SOURCE) return "skipped";
    const data = jobDonePayload.parse(job.payload);
    const marked = await markPrinted(tx, data.sourceRef.tagIds, nowOf(deps));
    await recordAudit(tx, ctx, {
      action: "register.qr.print",
      entityType: "qr_label_sheet",
      entityId: data.jobId,
      after: {
        count: data.sourceRef.tagIds.length,
        tagIds: data.sourceRef.tagIds,
        by: data.requestedBy,
        format: "zpl",
        via: "printer",
        marked,
      },
    });
    return "marked";
  });
}
