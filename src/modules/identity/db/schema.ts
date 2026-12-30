import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { bytea } from "@/platform/db/schema";

/**
 * Postgres schema owned by the identity module (docs/DATABASE.md section 2).
 * `user`, `session`, `account` and `verification` follow Better Auth's core
 * schema with uuid ids and the phone-number plugin's columns (ADR-037); our
 * own columns are role_code, locale, is_service_account and deactivated_at.
 * 2FA (Phase 5, ADR-068): Better Auth's two_factor_enabled column, kept equal
 * to the role's requires_2fa by a trigger (migration 0059), and its
 * two_factor table (authenticator-app secrets; empty while only email codes
 * are used, but the plugin reads it at every challenge).
 */
export const identitySchema = pgSchema("identity");

const citext = customType<{ data: string }>({ dataType: () => "citext" });

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/**
 * Built-in roles come from code (catalog.ts); custom roles are created by the
 * Global Admin in the app and carry their own names (ADR-045).
 */
export const role = identitySchema.table(
  "role",
  {
    code: text().primaryKey(),
    requires2fa: boolean("requires_2fa").notNull().default(false),
    isBuiltin: boolean("is_builtin").notNull().default(true),
    sessionClass: text("session_class").notNull().default("office"),
    nameRo: text("name_ro"),
    nameRu: text("name_ru"),
    nameEn: text("name_en"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("role_code_ck", sql`${t.code} ~ '^[a-z_]+$'`),
    check("role_session_class_ck", sql`${t.sessionClass} IN ('office_idle','office','field')`),
    check(
      "role_custom_names_ck",
      sql`${t.isBuiltin} OR (length(trim(${t.nameRo})) BETWEEN 1 AND 80 AND length(trim(${t.nameRu})) BETWEEN 1 AND 80 AND length(trim(${t.nameEn})) BETWEEN 1 AND 80)`,
    ),
  ],
);

export const permission = identitySchema.table(
  "permission",
  {
    code: text().primaryKey(),
    module: text().notNull(),
    sensitive: boolean().notNull().default(false),
    explicitOnly: boolean("explicit_only").notNull().default(false),
  },
  (t) => [check("permission_code_ck", sql`${t.code} ~ '^[a-z_]+(\\.[a-z_]+)+$'`)],
);

export const rolePermission = identitySchema.table(
  "role_permission",
  {
    roleCode: text("role_code")
      .notNull()
      .references(() => role.code),
    permissionCode: text("permission_code")
      .notNull()
      .references(() => permission.code),
  },
  (t) => [primaryKey({ columns: [t.roleCode, t.permissionCode] })],
);

export const user = identitySchema.table(
  "user",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    email: citext("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    /** The profile photo's address with its version (ADR-120); null without one. */
    image: text("image"),
    phoneNumber: text("phone_number").unique(),
    phoneNumberVerified: boolean("phone_number_verified").notNull().default(false),
    roleCode: text("role_code")
      .notNull()
      .references(() => role.code),
    locale: text("locale").notNull().default("ro"),
    isServiceAccount: boolean("is_service_account").notNull().default(false),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    twoFactorEnabled: boolean("two_factor_enabled").notNull().default(false),
    /** Where sign-in codes go (Phase 5): `sms` only with a verified phone; a new phone resets it (trigger). */
    twoFactorChannel: text("two_factor_channel").notNull().default("email"),
    ...timestamps,
  },
  (t) => [
    check("user_locale_ck", sql`${t.locale} IN ('ro','ru','en')`),
    check("user_two_factor_channel_ck", sql`${t.twoFactorChannel} IN ('email','sms')`),
    check(
      "user_two_factor_sms_phone_ck",
      sql`${t.twoFactorChannel} = 'email' OR (${t.phoneNumber} IS NOT NULL AND ${t.phoneNumberVerified})`,
    ),
    check("user_phone_e164_ck", sql`${t.phoneNumber} ~ '^\\+[1-9][0-9]{6,14}$'`),
  ],
);

export const session = identitySchema.table(
  "session",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    token: text().notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    /** How the session was opened: a password (with a code for 2FA roles) or Telegram (ADR-066). */
    origin: text("origin").notNull().default("password"),
    /**
     * "Remember this device for 30 days" was ticked at sign-in (Max 2026-12-19).
     * Lengthens only an `office` session; other classes ignore it.
     */
    remember: boolean("remember").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    index("session_user_idx").on(t.userId),
    check("session_origin_ck", sql`${t.origin} IN ('password', 'telegram')`),
  ],
);

export const account = identitySchema.table(
  "account",
  {
    id: uuid().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text(),
    password: text(),
    ...timestamps,
  },
  (t) => [
    unique("account_provider_uq").on(t.providerId, t.accountId),
    index("account_user_idx").on(t.userId),
  ],
);

export const verification = identitySchema.table(
  "verification",
  {
    id: uuid().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** Better Auth's two-factor plugin table (authenticator-app secret and backup codes, both encrypted by Better Auth). */
export const twoFactor = identitySchema.table(
  "two_factor",
  {
    id: uuid().primaryKey(),
    secret: text().notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    verified: boolean().notNull().default(true),
    failedVerificationCount: integer("failed_verification_count").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (t) => [unique("two_factor_user_uq").on(t.userId)],
);

/** Better Auth's rate limiter, database storage: one row per (ip, path) window. */
export const rateLimit = identitySchema.table("rate_limit", {
  id: uuid().primaryKey(),
  key: text().notNull().unique(),
  count: integer().notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

export const userPermissionOverride = identitySchema.table(
  "user_permission_override",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    permissionCode: text("permission_code")
      .notNull()
      .references(() => permission.code),
    effect: text().notNull(),
    /** Optional since 2026-12-12 (Max); null when none was given. */
    reason: text(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.permissionCode] }),
    check("override_effect_ck", sql`${t.effect} IN ('grant','revoke')`),
    check("override_reason_ck", sql`${t.reason} IS NULL OR length(trim(${t.reason})) >= 1`),
  ],
);

/**
 * A user's own interface preferences and saved table views (docs/DATABASE.md
 * section 2). Settings, not business records: not audited. Values are
 * validated by the Zod schemas in `@/platform/prefs` before they are written.
 * Users are deactivated, never deleted, so the FK is NO ACTION like every
 * other (docs/DATABASE.md section 1).
 */
export const userPreference = identitySchema.table(
  "user_preference",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    scope: text().notNull(),
    key: text().notNull(),
    value: jsonb().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.scope, t.key] }),
    check("user_preference_scope_ck", sql`${t.scope} IN ('ui','table','view')`),
    check("user_preference_key_ck", sql`length(${t.key}) BETWEEN 1 AND 120`),
    check("user_preference_size_ck", sql`pg_column_size(${t.value}) <= 16384`),
  ],
);

/**
 * A user's profile photo (ADR-120): a small square JPEG, checked by
 * engine/photo.ts. Set by the user or by a Global Admin; `user.image` holds
 * its address. Removing the photo deletes the row.
 */
export const userPhoto = identitySchema.table(
  "user_photo",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => user.id),
    jpeg: bytea().notNull(),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("user_photo_size_ck", sql`octet_length(${t.jpeg}) BETWEEN 1 AND 150000`)],
);
