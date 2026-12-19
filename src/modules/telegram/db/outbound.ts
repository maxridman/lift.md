import { eq, inArray } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { InlineKeyboard } from "../ports";
import { outbound } from "./schema";

export type OutboundRow = typeof outbound.$inferSelect;

/** Data access for telegram.outbound; only the telegram services call it. */
export async function insertOutbound(
  tx: DbExecutor,
  row: {
    id: string;
    tgChatId: number;
    text: string;
    replyTo?: number;
    keyboard?: InlineKeyboard;
    callbackId?: string;
    clearMessageId?: number;
    toast?: boolean;
    silent?: boolean;
    visitId?: string;
    cardVersion?: number;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(outbound)
    .values({
      id: row.id,
      tgChatId: row.tgChatId,
      text: row.text,
      replyTo: row.replyTo ?? null,
      keyboard: row.keyboard ? [...row.keyboard.map((r) => [...r])] : null,
      callbackId: row.callbackId ?? null,
      clearMessageId: row.clearMessageId ?? null,
      toast: row.toast ?? false,
      silent: row.silent ?? false,
      visitId: row.visitId ?? null,
      cardVersion: row.cardVersion ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: outbound.id });
  return rows.length === 1;
}

export async function lockOutbound(tx: DbExecutor, id: string): Promise<OutboundRow | undefined> {
  const [row] = await tx.select().from(outbound).where(eq(outbound.id, id)).for("update");
  return row;
}

export async function selectOutbound(tx: DbExecutor, id: string): Promise<OutboundRow | undefined> {
  const [row] = await tx.select().from(outbound).where(eq(outbound.id, id));
  return row;
}

export async function markSent(
  tx: DbExecutor,
  id: string,
  tgMessageId: number | null,
  at: Date,
): Promise<void> {
  await tx.update(outbound).set({ sentAt: at, tgMessageId }).where(eq(outbound.id, id));
}

export async function markFailed(tx: DbExecutor, id: string, at: Date): Promise<void> {
  await tx.update(outbound).set({ failedAt: at }).where(eq(outbound.id, id));
}

/** Which of these outbound ids are already queued (a cause asked once). */
export async function selectExistingOutboundIds(
  tx: DbExecutor,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx
    .select({ id: outbound.id })
    .from(outbound)
    .where(inArray(outbound.id, [...ids]));
  return new Set(rows.map((r) => r.id));
}
