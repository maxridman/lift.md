import { and, eq, isNotNull, isNull, lt, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { inboundUpdate } from "./schema";

/** Data access for telegram.inbound_update; only the telegram services call it. */
export async function insertUpdate(
  tx: DbExecutor,
  updateId: number,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const rows = await tx
    .insert(inboundUpdate)
    .values({ updateId, payload })
    .onConflictDoNothing()
    .returning({ updateId: inboundUpdate.updateId });
  return rows.length === 1;
}

export async function lockUpdate(
  tx: DbExecutor,
  updateId: number,
): Promise<{ payload: unknown; processedAt: Date | null } | undefined> {
  const [row] = await tx
    .select({ payload: inboundUpdate.payload, processedAt: inboundUpdate.processedAt })
    .from(inboundUpdate)
    .where(eq(inboundUpdate.updateId, updateId))
    .for("update");
  return row;
}

export async function finishUpdate(
  tx: DbExecutor,
  updateId: number,
  outcome: string,
  at: Date,
): Promise<void> {
  await tx
    .update(inboundUpdate)
    .set({ processedAt: at, outcome })
    .where(eq(inboundUpdate.updateId, updateId));
}

/** Serializes the work on one chat (messages of a chat are handled in order). */
export async function lockChat(tx: DbExecutor, tgChatId: number): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('telegram.chat'), hashtext(${String(tgChatId)}))`,
  );
}

/** Clears the payloads processed before `before` (30 days; the row stays as the dedup key). */
export async function clearOldPayloads(tx: DbExecutor, before: Date): Promise<number> {
  const rows = await tx
    .update(inboundUpdate)
    .set({ payload: null })
    .where(
      and(
        isNotNull(inboundUpdate.processedAt),
        lt(inboundUpdate.processedAt, before),
        isNotNull(inboundUpdate.payload),
      ),
    )
    .returning({ updateId: inboundUpdate.updateId });
  return rows.length;
}

export async function countUnprocessed(tx: DbExecutor): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(inboundUpdate)
    .where(isNull(inboundUpdate.processedAt));
  return row?.n ?? 0;
}
