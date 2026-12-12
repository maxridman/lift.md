import { history } from "@/modules/audit";
import type { HistoryPage, HistoryQuery } from "@/modules/audit/ui/entity-history";
import { userNames } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";

export const HISTORY_PAGE = 20;

/**
 * One page of an entity's history with people's names (docs/SECURITY.md
 * section 6). `history` and `userNames` each authorize `audit.read`.
 */
export async function loadHistoryPage(
  actor: ActorContext,
  query: HistoryQuery & { cursor?: string | null },
): Promise<HistoryPage> {
  const db = getDb();
  const page = await history(actor, { ...query, limit: HISTORY_PAGE }, db);
  const ids = page.items.flatMap((r) => [r.actorId, r.onBehalfOf]).filter((id) => id !== null);
  const names = await userNames(db, actor, ids);
  return {
    items: page.items.map((r) => ({
      id: String(r.id),
      at: r.occurredAt.toISOString(),
      by: r.actorId ? (names.get(r.actorId) ?? null) : null,
      onBehalfOf: r.onBehalfOf ? (names.get(r.onBehalfOf) ?? null) : null,
      action: r.action,
      reason: r.reason,
    })),
    nextCursor: page.nextCursor,
  };
}
