import type { Job } from "pg-boss";
import { z } from "zod";

import { type ObjectStorage, verifyUpload } from "@/modules/documents";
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
