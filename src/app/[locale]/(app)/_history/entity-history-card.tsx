import { EntityHistory, type HistoryQuery } from "@/modules/audit/ui/entity-history";
import { type ActorContext, can } from "@/platform/actor";

import { loadHistoryAction } from "./actions";
import { loadHistoryPage } from "./page-loader";

/** The history card under an entity page; nothing for people without `audit.read`. */
export async function EntityHistoryCard({
  actor,
  query,
}: {
  actor: ActorContext;
  query: HistoryQuery;
}) {
  if (!can(actor, "audit.read")) return null;
  const initial = await loadHistoryPage(actor, query);
  // Keyed by the newest row: a change on this page refreshes it, and the card starts over with it.
  return (
    <EntityHistory
      key={initial.items[0]?.id ?? "empty"}
      initial={initial}
      query={query}
      load={loadHistoryAction}
    />
  );
}
