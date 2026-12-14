import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, actingUser, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import type { JsonObject } from "@/platform/json";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  endJob,
  insertJob,
  type PrintJobRow,
  selectJob,
  selectPrinter,
  selectPrinters,
  selectRecentJobs,
} from "../db/printing";
import { type LabelPreview, previewZpl } from "../engine/zpl-preview";
import type { JobError, JobStatus } from "../engine/status";
import { MANAGE, nowOf, type PrintingDeps, SEND } from "./common";

/**
 * Print jobs (ADR-072). A module queues ZPL in its own transaction; the
 * gateway in the worker sends it. Jobs are never resent by themselves: one
 * the gateway lost track of ends `unknown`, and the person resends if needed.
 */
export interface PrintJobView {
  id: string;
  printerId: string;
  sourceModule: string;
  labelCount: number;
  status: JobStatus;
  errorCode: JobError | null;
  requestedBy: string;
  createdAt: string;
  finishedAt: string | null;
}

const view = (r: PrintJobRow): PrintJobView => ({
  id: r.id,
  printerId: r.printerId,
  sourceModule: r.sourceModule,
  labelCount: r.labelCount,
  status: r.status as JobStatus,
  errorCode: (r.errorCode as JobError | null) ?? null,
  requestedBy: r.requestedBy,
  createdAt: r.createdAt.toISOString(),
  finishedAt: r.finishedAt?.toISOString() ?? null,
});

/** At most this many labels in one job (the sticker sheet's limit, 25 A4 pages). */
export const MAX_JOB_LABELS = 600;
/** ZPL for 600 stickers is about 150 KB; anything far bigger is a mistake. */
const MAX_PAYLOAD = 1_000_000;

export const queuePrintJobSchema = z.object({
  printerId: z.uuid(),
  sourceModule: z.string().regex(/^[a-z]+(\.[a-z_]+)*$/),
  sourceRef: z.record(z.string(), z.unknown()),
  payload: z.string().min(1).max(MAX_PAYLOAD),
  labelCount: z.number().int().min(0).max(MAX_JOB_LABELS),
});

/**
 * Inside the caller's transaction: queues ZPL for an enabled printer. The
 * caller has authorized its own action; this checks the sender may print.
 */
export async function queuePrintJob(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof queuePrintJobSchema>,
  deps: PrintingDeps = {},
): Promise<{ jobId: string }> {
  if (!can(ctx, SEND) && !can(ctx, MANAGE)) throw new Forbidden(SEND);
  const data = queuePrintJobSchema.parse(input);
  const by = actingUser(ctx, SEND);
  const target = await selectPrinter(tx, data.printerId);
  if (!target) throw new NotFound();
  if (!target.enabled) throw new Conflict("printer_disabled");
  const jobId = newId();
  await insertJob(tx, {
    id: jobId,
    printerId: target.id,
    sourceModule: data.sourceModule,
    sourceRef: data.sourceRef as JsonObject,
    payload: data.payload,
    labelCount: data.labelCount,
    requestedBy: by,
    createdAt: nowOf(deps),
  });
  await recordAudit(tx, ctx, {
    action: "printing.job.queue",
    entityType: "print_job",
    entityId: jobId,
    after: { printerId: target.id, source: data.sourceModule, labels: data.labelCount },
  });
  return { jobId };
}

/** One test label (printing.printers.manage): name of the printer and the time. */
export async function testPrint(
  db: Db,
  ctx: ActorContext,
  input: { printerId: string },
  deps: PrintingDeps = {},
): Promise<{ jobId: string }> {
  authorize(ctx, MANAGE);
  const printerId = z.uuid().parse(input.printerId);
  const stamp = nowOf(deps).toISOString().slice(0, 16).replace("T", " ");
  const payload = [
    "^XA",
    "^CI28",
    "^PW560",
    "^LL256",
    "^FO32,40^A0N,48,48^FDlift.md^FS",
    "^FO32,110^A0N,28,28^FDTest print^FS",
    `^FO32,150^A0N,24,24^FD${stamp} UTC^FS`,
    "^XZ",
    "",
  ].join("\n");
  return db.transaction((tx) =>
    queuePrintJob(
      tx,
      ctx,
      { printerId, sourceModule: "printing.test", sourceRef: {}, payload, labelCount: 1 },
      deps,
    ),
  );
}

export interface PrintJobWithPreview extends PrintJobView {
  /** Pictures of the labels, drawn from the ZPL (see each caller for when). */
  preview: LabelPreview[] | null;
}

/** Labels pictured for a job followed from the page that sent it (Max, 2026-12-14). */
const SENT_PREVIEW_LABELS = 6;

/**
 * A job's status: its requester, or a printer admin. Others get 404. Once
 * the job is done it carries pictures of its first labels, so the page that
 * sent it can show what came out.
 */
export async function getPrintJob(
  db: Db,
  ctx: ActorContext,
  id: string,
): Promise<PrintJobWithPreview> {
  if (!can(ctx, SEND) && !can(ctx, MANAGE)) throw new Forbidden(SEND);
  const row = await selectJob(db, z.uuid().parse(id));
  if (!row) throw new NotFound();
  if (!can(ctx, MANAGE) && row.requestedBy !== actingUser(ctx, SEND)) throw new NotFound();
  const preview =
    row.status === "done" && row.payload
      ? previewZpl(row.payload).slice(0, SENT_PREVIEW_LABELS)
      : null;
  return { ...view(row), preview };
}

/** Recent jobs (printing.printers.manage); the demo printer's jobs come with a picture. */
export async function listPrintJobs(
  db: Db,
  ctx: ActorContext,
  input: { printerId?: string; limit?: number } = {},
): Promise<PrintJobWithPreview[]> {
  authorize(ctx, MANAGE);
  const filter = z
    .object({ printerId: z.uuid().optional(), limit: z.number().int().min(1).max(50).default(20) })
    .parse(input);
  const demoIds = new Set(
    (await selectPrinters(db)).filter((p) => p.kind === "demo").map((p) => p.id),
  );
  const rows = await selectRecentJobs(db, filter);
  return rows.map((r) => ({
    ...view(r),
    preview:
      demoIds.has(r.printerId) && r.status === "done" && r.payload ? previewZpl(r.payload) : null,
  }));
}

export const testPrintSchema = z.object({ printerId: z.uuid() });
export const printJobIdSchema = z.object({ id: z.uuid() });

/** Cancels a job that hasn't left yet (its requester or a printer admin). */
export async function cancelPrintJob(
  db: Db,
  ctx: ActorContext,
  input: { id: string },
  deps: PrintingDeps = {},
): Promise<void> {
  const job = await getPrintJob(db, ctx, input.id);
  await db.transaction(async (tx) => {
    const ended = await endJob(
      tx,
      job.id,
      "queued",
      { status: "cancelled", errorCode: null },
      nowOf(deps),
    );
    if (!ended) throw new Conflict("print_job_started");
    await recordAudit(tx, ctx, {
      action: "printing.job.cancel",
      entityType: "print_job",
      entityId: job.id,
    });
  });
}
