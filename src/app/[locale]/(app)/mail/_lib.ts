import { listFolder, allows } from "@/modules/files";
import { listStaff } from "@/modules/identity";
import {
  linkCreatedItem,
  type LinkEntityType,
  listItemThreads,
  listThreadLinks,
  type OutgoingItem,
  type ThreadSummary,
} from "@/modules/mail";
import type { OutgoingEntry, SaveTarget, ThreadDetail, ThreadItem } from "@/modules/mail/ui/types";
import { getRequest } from "@/modules/procurement";
import { getTask } from "@/modules/projects";
import { describeClients, describeElevators } from "@/modules/register";
import { getIdleElevator } from "@/modules/servicing";
import { type ActorContext, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Forbidden, NotFound } from "@/platform/problem";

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

/** Names of the people who read shared inboxes, for assignees; empty without the right. */
export async function inboxStaff(
  db: Db,
  actor: ActorContext,
): Promise<{ value: string; label: string }[]> {
  if (!can(actor, "mail.inbox.read")) return [];
  const staff = await listStaff(db, actor, { permission: "mail.inbox.read" });
  return staff.map((s) => ({ value: s.id, label: s.name }));
}

type ThreadLinkView = ThreadDetail["links"][number];

/** An item's own name and page, when this user may open it; else null. */
async function linkTarget(
  db: Db,
  actor: ActorContext,
  type: LinkEntityType,
  id: string,
): Promise<{ label: string | null; href: string } | null> {
  if (type === "idle_period") {
    if (!can(actor, "servicing.read") || !can(actor, "register.read")) return null;
    const elevatorId = await getIdleElevator(db, actor, { idlePeriodId: id });
    if (!elevatorId) return null;
    const [lift] = await describeElevators(db, actor, { ids: [elevatorId] });
    return { label: lift?.internalCode ?? null, href: `/register/elevators/${elevatorId}` };
  }
  if (type === "purchase_request") {
    if (!can(actor, "procurement.read")) return null;
    const { request } = await getRequest(db, actor, { id });
    return { label: request.number, href: `/procurement/requests/${id}` };
  }
  if (!can(actor, "projects.read")) return null;
  const { task } = await getTask(db, actor, { id });
  return { label: task.title, href: `/projects/${task.projectId}?task=${id}` };
}

/** What was made from a conversation, each named only for those who may open it. */
export async function threadLinks(
  db: Db,
  actor: ActorContext,
  threadId: string,
): Promise<ThreadLinkView[]> {
  const links = await listThreadLinks(db, actor, { threadId });
  return Promise.all(
    links.map(async ({ entityType: type, entityId: id }) => {
      const target = await linkTarget(db, actor, type, id).catch((error: unknown) => {
        if (error instanceof NotFound || error instanceof Forbidden) return null;
        throw error;
      });
      return { type, id, label: target?.label ?? null, href: target?.href ?? null };
    }),
  );
}

/** The conversations these items were made from, by item; only those this user may read. */
export async function mailOrigins(
  db: Db,
  actor: ActorContext,
  entityType: LinkEntityType,
  entityIds: readonly string[],
): Promise<Map<string, { threadId: string; subject: string }>> {
  if (!can(actor, "mail.connect") && !can(actor, "mail.inbox.read")) return new Map();
  const rows = await listItemThreads(db, actor, { entityType, entityIds: [...entityIds] });
  return new Map(rows.map((r) => [r.entityId, { threadId: r.threadId, subject: r.subject }]));
}

/** A thread summary as the screens take it (dates as strings, names resolved). */
export function threadItem(
  t: ThreadSummary,
  names: Map<string, string>,
  staff: Map<string, string> = new Map(),
): ThreadItem {
  const clients = t.clientIds.flatMap((id) => {
    const name = names.get(id);
    return name ? [{ id, name }] : [];
  });
  return {
    id: t.id,
    subject: t.subject,
    lastMessageAt: t.lastMessageAt.toISOString(),
    status: t.status,
    assignee: t.assigneeId ? (staff.get(t.assigneeId) ?? null) : null,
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
    refused: o.refused,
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

/** Makes the item with its own module's service and links it to the conversation, or neither. */
export async function createFromMail<T extends { id: string }>(
  db: DbExecutor,
  ctx: ActorContext,
  threadId: string,
  entityType: LinkEntityType,
  create: (tx: DbExecutor) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const item = await create(tx);
    await linkCreatedItem(tx, ctx, { threadId, entityType, entityId: item.id });
    return item;
  });
}
