import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { chat, chatMember } from "./schema";

export type ChatRow = typeof chat.$inferSelect;

/** Data access for telegram.chat and chat_member; only the telegram services call it. */
export async function selectChatById(tx: DbExecutor, id: string): Promise<ChatRow | undefined> {
  const [row] = await tx.select().from(chat).where(eq(chat.id, id));
  return row;
}

export async function selectChatByTgId(
  tx: DbExecutor,
  tgChatId: number,
): Promise<ChatRow | undefined> {
  const [row] = await tx.select().from(chat).where(eq(chat.tgChatId, tgChatId));
  return row;
}

export async function lockChatRow(tx: DbExecutor, id: string): Promise<ChatRow | undefined> {
  const [row] = await tx.select().from(chat).where(eq(chat.id, id)).for("update");
  return row;
}

/** Inserts the chat unless known; answers the row and whether it is new. */
export async function upsertChat(
  tx: DbExecutor,
  row: typeof chat.$inferInsert,
): Promise<{ row: ChatRow; created: boolean }> {
  const inserted = await tx.insert(chat).values(row).onConflictDoNothing().returning();
  if (inserted[0]) return { row: inserted[0], created: true };
  const existing = await selectChatByTgId(tx, row.tgChatId);
  if (!existing) throw new Error("telegram chat vanished");
  return { row: existing, created: false };
}

export async function updateChat(
  tx: DbExecutor,
  id: string,
  set: Partial<
    Pick<
      ChatRow,
      "tgChatId" | "kind" | "title" | "status" | "context" | "decidedBy" | "decidedAt" | "botMember"
    >
  >,
): Promise<void> {
  await tx
    .update(chat)
    .set({ ...set, updatedAt: sql`now()` })
    .where(eq(chat.id, id));
}

/** Groups first by status (pending on top), then newest. Private chats are not listed. */
export async function selectGroups(tx: DbExecutor): Promise<ChatRow[]> {
  return tx
    .select()
    .from(chat)
    .where(inArray(chat.kind, ["group", "supergroup"]))
    .orderBy(
      sql`CASE ${chat.status} WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END`,
      desc(chat.createdAt),
    );
}

export async function touchMember(
  tx: DbExecutor,
  chatId: string,
  tgUserId: number,
  at: Date,
): Promise<void> {
  await tx
    .insert(chatMember)
    .values({ chatId, tgUserId, lastSeenAt: at })
    .onConflictDoUpdate({
      target: [chatMember.chatId, chatMember.tgUserId],
      set: { lastSeenAt: at },
    });
}

/** The approved groups each Telegram account was seen writing in. */
export async function selectGroupsSeen(
  tx: DbExecutor,
  tgUserIds: readonly number[],
): Promise<{ tgUserId: number; title: string | null; context: string | null }[]> {
  if (tgUserIds.length === 0) return [];
  return tx
    .select({ tgUserId: chatMember.tgUserId, title: chat.title, context: chat.context })
    .from(chatMember)
    .innerJoin(chat, eq(chat.id, chatMember.chatId))
    .where(and(inArray(chatMember.tgUserId, [...tgUserIds]), eq(chat.status, "approved")))
    .orderBy(asc(chat.title));
}

/** Groups waiting for an admin (caps how many a stranger can make the bot announce). */
export async function countPendingGroups(tx: DbExecutor): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(chat)
    .where(and(eq(chat.status, "pending"), inArray(chat.kind, ["group", "supergroup"])));
  return row?.n ?? 0;
}
