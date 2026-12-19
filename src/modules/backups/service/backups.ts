import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import { type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { logger } from "@/platform/logger";
import { NotFound } from "@/platform/problem";

import { type BackupStatus, backupStatus, dumpDate } from "../engine/dumps";
import type { BackupArchive } from "../ports";

/**
 * Administration > Backups (ADR-096): the nightly off-site dumps and a
 * download link. Global Admin only (`backups.download` is in no role).
 * Restoring is never done from the app (docs/runbooks/restore.md).
 */
const DOWNLOAD = "backups.download" as const;

export type BackupsView =
  | ({ configured: true; reachable: true } & BackupStatus)
  | { configured: true; reachable: false }
  | { configured: false };

export async function listBackups(
  ctx: ActorContext,
  archive: BackupArchive | null,
  now: Date = new Date(),
): Promise<BackupsView> {
  authorize(ctx, DOWNLOAD);
  if (!archive) return { configured: false };
  let objects;
  try {
    objects = await archive.listDumps();
  } catch (error) {
    // R2 down or the token revoked: the page says so instead of failing.
    logger().warn(
      { err: error instanceof Error ? error.name : "unknown", requestId: ctx.requestId },
      "backup archive could not be listed",
    );
    return { configured: true, reachable: false };
  }
  return { configured: true, reachable: true, ...backupStatus(objects, archive.prefix, now) };
}

const keySchema = z.string().min(1).max(300);

/**
 * A 5-minute link to one sealed dump. The file stays encrypted: without
 * BACKUP_ENCRYPTION_KEY (kept by Max outside the app) it cannot be read.
 * Every download is audited and announced to every holder of the permission.
 */
export async function backupDownloadUrl(
  db: DbExecutor,
  ctx: ActorContext,
  archive: BackupArchive | null,
  input: { key: unknown },
): Promise<string> {
  authorize(ctx, DOWNLOAD);
  const key = keySchema.parse(input.key);
  const date = archive ? dumpDate(key, archive.prefix) : null;
  if (!archive || !date) throw new NotFound();
  const known = (await archive.listDumps()).some((o) => o.key === key);
  if (!known) throw new NotFound();
  // Signing is local (no request to R2); done first so an audited download always has a link.
  const url = await archive.downloadUrl(key);
  await inTransaction(db, async (tx) => {
    await recordAudit(tx, ctx, {
      action: "backups.dump.downloaded",
      entityType: "backup_dump",
      entityId: key,
    });
    await notifyPermissionHolders(tx, ctx, {
      template: "backups.dump.downloaded",
      data: { date },
    });
  });
  return url;
}
