import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit, markProcessed } from "@/platform/outbox";

import { markDeleted, selectDeletedKey } from "../db/files";
import type { ObjectStorage } from "../ports";
import { finalKey } from "./uploads";

/**
 * Deleting stored files for good (ADR-111). The owning module calls
 * `purgeFiles` in the transaction that removes its last reference: the row
 * stays as a tombstone without its name (other tables may still point at it)
 * and is served to no one. The bytes go afterwards, in the worker, through
 * the outbox: `eraseFile` throws when the storage fails, so pg-boss retries.
 */
export const FILE_PURGED = "documents.file.purged.v1";
export const ERASE_SUBSCRIBER = "documents.erase-file";

const purgeSchema = z.object({
  fileIds: z.array(z.uuid()).max(1000),
  ownerModule: z.string().regex(/^[a-z]{2,32}$/),
});

/** Marks a module's files as deleted and queues the removal of their bytes; answers how many. */
export async function purgeFiles(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof purgeSchema>,
  permission: PermissionCode,
  now: Date = new Date(),
): Promise<number> {
  authorize(ctx, permission);
  const { fileIds, ownerModule } = purgeSchema.parse(input);
  const purged = await markDeleted(tx, fileIds, ownerModule, now);
  for (const fileId of purged) {
    await recordAudit(tx, ctx, {
      action: "documents.file.purge",
      entityType: "file",
      entityId: fileId,
      before: null,
      after: { ownerModule },
    });
    await emit(tx, ctx, {
      type: FILE_PURGED,
      aggregateType: "file",
      aggregateId: fileId,
      payload: { fileId },
    });
  }
  return purged.length;
}

export type EraseOutcome = "erased" | "duplicate" | "in_use";

/** Worker handler for `documents.file.purged.v1` (the purge was authorized when queued). */
export async function eraseFile(
  db: Db,
  storage: Pick<ObjectStorage, "delete">,
  job: { fileId: string; eventId: string },
): Promise<EraseOutcome> {
  const key = await selectDeletedKey(db, job.fileId);
  if (key) {
    // Deleting an object that is gone succeeds, so a repeated job is harmless.
    await storage.delete(key);
    // An upload rejected late may have left a copy under its final key.
    if (finalKey(key) !== key) await storage.delete(finalKey(key));
  }
  const first = await markProcessed(db, ERASE_SUBSCRIBER, job.eventId);
  if (!key) return "in_use";
  return first ? "erased" : "duplicate";
}
