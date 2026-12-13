import { describeClients } from "@/modules/register";
import type { ThreadSummary } from "@/modules/mail";
import type { ThreadItem } from "@/modules/mail/ui/types";
import { type ActorContext, can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/** Client names for linked threads; empty without `register.read` (no client is shown then). */
export async function clientNames(
  db: Db,
  actor: ActorContext,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || !can(actor, "register.read")) return new Map();
  const labels = await describeClients(db, actor, { ids: unique });
  return new Map(labels.map((l) => [l.id, l.name]));
}

/** A thread summary as the screens take it (dates as strings, client names resolved). */
export function threadItem(t: ThreadSummary, names: Map<string, string>): ThreadItem {
  const clients = t.clientIds.flatMap((id) => {
    const name = names.get(id);
    return name ? [{ id, name }] : [];
  });
  return {
    id: t.id,
    subject: t.subject,
    lastMessageAt: t.lastMessageAt.toISOString(),
    status: t.status,
    unread: t.unread,
    messages: t.messages,
    snippet: t.snippet,
    fromName: t.fromName,
    fromAddress: t.fromAddress,
    clients,
    domainOnly: clients.length > 0 && t.domainOnly,
    hasAttachments: t.hasAttachments,
  };
}
