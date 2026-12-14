import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";

import {
  claimJob,
  type ClaimedJob,
  clearPayloads,
  endJob,
  expireSending,
  failStaleQueued,
  type PrintJobRow,
  selectDemoPrinters,
  selectPrinter,
  selectPrinterBySerial,
  selectPrinterLogins,
  releaseJob,
  setPrinterStatus,
} from "../db/printing";
import type { DemoState, JobError, PrinterKind, PrinterStatus } from "../engine/status";
import { demoSecret, MANAGE, nowOf, type PrintingDeps, secretMatches } from "./common";

/**
 * The print gateway's side of the module (ADR-071). The gateway runs in the
 * worker as the system actor `worker:print-gateway` with
 * printing.printers.manage (and register.qr.manage, to ring the requester's
 * bell). It logs printers in, takes jobs for printers connected to it, and
 * records how they ended.
 */
export const JOB_DONE = "printing.job.done.v1";
/** A job `sending` longer than this ends `unknown` (never resent). */
export const SENDING_LEASE_MS = 60_000;
/** A job still queued after this fails as offline: its printer stayed away. */
export const QUEUED_TIMEOUT_MS = 90_000;
/** ZPL is cleared this long after a job ends. */
export const PAYLOAD_DAYS = 30;

const loginSchema = z.object({
  serial: z.string().regex(/^[A-Za-z0-9-]{4,40}$/),
  secret: z.string().min(16).max(200),
});

/** The printer behind these credentials, or null (unknown, disabled or wrong secret). */
export async function authenticatePrinter(
  db: Db,
  ctx: ActorContext,
  input: { serial: string; secret: string },
): Promise<{ id: string; kind: PrinterKind; stamp: string } | null> {
  authorize(ctx, MANAGE);
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return null;
  const row = await selectPrinterBySerial(db, parsed.data.serial.toUpperCase());
  if (!row || !row.enabled || !secretMatches(parsed.data.secret, row.secretHash)) return null;
  // The stamp lets the gateway notice a new secret while the printer stays connected.
  return { id: row.id, kind: row.kind as PrinterKind, stamp: row.secretHash };
}

/**
 * Of these live logins, the printers that must be cut off: disabled, gone,
 * or given a new secret since they logged in.
 */
export async function staleLogins(
  db: Db,
  ctx: ActorContext,
  logins: readonly { printerId: string; stamp: string }[],
): Promise<string[]> {
  authorize(ctx, MANAGE);
  const rows = new Map(
    (
      await selectPrinterLogins(
        db,
        logins.map((l) => l.printerId),
      )
    ).map((r) => [r.id, r]),
  );
  return logins
    .filter((l) => {
      const row = rows.get(l.printerId);
      return !row || !row.enabled || row.secretHash !== l.stamp;
    })
    .map((l) => l.printerId);
}

/** A claimed job that never reached the printer goes back to the queue (nothing was sent). */
export async function releasePrintJob(
  db: Db,
  ctx: ActorContext,
  input: { jobId: string },
): Promise<boolean> {
  authorize(ctx, MANAGE);
  return releaseJob(db, input.jobId);
}

/** Records what the gateway sees: online, offline, or online with an error. */
export async function recordPrinterStatus(
  db: Db,
  ctx: ActorContext,
  input: { printerId: string; status: PrinterStatus; detail?: string | null },
  deps: PrintingDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  await setPrinterStatus(db, input.printerId, input.status, input.detail ?? null, nowOf(deps));
}

/** The next job for one of these connected printers, now `sending`. */
export async function claimPrintJob(
  db: Db,
  ctx: ActorContext,
  printerIds: readonly string[],
  deps: PrintingDeps = {},
): Promise<ClaimedJob | null> {
  authorize(ctx, MANAGE);
  return claimJob(db, printerIds, nowOf(deps));
}

type Outcome = { ok: true } | { ok: false; error: JobError };

async function tellRequester(
  tx: DbExecutor,
  ctx: ActorContext,
  job: PrintJobRow,
  reason: JobError | "unknown",
) {
  if (job.sourceModule === "printing.test") return;
  await notifyUsers(tx, ctx, {
    template: "printing.job.failed",
    userIds: [job.requestedBy],
    data: { jobId: job.id, reason, labels: job.labelCount },
  });
}

