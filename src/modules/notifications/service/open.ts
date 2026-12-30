import { type ActorContext, authorize } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { markRead } from "../db/inbox";
import { selectOwnNotification } from "../db/push";
import { describeNotice } from "./describe";

/**
 * A tap on a push (ADR-119): marks the person's own notice read and answers
 * the page it leads to, without the locale. Someone else's notice looks like
 * one that is not there. The path comes from our own table of notices, never
 * from the push or the address.
 */
export async function openMyNotice(
  db: Db,
  ctx: ActorContext,
  id: string,
  deps: { now?: () => Date } = {},
): Promise<{ href: string }> {
  authorize(ctx, "identity.self.manage");
  if (ctx.kind !== "user") throw new NotFound();
  const row = await selectOwnNotification(db, ctx.userId, id);
  if (!row) throw new NotFound();
  await markRead(db, ctx.userId, (deps.now ?? (() => new Date()))(), [id]);
  const data = (row.data ?? {}) as Record<string, string | number>;
  return { href: describeNotice(row.template, data, (key) => key, "en").href ?? "/notifications" };
}
