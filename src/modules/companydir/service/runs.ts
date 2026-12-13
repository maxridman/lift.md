/**
 * Import runs with visible progress (ADR-062; Max 2026-12-13: "too bad i
 * cant see import progress or any info"). A request writes a `queued` run at
 * once; the worker claims it, moves it through checking, downloading,
 * reading and applying, and ends it as done, unchanged, failed or rejected.
 * Progress goes to the run row in short UPDATEs on the pool, never inside the
 * import's transaction (which stays one atomic apply), throttled to one
 * write every 2 seconds plus a heartbeat; a run that stops writing for
 * STALE_RUN_MS is shown, then marked, failed. An admin can also upload a
 * register file downloaded by hand: same import, same checks.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  copyStoredFileTo,
  describeFiles,
  type ObjectStorage,
  type UploadPolicy,
} from "@/modules/documents";
import { type ActorContext, authorize, systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import type { JsonObject } from "@/platform/json";
import type { Logger } from "@/platform/logger";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  claimNextQueued,
  claimRun,
  failStaleRuns,
  insertRun,
  type RunPatch,
  type RunRow,
  type RunWithSnapshot,
  selectRun,
  selectRuns,
  finishRun,
  updateRun,
} from "../db/runs";
import { ACTIVE_SYNC_PHASES, type SYNC_PHASES } from "../db/schema";
import { lastAppliedSnapshot } from "../db/sync";
import type { RegisterSource } from "../ports";
import {
  importRegisterFile,
  SourceFailed,
  STALE_RUN_MS,
  type SyncProgress,
  type SyncReport,
  syncFromSource,
} from "./sync";

export const SYNC_REQUESTED = "companydir.sync_requested.v1";
const PERMISSION = "companydir.sync";

export type RunTrigger = "schedule" | "manual" | "upload";
export type RunPhase = (typeof SYNC_PHASES)[number];

/** A queued run nobody picked up for this long is failed (covers the queue's 15-minute retry). */
export const QUEUED_STALE_MS = 20 * 60 * 1000;
/** Same cap as the download from ASP (integrations/asp). */
export const MAX_REGISTER_UPLOAD_BYTES = 200 * 1024 * 1024;
/** Progress writes at most this often; phase changes are written at once. */
const THROTTLE_MS = 2_000;
/** Keeps updated_at moving through long steps with no counter to report. */
const HEARTBEAT_MS = 30_000;
/** Runs one job takes in a row (a request whose own job the queue dropped). */
const MAX_RUNS_PER_JOB = 5;

/** Register files uploaded by hand (`POST /api/v1/uploads`, purpose `companydir.register`). */
export const REGISTER_FILES: UploadPolicy = {
  ownerModule: "companydir",
  permission: PERMISSION,
  allowedTypes: ["xlsx"],
};

const isActive = (phase: string) => (ACTIVE_SYNC_PHASES as readonly string[]).includes(phase);

export interface SyncRunView {
  id: string;
  trigger: RunTrigger;
  /** The phase as shown: a run that went quiet reads `failed` with error `stale`. */
  phase: RunPhase;
  active: boolean;
  requestedBy: string | null;
  requestedAt: string;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  bytesDone: number;
  bytesTotal: number | null;
  rowsRead: number;
  rowsApplied: number;
  rowsExpected: number | null;
  error: string | null;
  snapshotId: string | null;
  snapshotDate: string | null;
  /** The snapshot's counts, for a run that applied it (null otherwise). */
  rowsTotal: number | null;
  rowsNew: number | null;
  rowsChanged: number | null;
  rowsRemoved: number | null;
  warnings: Record<string, number>;
}

export interface SyncStatus {
  /** The run queued or working now, else the newest run; null before any run. */
  current: SyncRunView | null;
  runs: SyncRunView[];
}

/** True when a run in a working phase stopped writing (its worker died). */
export function isStale(
  row: Pick<RunRow, "phase" | "updatedAt" | "requestedAt">,
  now: Date,
): boolean {
  if (row.phase === "queued") return now.getTime() - row.requestedAt.getTime() > QUEUED_STALE_MS;
  return isActive(row.phase) && now.getTime() - row.updatedAt.getTime() > STALE_RUN_MS;
}

