import type { Job } from "pg-boss";
import { z } from "zod";

import {
  eraseFile,
  type MalwareScanner,
  type ObjectStorage,
  rescanFiles,
  type OnInfected,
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

/** In the verdict's transaction: everyone who watches jobs hears of an infected file. */
const alertInfected: OnInfected = async (tx, found) => {
  const ctx = systemActor("worker:documents.scan", ["admin.jobs.read"], {
    requestId: found.fileId,
  });
  await notifyPermissionHolders(tx, ctx, {
    template: "documents.file.infected",
    data: { ownerModule: found.ownerModule, signature: found.signature },
  });
};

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
    const result = await scanFile(
      db,
      { ...deps, onInfected: alertInfected },
      { fileId: payload.fileId, eventId },
    );
    return result.outcome;
  };
}

const rescanSchema = z.object({ after: z.uuid().optional() }).catch({});

/** `documents.rescan`: one batch of older files; answers the cursor of the next batch. */
export function rescanHandler(db: Db, deps: { storage: ObjectStorage; scanner?: MalwareScanner }) {
  return async (job: Pick<Job<unknown>, "id" | "data">) => {
    const { after } = rescanSchema.parse(job.data ?? {});
    const run = await rescanFiles(
      db,
      { ...deps, onInfected: alertInfected },
      { requestId: job.id, after },
    );
    return {
      scanned: run.scanned,
      failed: run.failed,
      infected: run.infected.length,
      next: run.next,
    };
  };
}

/** `documents.erase-file` (ADR-111): deletes a purged file's bytes; a storage error is thrown, so pg-boss retries. */
export function eraseFileHandler(db: Db, storage: ObjectStorage) {
  return async (job: Pick<Job<unknown>, "data">) => {
    const { eventId, payload } = messageSchema.parse(job.data);
    return eraseFile(db, storage, { fileId: payload.fileId, eventId });
  };
}
