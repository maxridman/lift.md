import { lt } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { launchUse } from "./schema";

/**
 * Records a launch's first use; false when the hash was already used.
 * Deletes uses older than `forgetBefore` first (they can't be replayed: the
 * launch itself is refused as stale long before).
 */
export async function claimLaunch(
  tx: DbExecutor,
  row: { hash: string; tgUserId: number; at: Date; forgetBefore: Date },
): Promise<boolean> {
  await tx.delete(launchUse).where(lt(launchUse.usedAt, row.forgetBefore));
  const inserted = await tx
    .insert(launchUse)
    .values({ hash: row.hash, tgUserId: row.tgUserId, usedAt: row.at })
    .onConflictDoNothing()
    .returning({ hash: launchUse.hash });
  return inserted.length === 1;
}
