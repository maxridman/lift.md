import type { Job } from "pg-boss";
import { z } from "zod";

import type { ObjectStorage } from "@/modules/documents";
import { actorOnBehalfOf } from "@/modules/identity";
import {
  commitRegisterImport,
  failImportCommit,
  failImportValidation,
  type RegisterDeps,
  validateRegisterImport,
} from "@/modules/register";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { DomainError } from "@/platform/problem";

/**
 * Register import jobs (docs/ARCHITECTURE.md section 3.5). The dry run runs
 * as the worker with only `register.import`; the commit runs on the
 * requesting user's behalf with their permissions as they are now.
 */
const validateSchema = z.object({ eventId: z.uuid(), payload: z.object({ batchId: z.uuid() }) });
const commitSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ batchId: z.uuid(), userId: z.uuid() }),
});

type JobLike = Pick<Job<unknown>, "data" | "retryCount">;

/** The worker's own identity for batch bookkeeping, also when the user's actor is gone. */
const importWorker = (requestId: string) =>
  systemActor("worker:register.import", ["register.import"], { requestId });

export function validateImportHandler(db: Db, storage: ObjectStorage, retryLimit: number) {
  return async (job: JobLike) => {
    const { eventId, payload } = validateSchema.parse(job.data);
    const ctx = importWorker(eventId);
    try {
      return await validateRegisterImport(db, ctx, storage, payload);
    } catch (error) {
      // pg-boss gives up after this attempt: the screen must stop waiting.
      if (job.retryCount >= retryLimit) await failImportValidation(db, ctx, payload.batchId);
      throw error;
    }
  };
}

export function commitImportHandler(db: Db, retryLimit: number, deps: RegisterDeps) {
  return async (job: JobLike) => {
    const { eventId, payload } = commitSchema.parse(job.data);
    const ctx = await actorOnBehalfOf(db, {
      userId: payload.userId,
      job: "register.import",
      requestId: eventId,
      now: new Date(),
    });
    if (!ctx) {
      await failImportCommit(db, importWorker(eventId), payload.batchId, "user_inactive");
      return "failed" as const;
    }
    try {
      return await commitRegisterImport(db, ctx, payload, deps);
    } catch (error) {
      // A refusal (permission, conflict) won't change on retry; anything else retries.
      if (error instanceof DomainError) {
        await failImportCommit(db, importWorker(eventId), payload.batchId, error.code);
        return "failed" as const;
      }
      if (job.retryCount >= retryLimit)
        await failImportCommit(db, importWorker(eventId), payload.batchId, "commit_failed");
      throw error;
    }
  };
}
