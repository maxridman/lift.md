import type { Job } from "pg-boss";
import { z } from "zod";

import {
  type MalwareScanner,
  type ObjectStorage,
  rescanFiles,
  type ScanOutcome,
  scanFile,
  verifyUpload,
} from "@/modules/documents";
import { notifyPermissionHolders } from "@/modules/notifications";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

const messageSchema = z.object({ eventId: z.uuid(), payload: z.object({ fileId: z.uuid() }) });

/**
 * `documents.upload.verify`: checks a direct upload's stored size, SHA-256
 * and magic bytes (ADR-022). A storage error is thrown, so pg-boss retries;
 * after the last retry the file stays pending, is never served, and the
 * hourly sweep rejects it.
 */
export function verifyUploadHandler(db: Db, storage: ObjectStorage, retryLimit: number) {
  return async (job: Pick<Job<unknown>, "data" | "retryCount">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return verifyUpload(db, storage, {
      fileId: payload.fileId,
      eventId,
      lastAttempt: job.retryCount >= retryLimit,
    });
  };
}

/** Tells everyone who watches jobs that a file was found infected (its bytes are deleted). */
async function alertInfected(db: Db, found: Extract<ScanOutcome, { outcome: "infected" }>) {
  const ctx = systemActor("worker:documents.scan", ["admin.jobs.read"], {
    requestId: found.fileId,
  });
  await db.transaction((tx) =>
    notifyPermissionHolders(tx, ctx, {
      template: "documents.file.infected",
      data: { ownerModule: found.ownerModule, signature: found.signature },
    }),
  );
}

/**
 * `documents.scan-file` (ADR-063): scans a stored file before anyone is
 * served it. A scanner error is thrown, so pg-boss retries; the file stays
 * unserved meanwhile and after the last retry (the dead letter is kept).
 */
export function scanFileHandler(
  db: Db,
  deps: { storage: ObjectStorage; scanner?: MalwareScanner },
) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    const result = await scanFile(db, deps, { fileId: payload.fileId, eventId });
    if (result.outcome === "infected") await alertInfected(db, result);
    return result.outcome;
  };
}

const rescanSchema = z.object({ after: z.uuid().optional() }).catch({});

/** `documents.rescan`: one batch of older files; answers the cursor of the next batch. */
export function rescanHandler(db: Db, deps: { storage: ObjectStorage; scanner?: MalwareScanner }) {
  return async (job: Pick<Job<unknown>, "id" | "data">) => {
    const { after } = rescanSchema.parse(job.data ?? {});
    const run = await rescanFiles(db, deps, { requestId: job.id, after });
    for (const found of run.infected) await alertInfected(db, found);
    return {
      scanned: run.scanned,
      failed: run.failed,
      infected: run.infected.length,
      next: run.next,
    };
  };
}
