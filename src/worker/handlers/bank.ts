import type { Job } from "pg-boss";
import { z } from "zod";

import {
  commitBankImport,
  failBankImport,
  ingestBankImport,
  runMatching,
  type StatementFileParser,
} from "@/modules/bank";
import type { ObjectStorage } from "@/modules/documents";
import { actorOnBehalfOf } from "@/modules/identity";
import { systemActor } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { DomainError } from "@/platform/problem";

/**
 * Bank statement jobs (M3 phase 4, docs/ARCHITECTURE.md section 3.5). The
 * parse runs as the worker with only `bank.import` and is not retried (the
 * same bytes give the same answer); the commit runs on the requesting user's
 * behalf with their permissions as they are now.
 */
const ingestSchema = z.object({ eventId: z.uuid(), payload: z.object({ importId: z.uuid() }) });
const commitSchema = z.object({
  eventId: z.uuid(),
  payload: z.object({ importId: z.uuid(), userId: z.uuid() }),
});

type JobLike = Pick<Job<unknown>, "data" | "retryCount">;

export interface BankJobDeps {
  storage: ObjectStorage;
  parsers: readonly StatementFileParser[];
}

/** The worker's own identity for import bookkeeping, also when the user's actor is gone. */
const importWorker = (requestId: string) =>
  systemActor("worker:bank.import", ["bank.import"], { requestId });

export function ingestBankFileHandler(db: Db, deps: BankJobDeps, retryLimit: number) {
  return async (job: JobLike) => {
    const { eventId, payload } = ingestSchema.parse(job.data);
    const ctx = importWorker(eventId);
    try {
      return await ingestBankImport(db, ctx, deps.storage, deps.parsers, payload);
    } catch (error) {
      // pg-boss gives up after this attempt: the screen must stop waiting.
      if (job.retryCount >= retryLimit)
        await failBankImport(db, ctx, payload.importId, "ingest_failed");
      throw error;
    }
  };
}

export function commitBankImportHandler(db: Db, deps: BankJobDeps, retryLimit: number) {
  return async (job: JobLike) => {
    const { eventId, payload } = commitSchema.parse(job.data);
    const ctx = await actorOnBehalfOf(db, {
      userId: payload.userId,
      job: "bank.import",
      requestId: eventId,
      now: new Date(),
    });
    if (!ctx) {
      await failBankImport(db, importWorker(eventId), payload.importId, "user_inactive");
      return "failed" as const;
    }
    try {
      return await commitBankImport(db, ctx, deps.storage, deps.parsers, payload);
    } catch (error) {
      // A refusal (permission, archived account) won't change on retry; anything else retries.
      if (error instanceof DomainError) {
        await failBankImport(db, importWorker(eventId), payload.importId, error.code);
        return "failed" as const;
      }
      if (job.retryCount >= retryLimit)
        await failBankImport(db, importWorker(eventId), payload.importId, "commit_failed");
      throw error;
    }
  };
}

const matchSchema = commitSchema;

/**
 * Matches a committed import's new lines (`bank.match`). Suggestions are
 * written as the worker (it reads payers and statements only); rule 1 is
 * applied on the committer's behalf, with their permissions as they are now,
 * or left as a suggestion when they are gone or may not record payments.
 */
export function matchBankLinesHandler(db: Db) {
  return async (job: JobLike) => {
    const { eventId, payload } = matchSchema.parse(job.data);
    const ctx = systemActor("worker:bank.match", ["bank.match", "billing.read", "register.read"], {
      requestId: eventId,
    });
    const auto = await actorOnBehalfOf(db, {
      userId: payload.userId,
      job: "bank.match",
      requestId: eventId,
      now: new Date(),
    });
    return runMatching(db, ctx, { importId: payload.importId }, { auto });
  };
}
