/**
 * Who may read a mailbox and who may change its mail (ADR-065). One place, so
 * reading, attachments and writing can never disagree.
 */
import { type ActorContext, can } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { Forbidden, NotFound } from "@/platform/problem";

import * as mq from "../db/mailboxes";

export function authorizeAny(ctx: ActorContext, ...permissions: Parameters<typeof can>[1][]) {
  if (!permissions.some((p) => can(ctx, p))) throw new Forbidden(permissions.join("|"));
}

/** May this actor read the mailbox? Personal: its owner; shared: a member with `mail.inbox.read`. */
export async function canRead(
  db: DbExecutor,
  ctx: ActorContext,
  m: mq.MailboxRow,
): Promise<boolean> {
  if (ctx.kind !== "user" || m.status === "disconnected") return false;
  if (m.kind === "personal") return m.ownerId === ctx.userId && can(ctx, "mail.connect");
  return can(ctx, "mail.inbox.read") && (await mq.isMember(db, m.id, ctx.userId));
}

export async function readableMailbox(db: DbExecutor, ctx: ActorContext, mailboxId: string) {
  const m = await mq.selectMailbox(db, mailboxId);
  if (!m || !(await canRead(db, ctx, m))) throw new NotFound();
  return m;
}

/** The mailboxes whose mail this user reads: their own and the shared inboxes they belong to. */
export async function readableMailboxes(db: DbExecutor, ctx: ActorContext) {
  if (ctx.kind !== "user") return [];
  const rows = await mq.selectMailboxesOf(db, ctx.userId);
  const out: mq.MailboxRow[] = [];
  // The same rule as canRead, so the list and the single-mailbox check never drift.
  for (const m of rows) if (await canRead(db, ctx, m)) out.push(m);
  return out;
}

/** Changing a mailbox's mail: its owner, or for a shared inbox a member with `mail.inbox.work`. */
export function canWork(ctx: ActorContext, m: mq.MailboxRow): boolean {
  return m.kind === "personal" ? can(ctx, "mail.connect") : can(ctx, "mail.inbox.work");
}
