import { inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { upsReminder } from "./schema";

/** Data access for UPS discharges and their reminders (ADR-118). Services authorize first. */

/** The Chisinau day of each lift's last full discharge; lifts without one are left out. */
export async function selectLastUpsDischarges(
  db: DbExecutor,
  elevatorIds: readonly string[],
): Promise<Map<string, string>> {
  if (elevatorIds.length === 0) return new Map();
  const { rows } = await db.execute<{ elevator_id: string; done_on: string }>(sql`
    SELECT elevator_id, max((occurred_at AT TIME ZONE 'Europe/Chisinau')::date)::text AS done_on
      FROM servicing.service_log_entry
     WHERE kind = 'ups_discharge' AND deleted_at IS NULL
       AND elevator_id = ANY(${sql.param([...elevatorIds])}::uuid[])
     GROUP BY elevator_id`);
  return new Map(rows.map((r) => [r.elevator_id, r.done_on]));
}

export async function selectUpsReminders(
  db: DbExecutor,
  elevatorIds: readonly string[],
): Promise<Map<string, { dueOn: string; sentOn: string }>> {
  if (elevatorIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(upsReminder)
    .where(inArray(upsReminder.elevatorId, [...elevatorIds]));
  return new Map(rows.map((r) => [r.elevatorId, { dueOn: r.dueOn, sentOn: r.sentOn }]));
}

export async function upsertUpsReminders(
  db: DbExecutor,
  rows: readonly (typeof upsReminder.$inferInsert)[],
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(upsReminder)
    .values([...rows])
    .onConflictDoUpdate({
      target: upsReminder.elevatorId,
      set: { dueOn: sql`excluded.due_on`, sentOn: sql`excluded.sent_on` },
    });
}
