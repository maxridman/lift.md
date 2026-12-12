import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { bytea } from "@/platform/db/schema";

/** Postgres schema owned by the notifications module (docs/DATABASE.md). */
export const notificationsSchema = pgSchema("notifications");

/**
 * One message to one recipient. Auth emails (M1) carry their link sealed in
 * `secret_*` with context `delivery:<id>`; the worker wipes it once sent or
 * given up. `notification_id` joins with in-app notifications in M2.
 */
export const delivery = notificationsSchema.table(
  "delivery",
  {
    id: uuid().primaryKey(),
    template: text().notNull(),
    channel: text().notNull(),
    recipient: text().notNull(),
    locale: text().notNull(),
    secretCiphertext: bytea("secret_ciphertext"),
    secretNonce: bytea("secret_nonce"),
    secretKeyVersion: integer("secret_key_version"),
    status: text().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    index("delivery_queued_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'queued'`),
    check("delivery_template_ck", sql`${t.template} ~ '^[a-z_]+(\\.[a-z_]+)+$'`),
    check("delivery_channel_ck", sql`${t.channel} IN ('email','telegram')`),
    check("delivery_locale_ck", sql`${t.locale} IN ('ro','ru','en')`),
    check("delivery_status_ck", sql`${t.status} IN ('queued','sent','failed')`),
    check("delivery_recipient_ck", sql`length(${t.recipient}) BETWEEN 3 AND 320`),
    check(
      "delivery_secret_ck",
      sql`(${t.secretCiphertext} IS NULL) = (${t.secretNonce} IS NULL) AND (${t.secretNonce} IS NULL) = (${t.secretKeyVersion} IS NULL)`,
    ),
    check("delivery_secret_wiped_ck", sql`${t.status} = 'queued' OR ${t.secretCiphertext} IS NULL`),
  ],
);

/**
 * In-app notifications (M2 phase 9): one row per recipient. `template` names
 * a message in `notifications.templates` (next-intl); `data` holds only ids
 * and display values, never secrets. Read state is the user's own.
 */
export const notification = notificationsSchema.table(
  "notification",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    template: text().notNull(),
    data: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    check("notification_template_ck", sql`${t.template} ~ '^[a-z_]+(\\.[a-z_]+)+$'`),
    index("notification_user_idx").on(t.userId, t.createdAt.desc()),
    index("notification_user_unread_idx")
      .on(t.userId, t.createdAt.desc())
      .where(sql`${t.readAt} IS NULL`),
  ],
);
