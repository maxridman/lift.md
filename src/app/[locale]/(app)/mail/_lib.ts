import { describeClients } from "@/modules/register";
import { listFolder, allows } from "@/modules/files";
import type { OutgoingItem, ThreadSummary } from "@/modules/mail";
import type { OutgoingEntry, SaveTarget, ThreadItem } from "@/modules/mail/ui/types";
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

export function outgoingEntry(o: OutgoingItem): OutgoingEntry {
  return {
    id: o.id,
    to: o.to,
    subject: o.subject,
    snippet: o.snippet,
    files: o.files,
    status: o.status,
    errorCode: o.errorCode,
    requestedAt: o.requestedAt.toISOString(),
  };
}

/** Where this user can save an attachment: My Files, and the shared folders they write to. */
export async function saveTargets(
  db: Db,
  actor: ActorContext,
  myFiles: string,
): Promise<SaveTarget[]> {
  const targets: SaveTarget[] = [];
  if (can(actor, "files.private")) targets.push({ folderId: null, name: myFiles });
  if (can(actor, "files.shared") || can(actor, "files.manage")) {
    const { folders } = await listFolder(db, actor, { space: "shared", folderId: null });
    targets.push(
      ...folders
        .filter((f) => allows(f.level, "write"))
        .map((f) => ({ folderId: f.id, name: f.name })),
    );
  }
  return targets;
}