function toView(row: RunWithSnapshot, now: Date): SyncRunView {
  const stale = isStale(row, now);
  const phase = (stale ? "failed" : row.phase) as RunPhase;
  const applied = phase === "done";
  return {
    id: row.id,
    trigger: row.trigger as RunTrigger,
    phase,
    active: isActive(phase),
    requestedBy: row.requestedBy,
    requestedAt: row.requestedAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    bytesDone: row.bytesDone,
    bytesTotal: row.bytesTotal,
    rowsRead: row.rowsRead,
    rowsApplied: row.rowsApplied,
    rowsExpected: row.rowsExpected,
    error: stale ? "stale" : row.error,
    snapshotId: row.snapshotId,
    snapshotDate: row.snapshotDate,
    rowsTotal: applied ? row.rowsTotal : null,
    rowsNew: applied ? row.rowsNew : null,
    rowsChanged: applied ? row.rowsChanged : null,
    rowsRemoved: applied ? row.rowsRemoved : null,
    warnings: applied ? ((row.warnings ?? {}) as Record<string, number>) : {},
  };
}

/** The admin page: the current run and the history, newest first (companydir.sync). */
export async function listSyncRuns(
  db: Db,
  ctx: ActorContext,
  input: { limit?: number } = {},
  deps: { now?: () => Date } = {},
): Promise<SyncStatus> {
  authorize(ctx, PERMISSION);
  const limit = z.number().int().min(1).max(200).default(52).parse(input.limit);
  const now = (deps.now ?? (() => new Date()))();
  const runs = (await selectRuns(db, limit)).map((r) => toView(r, now));
  return { current: runs.find((r) => r.active) ?? runs[0] ?? null, runs };
}

async function failStale(db: Db, now: Date): Promise<number> {
  return failStaleRuns(db, {
    activeBefore: new Date(now.getTime() - STALE_RUN_MS),
    queuedBefore: new Date(now.getTime() - QUEUED_STALE_MS),
    now,
  });
}

const requesterOf = (ctx: ActorContext) =>
  ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null);

/**
 * Writes the queued run, its audit row and the outbox event in one
 * transaction. Conflict `sync_running` while another run is queued or working.
 */
async function queueRun(
  db: Db,
  ctx: ActorContext,
  run: { trigger: "manual" | "upload"; fileId?: string },
  audit: { action: string; after: JsonObject },
  now: Date,
): Promise<{ status: "queued"; runId: string }> {
  await failStale(db, now);
  const runId = newId(now);
  const requestedBy = requesterOf(ctx);
  await db.transaction(async (tx) => {
    const inserted = await insertRun(tx, {
      id: runId,
      trigger: run.trigger,
      phase: "queued",
      requestedBy,
      requestedAt: now,
      updatedAt: now,
      fileId: run.fileId ?? null,
    });
    if (!inserted) throw new Conflict("sync_running");
    await recordAudit(tx, ctx, {
      action: audit.action,
      entityType: "companydir_sync_run",
      entityId: runId,
      after: audit.after,
    });
    await emit(tx, ctx, {
      type: SYNC_REQUESTED,
      aggregateType: "companydir_sync_run",
      aggregateId: runId,
      payload: { runId, manual: true, requestedBy },
    });
  });
  return { status: "queued", runId };
}

/** "Run Import Now" (companydir.sync): a queued run, audited, handed to the worker. */
export async function requestSync(
  db: Db,
  ctx: ActorContext,
  deps: { now?: () => Date } = {},
): Promise<{ status: "queued"; runId: string }> {
  authorize(ctx, PERMISSION);
  const now = (deps.now ?? (() => new Date()))();
  return queueRun(
    db,
    ctx,
    { trigger: "manual" },
    { action: "companydir.sync.request", after: { trigger: "manual" } },
    now,
  );
}

export const requestUploadSyncSchema = z.object({ fileId: z.uuid() });

/**
 * "Upload Register File" (companydir.sync): the admin's own verified upload
 * (purpose `companydir.register`) is imported like a downloaded file.
 * Conflict `upload_pending` while documents still checks the file.
 */
export async function requestUploadSync(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof requestUploadSyncSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ status: "queued"; runId: string }> {
  authorize(ctx, PERMISSION);
  if (ctx.kind !== "user") throw new Forbidden(PERMISSION);
  const { fileId } = requestUploadSyncSchema.parse(input);
  // The uploader's own companydir file, not rejected (NotFound otherwise)...
  await assertAttachable(db, ctx, { fileIds: [fileId] }, REGISTER_FILES);
  // ...and already checked by the worker.
  const [file] = await describeFiles(db, ctx, { fileIds: [fileId] }, REGISTER_FILES);
  if (!file) throw new Conflict("upload_pending");
  const now = (deps.now ?? (() => new Date()))();
  return queueRun(
    db,
    ctx,
    { trigger: "upload", fileId },
    {
      action: "companydir.sync.upload",
      after: { trigger: "upload", fileId, originalName: file.name, sizeBytes: file.sizeBytes },
    },
    now,
  );
}

