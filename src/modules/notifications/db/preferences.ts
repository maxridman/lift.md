import { and, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { deliverySetting, type NoticeCategory, preference } from "./schema";

/** Data access for a person's notice settings (ADR-097). Services authorize first. */

export async function selectPreferences(db: DbExecutor, userId: string) {
  return db
    .select({
      category: preference.category,
      bell: preference.bell,
      telegram: preference.telegram,
      push: preference.push,
    })
    .from(preference)
    .where(eq(preference.userId, userId));
}

/** The listed users who switched the bell off for a kind of notice. */
export async function selectBellOff(
  db: DbExecutor,
  userIds: readonly string[],
  category: NoticeCategory,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await db
    .select({ userId: preference.userId })
    .from(preference)
    .where(
      and(
        inArray(preference.userId, [...userIds]),
        eq(preference.category, category),
        eq(preference.bell, false),
      ),
    );
  return new Set(rows.map((r) => r.userId));
}

/** One statement for all the person's kinds, in a fixed order (no deadlock between two saves). */
export async function upsertPreferences(
  db: DbExecutor,
  userId: string,
  rows: readonly { category: NoticeCategory; bell: boolean; telegram: boolean; push: boolean }[],
  at: Date,
): Promise<void> {
  if (rows.length === 0) return;
  const sorted = [...rows].sort((a, b) => a.category.localeCompare(b.category));
  await db
    .insert(preference)
    .values(sorted.map((row) => ({ userId, ...row, updatedAt: at })))
    .onConflictDoUpdate({
      target: [preference.userId, preference.category],
      set: {
        bell: sql`excluded.bell`,
        telegram: sql`excluded.telegram`,
        push: sql`excluded.push`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}

export async function selectDeliverySetting(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({
      quietEnabled: deliverySetting.quietEnabled,
      quietFrom: deliverySetting.quietFrom,
      quietTo: deliverySetting.quietTo,
      burstLimit: deliverySetting.burstLimit,
      quietMode: deliverySetting.quietMode,
    })
    .from(deliverySetting)
    .where(eq(deliverySetting.userId, userId));
  return row;
}

export async function upsertDeliverySetting(
  db: DbExecutor,
  userId: string,
  value: {
    quietEnabled: boolean;
    quietFrom: number;
    quietTo: number;
    burstLimit: number | null;
    quietMode: "silent" | "hold";
  },
  at: Date,
): Promise<void> {
  await db
    .insert(deliverySetting)
    .values({ userId, ...value, updatedAt: at })
    .onConflictDoUpdate({ target: deliverySetting.userId, set: { ...value, updatedAt: at } });
}
