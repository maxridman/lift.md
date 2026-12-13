import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { boolean, customType, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { identitySchema } from "./schema";

/**
 * Better Auth's view of identity."user": only the columns it reads and
 * writes. Our own columns (role_code, locale, deactivated_at...) are set by
 * the identity service; Better Auth's schema check would otherwise refuse
 * role_code, which it never writes. Not a migration source: drizzle.config
 * reads db/schema.ts only, where the full table lives.
 *
 * Every column names itself explicitly, here and in db/schema.ts: Drizzle
 * caches key-named columns per table name, and two tables called "user"
 * would otherwise share one cache entry and lose `locale`.
 */
const citext = customType<{ data: string }>({ dataType: () => "citext" });

export const authUser = identitySchema.table("user", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  email: citext("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  phoneNumber: text("phone_number").unique(),
  phoneNumberVerified: boolean("phone_number_verified").notNull().default(false),
  // Read by the two-factor plugin; written only by the role trigger (migration 0059).
  twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Our columns of a user, for Better Auth's hooks. */
export async function selectAuthFacts(db: NodePgDatabase, userId: string) {
  const { rows } = await db.execute<{
    role: string;
    sessionClass: string;
    locale: string;
    deactivatedAt: string | null;
    isServiceAccount: boolean;
    smsPhone: string | null;
    twoFactorEnabled: boolean;
  }>(sql`SELECT u.role_code AS role, r.session_class AS "sessionClass", u.locale,
                u.deactivated_at AS "deactivatedAt", u.is_service_account AS "isServiceAccount",
                u.two_factor_enabled AS "twoFactorEnabled",
                CASE WHEN u.two_factor_channel = 'sms' AND u.phone_number_verified
                     THEN u.phone_number END AS "smsPhone"
           FROM identity."user" u JOIN identity.role r ON r.code = u.role_code
          WHERE u.id = ${userId}`);
  return rows;
}