/**
 * Ends a `sending` job: done emits `printing.job.done.v1` for its source
 * module, a failure rings the requester's bell. False when the job already
 * ended (the lease ran out first).
 */
export async function finishPrintJob(
  db: Db,
  ctx: ActorContext,
  input: { jobId: string; outcome: Outcome },
  deps: PrintingDeps = {},
): Promise<boolean> {
  authorize(ctx, MANAGE);
  const { outcome } = input;
  return db.transaction(async (tx) => {
    const job = await endJob(
      tx,
      input.jobId,
      "sending",
      outcome.ok
        ? { status: "done", errorCode: null }
        : { status: "failed", errorCode: outcome.error },
      nowOf(deps),
    );
    if (!job) return false;
    await recordAudit(tx, ctx, {
      action: outcome.ok ? "printing.job.done" : "printing.job.failed",
      entityType: "print_job",
      entityId: job.id,
      after: outcome.ok ? { labels: job.labelCount } : { error: outcome.error },
    });
    if (outcome.ok) {
      await emit(tx, ctx, {
        type: JOB_DONE,
        aggregateType: "print_job",
        aggregateId: job.id,
        payload: {
          jobId: job.id,
          sourceModule: job.sourceModule,
          sourceRef: job.sourceRef as Record<string, never>,
          requestedBy: job.requestedBy,
        },
      });
    } else {
      await tellRequester(tx, ctx, job, outcome.error);
    }
    return true;
  });
}

/**
 * Every few seconds: `sending` jobs past the lease become `unknown`, queued
 * jobs whose printer never came become `failed` (offline). Each rings the
 * requester's bell.
 */
export async function sweepPrintJobs(
  db: Db,
  ctx: ActorContext,
  deps: PrintingDeps = {},
): Promise<{ unknown: number; failed: number }> {
  authorize(ctx, MANAGE);
  const now = nowOf(deps);
  return db.transaction(async (tx) => {
    const lost = await expireSending(tx, new Date(now.getTime() - SENDING_LEASE_MS), now);
    const stale = await failStaleQueued(tx, new Date(now.getTime() - QUEUED_TIMEOUT_MS), now);
    for (const job of lost) {
      await recordAudit(tx, ctx, {
        action: "printing.job.unknown",
        entityType: "print_job",
        entityId: job.id,
      });
      await tellRequester(tx, ctx, job, "unknown");
    }
    for (const job of stale) {
      await recordAudit(tx, ctx, {
        action: "printing.job.failed",
        entityType: "print_job",
        entityId: job.id,
        after: { error: "offline" },
      });
      await tellRequester(tx, ctx, job, "offline");
    }
    return { unknown: lost.length, failed: stale.length };
  });
}

/** Enabled demo printers with their login, for the simulated printers the gateway runs. */
export async function listDemoPrinters(
  db: Db,
  ctx: ActorContext,
  deps: PrintingDeps,
): Promise<{ id: string; serial: string; secret: string; state: DemoState }[]> {
  authorize(ctx, MANAGE);
  if (!deps.demoKey) return [];
  const rows = await selectDemoPrinters(db);
  return rows.map((r) => ({
    id: r.id,
    serial: r.serial,
    secret: demoSecret(deps.demoKey!, r.serial),
    state: r.demoState,
  }));
}

/** What the demo printer pretends right now (it reads this before each answer). */
export async function demoPrinterState(
  db: Db,
  ctx: ActorContext,
  printerId: string,
): Promise<DemoState | null> {
  authorize(ctx, MANAGE);
  const row = await selectPrinter(db, printerId);
  return row?.kind === "demo" && row.enabled ? ((row.demoState as DemoState | null) ?? null) : null;
}

/** Clears ZPL from jobs that ended more than PAYLOAD_DAYS ago (the worker's sweep). */
export async function purgePrintPayloads(
  db: Db,
  ctx: ActorContext,
  deps: PrintingDeps = {},
): Promise<number> {
  authorize(ctx, MANAGE);
  return clearPayloads(db, new Date(nowOf(deps).getTime() - PAYLOAD_DAYS * 86_400_000));
}
