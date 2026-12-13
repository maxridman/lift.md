import { and, count, eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { message, reminder, suggestion } from "./schema";

/** Data access for telegram.reminder (M5 phase 9); only the telegram services call it. */
export type ReminderRow = typeof reminder.$inferSelect;

/** How many reminders a stop got, and whether one went out on `day`. */
export async function remindersOfStop(tx: DbExecutor, idlePeriodId: string, day: string) {
  const [row] = await tx
    .select({
      sent: count(),
      today: sql<boolean>`coalesce(bool_or(${reminder.day} = ${day}::date), false)`,
    })
    .from(reminder)
    .where(eq(reminder.idlePeriodId, idlePeriodId));
  return { sent: Number(row?.sent ?? 0), today: row?.today ?? false };
}

/** Records a reminder; false when the stop already had one that day (a second run). */
export async function insertReminder(
  tx: DbExecutor,
  row: typeof reminder.$inferInsert,
): Promise<boolean> {
  const added = await tx
    .insert(reminder)
    .values(row)
    .onConflictDoNothing({ target: [reminder.idlePeriodId, reminder.day] })
    .returning({ id: reminder.id });
  return added.length > 0;
}

export async function selectReminder(tx: DbExecutor, id: string): Promise<ReminderRow | undefined> {
  const [row] = await tx.select().from(reminder).where(eq(reminder.id, id));
  return row;
}

/** Someone already said the lift works again: a "back in service" suggestion waits for review. */
export async function hasPendingReturn(tx: DbExecutor, elevatorId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: suggestion.id })
    .from(suggestion)
    .where(
      and(
        eq(suggestion.elevatorId, elevatorId),
        eq(suggestion.kind, "idle_end"),
        eq(suggestion.status, "pending"),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * The report a reminder's answer becomes: the reminder's own Telegram
 * message, targeted at the lift and already sorted (no model call). A second
 * press finds the same row.
 */
export async function upsertReminderReport(
  tx: DbExecutor,
  row: typeof message.$inferInsert,
): Promise<typeof message.$inferSelect | undefined> {
  await tx
    .insert(message)
    .values(row)
    .onConflictDoNothing({ target: [message.chatId, message.tgMessageId] });
  const [found] = await tx
    .select()
    .from(message)
    .where(and(eq(message.chatId, row.chatId), eq(message.tgMessageId, row.tgMessageId)))
    .for("update");
  return found;
}