type ProgressLog = Pick<Logger, "info" | "warn" | "error">;

/**
 * The run's progress sink: keeps the newest counters and writes them, one
 * UPDATE at a time, on the pool. Never awaited by the import, so a slow or
 * failed write can't hold its transaction or its connection; `finish`
 * waits for the last write, then records the outcome.
 */
export function createRunProgress(
  db: Db,
  runId: string,
  options: { now?: () => Date; log?: ProgressLog; throttleMs?: number; heartbeatMs?: number } = {},
): SyncProgress & {
  finish(patch: RunPatch): Promise<void>;
  /** Resolves when no write is in flight (tests). */
  idle(): Promise<void>;
} {
  const now = options.now ?? (() => new Date());
  const throttle = options.throttleMs ?? THROTTLE_MS;
  const pending: RunPatch = {};
  const counts = { phase: "", bytesDone: 0, rowsRead: 0, rowsApplied: 0 };
  let lastWrite = 0;
  let inflight: Promise<void> | null = null;
  let dirty = false;

  // Set once a write finds the run no longer active (marked stale): stop writing.
  let detached = false;
  const write = () => {
    if (detached) return;
    if (inflight) {
      dirty = true;
      return;
    }
    const at = now();
    lastWrite = at.getTime();
    const patch = { ...pending, updatedAt: at };
    inflight = updateRun(db, runId, patch)
      .then((active) => {
        if (active) return;
        detached = true;
        options.log?.warn({ runId }, "company register run no longer active: progress stopped");
      })
      .catch((error: unknown) =>
        options.log?.warn({ err: error, runId }, "company register progress not written"),
      )
      .finally(() => {
        inflight = null;
        if (dirty) {
          dirty = false;
          write();
        }
      });
  };
  const soon = () => {
    if (now().getTime() - lastWrite >= throttle) write();
  };
  const heartbeat = setInterval(soon, options.heartbeatMs ?? HEARTBEAT_MS);
  heartbeat.unref?.();
  const idle = async () => {
    while (inflight) await inflight;
  };

  return {
    phase(phase) {
      if (phase === counts.phase) return;
      counts.phase = phase;
      pending.phase = phase;
      options.log?.info(
        {
          runId,
          phase,
          bytes: counts.bytesDone,
          rowsRead: counts.rowsRead,
          rowsApplied: counts.rowsApplied,
        },
        "company register sync phase",
      );
      write();
    },
    snapshot(snapshotId) {
      pending.snapshotId = snapshotId;
      write();
    },
    bytes(done, total) {
      counts.bytesDone = done;
      pending.bytesDone = done;
      if (total !== null) pending.bytesTotal = total;
      soon();
    },
    rows(read, applied) {
      counts.rowsRead = read;
      counts.rowsApplied = applied;
      pending.rowsRead = read;
      pending.rowsApplied = applied;
      soon();
    },
    async finish(patch) {
      clearInterval(heartbeat);
      await idle();
      const at = now();
      const final = { ...pending, error: null, ...patch, updatedAt: at, finishedAt: at };
      // Retried: a run left active would refuse every import until it went stale.
      for (let attempt = 1; ; attempt += 1) {
        try {
          if (!(await finishRun(db, runId, final))) {
            options.log?.warn({ runId }, "company register run already finished");
          }
          break;
        } catch (error) {
          if (attempt >= 3) throw error;
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        }
      }
      options.log?.info(
        {
          runId,
          phase: patch.phase,
          bytes: counts.bytesDone,
          rowsRead: patch.rowsRead ?? counts.rowsRead,
          rowsApplied: patch.rowsApplied ?? counts.rowsApplied,
          error: patch.error ?? undefined,
        },
        "company register sync finished",
      );
    },
    idle,
  };
}

export interface RunDeps {
  source: RegisterSource;
  storage: ObjectStorage;
  tmpDir: string;
  now?: () => Date;
  log?: ProgressLog;
  maxRowChangePct?: number;
  throttleMs?: number;
}

export interface RunOutcome {
  runId: string;
  trigger: RunTrigger;
  phase: RunPhase;
  error?: string;
  report?: SyncReport;
}

const PHASE_OF: Record<SyncReport["outcome"], RunPhase> = {
  applied: "done",
  unchanged: "unchanged",
  rejected: "rejected",
};

/** A short, data-free reason for a failed run. */
function failureOf(error: unknown): string {
  if (error instanceof SourceFailed) return `download_failed: ${error.detail}`;
  if (error instanceof NotFound) return "file_missing";
  return "internal_error";
}

