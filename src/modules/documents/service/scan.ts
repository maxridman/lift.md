import { recordAudit } from "@/modules/audit";
import { type ActorContext, systemActor } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit, markProcessed } from "@/platform/outbox";

import { lockFileForScan, selectFile, selectUnscanned, setScanStatus } from "../db/files";
import type { MalwareScanner, ObjectStorage } from "../ports";

/**
 * Malware scanning (ADR-023, ADR-063). A file whose bytes came from a person
 * or another system is stored `not_scanned` and is not served until
 * `documents.scan-file` has scanned it:
 *
 * - `clean`: served from now on.
 * - `infected`: never served or read again; its bytes are deleted; the
 *   worker alerts the administrators.
 * - no scanner configured (`CLAMD_URL` unset, local and CI): `skipped`, the
 *   behaviour before M5, so a deployment without ClamAV keeps working; the
 *   rescan scans these once a scanner exists.
 * - the scanner fails (down, timeout, a limit): the error is thrown for
 *   pg-boss to retry; the file stays unserved.
 */
export const FILE_STORED = "documents.file.stored.v1";
export const SCAN_SUBSCRIBER = "documents.scan-file";
export const RESCAN_QUEUE = "documents.rescan";
/**
 * A file became servable (`clean`, or `skipped` without a scanner): its
 * owner module may now send its bytes on (M5 phase 6: voice notes to
 * speech-to-text). Payload `{ fileId, ownerModule }`.
 */
export const FILE_SCANNED = "documents.file.scanned.v1";

async function announceServable(
  tx: DbExecutor,
  ctx: ActorContext,
  fileId: string,
  ownerModule: string,
): Promise<void> {
  await emit(tx, ctx, {
    type: FILE_SCANNED,
    aggregateType: "file",
    aggregateId: fileId,
    payload: { fileId, ownerModule },
  });
}

/** Queues the scan of a stored file, in the caller's transaction. */
export async function queueScan(tx: DbExecutor, ctx: ActorContext, fileId: string): Promise<void> {
  await emit(tx, ctx, {
    type: FILE_STORED,
    aggregateType: "file",
    aggregateId: fileId,
    payload: { fileId },
  });
}

/** Called in the verdict's transaction for an infected file (the worker writes the admin bell). */
export type OnInfected = (
  tx: DbExecutor,
  found: { fileId: string; ownerModule: string; signature: string },
) => Promise<void>;

interface ScanDeps {
  storage: ObjectStorage;
  scanner?: MalwareScanner;
  onInfected?: OnInfected;
}

export type ScanOutcome =
  | { outcome: "clean" | "skipped" | "duplicate" | "gone" }
  | { outcome: "infected"; fileId: string; signature: string; ownerModule: string };

async function scanOne(
  db: Db,
  deps: ScanDeps,
  fileId: string,
  options: { eventId?: string; requestId: string; only: readonly string[] },
): Promise<ScanOutcome> {
  const row = await selectFile(db, fileId);
  if (!row || row.uploadStatus !== "verified" || !options.only.includes(row.scanStatus)) {
    if (options.eventId) {
      await db.transaction((tx) => markProcessed(tx, SCAN_SUBSCRIBER, options.eventId!));
    }
    return { outcome: "gone" };
  }
  // Outside any transaction: a 200 MB video takes a while to scan.
  const verdict = deps.scanner
    ? await deps.scanner.scan(await deps.storage.getStream(row.objectKey))
    : null;
  const actor = systemActor("worker:documents.scan", [], {
    requestId: options.requestId,
    ...(row.uploadedBy ? { onBehalfOf: row.uploadedBy } : {}),
  });
  const result = await db.transaction(async (tx): Promise<ScanOutcome> => {
    if (options.eventId && !(await markProcessed(tx, SCAN_SUBSCRIBER, options.eventId))) {
      return { outcome: "duplicate" };
    }
    const locked = await lockFileForScan(tx, fileId);
    if (!locked || !options.only.includes(locked.scanStatus)) return { outcome: "gone" };
    if (!verdict) {
      if (locked.scanStatus === "not_scanned") {
        await setScanStatus(tx, fileId, "skipped");
        await announceServable(tx, actor, fileId, locked.ownerModule);
      }
      return { outcome: "skipped" };
    }
    await setScanStatus(tx, fileId, verdict.status);
    // A legacy `skipped` file was already servable; only a file that just became so is announced.
    if (verdict.status === "clean" && locked.scanStatus === "not_scanned") {
      await announceServable(tx, actor, fileId, locked.ownerModule);
    }
    await recordAudit(tx, actor, {
      action: verdict.status === "clean" ? "documents.file.scan" : "documents.file.infected",
      entityType: "file",
      entityId: fileId,
      before: { scanStatus: locked.scanStatus },
      after:
        verdict.status === "clean"
          ? { scanStatus: "clean" }
          : { scanStatus: "infected", signature: verdict.signature },
    });
    return verdict.status === "clean"
      ? { outcome: "clean" }
      : {
          outcome: "infected",
          fileId,
          signature: verdict.signature,
          ownerModule: locked.ownerModule,
        };
  });
  // An infected file is never served again; its bytes are not kept.
  if (result.outcome === "infected")
    await deps.storage.delete(row.objectKey).catch(() => undefined);
  return result;
}

/** Worker handler for `documents.file.stored.v1` (the file was authorized when stored). */
export async function scanFile(
  db: Db,
  deps: ScanDeps,
  job: { fileId: string; eventId: string },
): Promise<ScanOutcome> {
  return scanOne(db, deps, job.fileId, {
    eventId: job.eventId,
    requestId: job.eventId,
    only: ["not_scanned"],
  });
}

/**
 * `documents.rescan`: scans one batch of files stored before the scanner
 * was configured (`skipped`) or whose scan job was lost (`not_scanned`),
 * in id order after the cursor. A file that fails (its object missing, the
 * scanner down for it) is counted and left unserved; the batch goes on.
 * Answers the cursor of the next batch, or null when this was the last.
 * Without a scanner it does nothing.
 */
export async function rescanFiles(
  db: Db,
  deps: ScanDeps,
  options: { requestId: string; after?: string; limit?: number },
): Promise<{
  scanned: number;
  failed: number;
  infected: Extract<ScanOutcome, { outcome: "infected" }>[];
  next: string | null;
}> {
  if (!deps.scanner) return { scanned: 0, failed: 0, infected: [], next: null };
  const limit = options.limit ?? 50;
  const rows = await selectUnscanned(db, ["skipped", "not_scanned"], {
    after: options.after,
    limit,
  });
  const infected: Extract<ScanOutcome, { outcome: "infected" }>[] = [];
  let failed = 0;
  for (const { id } of rows) {
    try {
      const result = await scanOne(db, deps, id, {
        requestId: options.requestId,
        only: ["skipped", "not_scanned"],
      });
      if (result.outcome === "infected") infected.push(result);
    } catch {
      failed += 1;
    }
  }
  return {
    scanned: rows.length - failed,
    failed,
    infected,
    next: rows.length === limit ? rows[rows.length - 1]!.id : null,
  };
}
