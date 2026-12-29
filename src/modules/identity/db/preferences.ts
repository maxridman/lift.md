import { and, eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { userPreference } from "./schema";

export type PreferenceScope = "ui" | "table" | "view";

export interface PreferenceRow {
  scope: PreferenceScope;
  key: string;
  value: unknown;
}

export async function selectPreferences(db: DbExecutor, userId: string): Promise<PreferenceRow[]> {
  const rows = await db
    .select({ scope: userPreference.scope, key: userPreference.key, value: userPreference.value })
    .from(userPreference)
    .where(eq(userPreference.userId, userId))
    .orderBy(userPreference.scope, userPreference.key)
    // The service caps table and view rows; the limit only guards a page load.
    .limit(500);
  return rows as PreferenceRow[];
}

/** One stored value, or undefined. */
export async function selectPreference(
  db: DbExecutor,
  userId: string,
  scope: PreferenceScope,
  key: string,
): Promise<unknown> {
  const [row] = await db
    .select({ value: userPreference.value })
    .from(userPreference)
    .where(
      and(
        eq(userPreference.userId, userId),
        eq(userPreference.scope, scope),
        eq(userPreference.key, key),
      ),
    );
  return row?.value;
}

export async function upsertPreference(
  db: DbExecutor,
  userId: string,
  scope: PreferenceScope,
  key: string,
  value: unknown,
  now: Date,
): Promise<void> {
  await db
    .insert(userPreference)
    .values({ userId, scope, key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: [userPreference.userId, userPreference.scope, userPreference.key],
      set: { value, updatedAt: now },
    });
}

export async function deletePreference(
  db: DbExecutor,
  userId: string,
  scope: PreferenceScope,
  key: string,
): Promise<number> {
  const rows = await db
    .delete(userPreference)
    .where(
      and(
        eq(userPreference.userId, userId),
        eq(userPreference.scope, scope),
        eq(userPreference.key, key),
      ),
    )
    .returning({ key: userPreference.key });
  return rows.length;
}

/** Serialises one user's preference writes, so two at once cannot both pass a limit. */
export async function lockUserPreferences(db: DbExecutor, userId: string): Promise<void> {
  await db.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('identity.user_preference'), hashtext(${userId}))`,
  );
}

/** Table and view rows of the user, and whether `scope`/`key` is one of them. */
export async function countStoredRows(
  db: DbExecutor,
  userId: string,
  scope: PreferenceScope,
  key: string,
): Promise<{ total: number; exists: boolean }> {
  const result = await db.execute<{ total: number; exists: boolean }>(sql`
    SELECT count(*)::int AS total, coalesce(bool_or(scope = ${scope} AND key = ${key}), false) AS exists
      FROM identity.user_preference
     WHERE user_id = ${userId} AND scope IN ('table', 'view')`);
  return result.rows[0] ?? { total: 0, exists: false };
}

/** Saved views of one table other than `exceptKey` (call under lockUserPreferences). */
export async function countOtherViews(
  db: DbExecutor,
  userId: string,
  prefix: string,
  exceptKey: string,
): Promise<number> {
  const result = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM identity.user_preference
    WHERE user_id = ${userId} AND scope = 'view'
      AND left(key, length(${prefix})) = ${prefix} AND key <> ${exceptKey}`);
  return result.rows[0]?.n ?? 0;
}

/** Sets the locale and returns the previous one (null if the user is gone). */
export async function updateUserLocale(
  db: DbExecutor,
  userId: string,
  locale: string,
  now: Date,
): Promise<string | null> {
  const result = await db.execute<{ before: string }>(sql`
    UPDATE identity."user" AS u SET locale = ${locale}, updated_at = ${now}
      FROM (SELECT id, locale FROM identity."user" WHERE id = ${userId} FOR UPDATE) AS old
     WHERE u.id = old.id
    RETURNING old.locale AS before`);
  return result.rows[0]?.before ?? null;
}