/**
 * Runs one claimed run to its end, as the worker on the requester's behalf;
 * never throws (the run row holds the failure).
 */
async function executeRun(db: Db, run: RunRow, deps: RunDeps): Promise<RunOutcome> {
  const now = deps.now ?? (() => new Date());
  const actor = systemActor("worker:companydir", [PERMISSION], {
    requestId: newId(),
    ...(run.requestedBy ? { onBehalfOf: run.requestedBy } : {}),
  });
  const progress = createRunProgress(db, run.id, {
    now,
    log: deps.log,
    throttleMs: deps.throttleMs,
  });
  const options = { now, progress, maxRowChangePct: deps.maxRowChangePct };
  const trigger = run.trigger as RunTrigger;
  try {
    let report: SyncReport;
    if (trigger === "upload" && run.fileId) {
      progress.phase("downloading");
      const path = join(deps.tmpDir, `asp-upload-${newId()}.xlsx`);
      try {
        const file = await copyStoredFileTo(db, actor, deps.storage, {
          fileId: run.fileId,
          ownerModule: REGISTER_FILES.ownerModule,
          permission: PERMISSION,
          maxBytes: MAX_REGISTER_UPLOAD_BYTES,
          toPath: path,
          onBytes: (done, total) => progress.bytes(done, total),
        });
        report = await importRegisterFile(
          db,
          actor,
          { path, sha256: file.sha256, source: null, fileId: run.fileId },
          options,
        );
      } finally {
        await rm(path, { force: true });
      }
    } else {
      report = await syncFromSource(db, actor, deps.source, { tmpDir: deps.tmpDir, ...options });
    }
    const phase = PHASE_OF[report.outcome];
    const error =
      report.outcome === "rejected"
        ? `${report.rejectReason}${report.rejectDetail ? `: ${report.rejectDetail}` : ""}`.slice(
            0,
            300,
          )
        : null;
    await progress.finish({
      phase,
      error,
      snapshotId: report.snapshotId,
      ...(report.outcome === "applied"
        ? { rowsRead: report.rowsTotal ?? 0, rowsApplied: report.rowsTotal ?? 0 }
        : {}),
    });
    return { runId: run.id, trigger, phase, ...(error ? { error } : {}), report };
  } catch (thrown) {
    const error = failureOf(thrown);
    deps.log?.warn({ err: thrown, runId: run.id, reason: error }, "company register sync failed");
    await progress
      .finish({ phase: "failed", error })
      .catch((finishError: unknown) =>
        deps.log?.error(
          { err: finishError, runId: run.id },
          "company register run not finished: it stays active until it goes stale",
        ),
      );
    return { runId: run.id, trigger, phase: "failed", error };
  }
}

/**
 * The worker's `companydir.sync` job: fails runs that went quiet, takes the
 * requested run (or the oldest queued one), or for the schedule starts its
 * own, and runs it; then any run queued meanwhile. `skipped` when there is
 * nothing to run (another run is working, or the request was handled).
 */
export async function runSyncJob(
  db: Db,
  ctx: ActorContext,
  deps: RunDeps,
  job: { runId?: string; scheduled: boolean },
): Promise<RunOutcome[] | { outcome: "skipped" }> {
  authorize(ctx, PERMISSION);
  const now = deps.now ?? (() => new Date());
  await failStale(db, now());
  const start = async (): Promise<RunPatch> => {
    const at = now();
    const last = await lastAppliedSnapshot(db);
    return {
      phase: "checking",
      startedAt: at,
      updatedAt: at,
      rowsExpected: last?.rowsTotal ?? null,
    };
  };
  let run: RunRow | null = null;
  if (job.runId && z.uuid().safeParse(job.runId).success) {
    run = await claimRun(db, job.runId, await start());
  }
  run ??= await claimNextQueued(db, await start());
  if (!run && job.scheduled) {
    const id = newId();
    const patch = await start();
    if (await insertRun(db, { id, trigger: "schedule", requestedAt: patch.startedAt!, ...patch })) {
      run = await selectRun(db, id);
    }
  }
  if (!run) return { outcome: "skipped" };
  const outcomes: RunOutcome[] = [];
  for (let i = 0; run && i < MAX_RUNS_PER_JOB; i += 1) {
    deps.log?.info({ runId: run.id, trigger: run.trigger }, "company register sync started");
    outcomes.push(await executeRun(db, run, deps));
    run = await claimNextQueued(db, await start());
  }
  return outcomes;
}
