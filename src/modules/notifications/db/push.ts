import { and, asc, count, desc, eq, gt, inArray, lt, lte, max, ne, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { PushTarget } from "../ports";
import { notification, pushNotice, type PushNoticeState, pushSubscription } from "./schema";

/** Data access for pushes and the devices that get them (ADR-119). Services authorize first. */

const SWEEP_LIMIT = 500;

export type PushDeviceRow = typeof pushSubscription.$inferSelect;
export type PushNoticeRow = typeof pushNotice.$inferSelect;

export interface DeviceState extends PushTarget {
  userId: string;
  sessionId: string | null;
  locale: "ro" | "ru" | "en";
  userAgent: string | null;
}

/**
 * One change at a time to a person's pushes and devices: two notices can't
 * both take the burst's last place, nor two saves pass the device limit.
 */
export async function lockPerson(tx: DbExecutor, userId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('notifications.push'), hashtext(${userId}))`,
  );
}

/**
 * Saves a new device by its endpoint; one that is someone else's moves to this
 * person under a new id, so nothing queued for them reaches it.
 */
export async function upsertDevice(
  db: DbExecutor,
  id: string,
  device: DeviceState,
  at: Date,
): Promise<void> {
  const fresh = { ...device, id, createdAt: at, lastSeenAt: at, lastOkAt: null, lastTestAt: null };
  await db
    .insert(pushSubscription)
    .values(fresh)
    .onConflictDoUpdate({ target: pushSubscription.endpoint, set: fresh });
}

export async function lockDevice(db: DbExecutor, id: string): Promise<PushDeviceRow | undefined> {
  const [row] = await db
    .select()
    .from(pushSubscription)
    .where(eq(pushSubscription.id, id))
    .for("update");
  return row;
}

export async function selectDevice(db: DbExecutor, id: string): Promise<PushDeviceRow | undefined> {
  const [row] = await db.select().from(pushSubscription).where(eq(pushSubscription.id, id));
  return row;
}

export async function selectDeviceByEndpoint(
  db: DbExecutor,
  endpoint: string,
): Promise<PushDeviceRow | undefined> {
  const [row] = await db
    .select()
    .from(pushSubscription)
    .where(eq(pushSubscription.endpoint, endpoint))
    .for("update");
  return row;
}

export async function updateDevice(
  db: DbExecutor,
  id: string,
  fields: Partial<typeof pushSubscription.$inferInsert>,
): Promise<void> {
  await db.update(pushSubscription).set(fields).where(eq(pushSubscription.id, id));
}

/** A person's devices, the last used first. */
export async function selectDevices(db: DbExecutor, userId: string): Promise<PushDeviceRow[]> {
  return db
    .select()
    .from(pushSubscription)
    .where(eq(pushSubscription.userId, userId))
    .orderBy(desc(pushSubscription.lastSeenAt), desc(pushSubscription.id));
}

export async function deleteDevices(db: DbExecutor, ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db
    .delete(pushSubscription)
    .where(inArray(pushSubscription.id, [...ids]))
    .returning({ id: pushSubscription.id });
  return rows.length;
}

/** A person's devices: all, those of one session, or all but one session's. */
export async function deletePersonDevices(
  db: DbExecutor,
  userId: string,
  only: { sessionId?: string; keepSession?: string } = {},
): Promise<number> {
  const rows = await db
    .delete(pushSubscription)
    .where(
      and(
        eq(pushSubscription.userId, userId),
        only.sessionId ? eq(pushSubscription.sessionId, only.sessionId) : undefined,
        only.keepSession
          ? sql`${pushSubscription.sessionId} IS DISTINCT FROM ${only.keepSession}`
          : undefined,
      ),
    )
    .returning({ id: pushSubscription.id });
  return rows.length;
}

/** A device the push service no longer knows; one saved again meanwhile stays. */
export async function deleteGoneDevice(
  db: DbExecutor,
  id: string,
  endpoint: string,
): Promise<void> {
  await db
    .delete(pushSubscription)
    .where(and(eq(pushSubscription.id, id), eq(pushSubscription.endpoint, endpoint)));
}

export async function deleteUnseenDevices(db: DbExecutor, before: Date): Promise<number> {
  const rows = await db
    .delete(pushSubscription)
    .where(lt(pushSubscription.lastSeenAt, before))
    .returning({ id: pushSubscription.id });
  return rows.length;
}

/** Records a notice once; false when its event was already recorded. */
export async function insertPushNotice(
  db: DbExecutor,
  row: typeof pushNotice.$inferInsert,
): Promise<boolean> {
  const inserted = await db
    .insert(pushNotice)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: pushNotice.id });
  return inserted.length === 1;
}

export async function selectPushNotice(
  db: DbExecutor,
  id: string,
): Promise<PushNoticeRow | undefined> {
  const [row] = await db.select().from(pushNotice).where(eq(pushNotice.id, id));
  return row;
}

export async function setPushNoticeState(
  db: DbExecutor,
  id: string,
  state: PushNoticeState,
  at: Date,
  sendAfter: Date | null = null,
): Promise<void> {
  await db.update(pushNotice).set({ state, sendAfter, updatedAt: at }).where(eq(pushNotice.id, id));
}

/** Notices pushed to the person since `since` (the burst window). */
export async function countPushedSince(
  db: DbExecutor,
  userId: string,
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(pushNotice)
    .where(
      and(
        eq(pushNotice.userId, userId),
        eq(pushNotice.state, "sent"),
        gt(pushNotice.updatedAt, since),
      ),
    );
  return Number(row?.n ?? 0);
}

/** Held notices whose quiet hours are over, oldest first, locked for this sweep. */
export async function lockDuePushes(
  db: DbExecutor,
  now: Date,
  limit: number,
): Promise<PushNoticeRow[]> {
  return db
    .select()
    .from(pushNotice)
    .where(and(eq(pushNotice.state, "held"), lte(pushNotice.sendAfter, now)))
    .orderBy(asc(pushNotice.sendAfter), asc(pushNotice.createdAt))
    .limit(limit)
    .for("update", { skipLocked: true });
}

/** People with folded notices and no new fold since `quietSince` (their burst is over). */
export async function selectPushFolded(db: DbExecutor, quietSince: Date): Promise<string[]> {
  const rows = await db
    .select({ userId: pushNotice.userId })
    .from(pushNotice)
    .where(eq(pushNotice.state, "folded"))
    .groupBy(pushNotice.userId)
    .having(lt(max(pushNotice.updatedAt), quietSince))
    .limit(SWEEP_LIMIT);
  return rows.map((r) => r.userId);
}

/** Moves a person's folded notices from before `before` to `state`; returns how many. */
export async function settlePushFolded(
  db: DbExecutor,
  userId: string,
  before: Date,
  state: "summarized" | "dropped",
  at: Date,
): Promise<number> {
  const rows = await db
    .update(pushNotice)
    .set({ state, updatedAt: at })
    .where(
      and(
        eq(pushNotice.userId, userId),
        eq(pushNotice.state, "folded"),
        lt(pushNotice.updatedAt, before),
      ),
    )
    .returning({ id: pushNotice.id });
  return rows.length;
}

/** Deletes up to `limit` settled notices last changed before `before`. */
export async function deleteOldPushNotices(
  db: DbExecutor,
  before: Date,
  limit: number,
): Promise<number> {
  const old = db
    .select({ id: pushNotice.id })
    .from(pushNotice)
    .where(and(ne(pushNotice.state, "held"), lt(pushNotice.updatedAt, before)))
    .limit(limit);
  const rows = await db
    .delete(pushNotice)
    .where(inArray(pushNotice.id, old))
    .returning({ id: pushNotice.id });
  return rows.length;
}

/** One of the person's own bell notices; undefined when it is not theirs. */
export async function selectOwnNotification(db: DbExecutor, userId: string, id: string) {
  const [row] = await db
    .select({ template: notification.template, data: notification.data })
    .from(notification)
    .where(and(eq(notification.id, id), eq(notification.userId, userId)));
  return row;
}
