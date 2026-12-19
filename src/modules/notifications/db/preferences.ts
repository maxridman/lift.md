import { and, eq, inArray } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { deliverySetting, type NoticeCategory, preference } from "./schema";

/** Data access for a person's notice settings (ADR-097). Services authorize first. */

export async function selectPreferences(db: DbExecutor, userId: string) {
  return db
    .select({ category: preference.category, bell: preference.bell, telegram: preference.telegram })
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

export async function upsertPreferences(
  db: DbExecutor,
  userId: string,
  rows: readonly { category: NoticeCategory; bell: boolean; telegram: boolean }[],
  at: Date,
): Promise<void> {
  for (const row of rows) {
    await db
      .insert(preference)
      .values({ userId, ...row, updatedAt: at })
      .onConflictDoUpdate({
        target: [preference.userId, preference.category],
        set: { bell: row.bell, telegram: row.telegram, updatedAt: at },
      });
  }
}

export async function selectDeliverySetting(db: DbExecutor, userId: string) {
  const [row] = await db
    .select({
      quietEnabled: deliverySetting.quietEnabled,
      quietFrom: deliverySetting.quietFrom,
      quietTo: deliverySetting.quietTo,
      burstLimit: deliverySetting.burstLimit,
    })
    .from(deliverySetting)
    .where(eq(deliverySetting.userId, userId));
  return row;
}

export async function upsertDeliverySetting(
  db: DbExecutor,
  userId: string,
  value: { quietEnabled: boolean; quietFrom: number; quietTo: number; burstLimit: number | null },
  at: Date,
): Promise<void> {
  await db
    .insert(deliverySetting)
    .values({ userId, ...value, updatedAt: at })
    .onConflictDoUpdate({ target: deliverySetting.userId, set: { ...value, updatedAt: at } });
}
