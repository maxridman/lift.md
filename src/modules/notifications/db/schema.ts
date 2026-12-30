import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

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
    /** Document emails (M8, ADR-061): what the text shows (ids and display values, no secrets). */
    data: jsonb().$type<Record<string, unknown>>(),
    /** Document emails: `[{fileId}]` of the template's owner module, read by the worker. */
    attachments: jsonb().$type<{ fileId: string }[]>(),
    /** What the email is about (e.g. `billing.statement` and its id), for the sent-mail log. */
    relatedType: text("related_type"),
    relatedId: uuid("related_id"),
    requestedBy: uuid("requested_by"),
  },
  (t) => [
    index("delivery_related_idx")
      .on(t.relatedType, t.relatedId)
      .where(sql`${t.relatedType} IS NOT NULL`),
    check(
      "delivery_related_ck",
      sql`(${t.relatedType} IS NULL) = (${t.relatedId} IS NULL) AND (${t.relatedType} IS NULL OR ${t.relatedType} ~ '^[a-z_]+\\.[a-z_]+$')`,
    ),
    check(
      "delivery_attachments_ck",
      sql`${t.attachments} IS NULL OR (jsonb_typeof(${t.attachments}) = 'array' AND jsonb_array_length(${t.attachments}) BETWEEN 1 AND 10 AND ${t.secretCiphertext} IS NULL)`,
    ),
    check("delivery_data_ck", sql`${t.data} IS NULL OR jsonb_typeof(${t.data}) = 'object'`),
    index("delivery_queued_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'queued'`),
    check("delivery_template_ck", sql`${t.template} ~ '^[a-z_]+(\\.[a-z_]+)+$'`),
    check("delivery_channel_ck", sql`${t.channel} IN ('email','telegram','sms')`),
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

/** What a client message template is for (CRM revision 2 PR H2, ADR-086). */
export const CLIENT_PURPOSES = ["debtor_reminder", "payment_notice", "stage_notice"] as const;
export type ClientPurpose = (typeof CLIENT_PURPOSES)[number];
export const CLIENT_CHANNELS = ["sms", "email", "both"] as const;
export type ClientChannel = (typeof CLIENT_CHANNELS)[number];

/**
 * Texts the office sends to clients (ADR-086), managed under Administration >
 * Settings > Notification Templates: Romanian and Russian, with `{fields}`
 * filled at send time. A stage notice may name the project stage it is for.
 */
export const clientTemplate = notificationsSchema.table(
  "client_template",
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    purpose: text().$type<ClientPurpose>().notNull(),
    channel: text().$type<ClientChannel>().notNull(),
    stage: text(),
    subjectRo: text("subject_ro"),
    subjectRu: text("subject_ru"),
    bodyRo: text("body_ro").notNull(),
    bodyRu: text("body_ru").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check("client_template_name_ck", sql`length(trim(${t.name})) BETWEEN 1 AND 80`),
    check(
      "client_template_purpose_ck",
      sql`${t.purpose} IN ('debtor_reminder','payment_notice','stage_notice')`,
    ),
    check("client_template_channel_ck", sql`${t.channel} IN ('sms','email','both')`),
    check(
      "client_template_stage_ck",
      sql`${t.stage} IS NULL OR (${t.purpose} = 'stage_notice' AND ${t.stage} ~ '^[a-z_]{1,40}$')`,
    ),
    check(
      "client_template_body_ck",
      sql`length(${t.bodyRo}) BETWEEN 1 AND 1000 AND length(${t.bodyRu}) BETWEEN 1 AND 1000`,
    ),
    check(
      "client_template_subject_ck",
      sql`coalesce(length(${t.subjectRo}), 0) <= 200 AND coalesce(length(${t.subjectRu}), 0) <= 200`,
    ),
  ],
);

/**
 * One message to a client (ADR-086), the log the client page shows: what was
 * sent, by which channels, to whom, about what. `postponed` is a "Not now"
 * answer to a payment or stage notice: nothing was sent, a task was given.
 */
export const clientMessage = notificationsSchema.table(
  "client_message",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id").notNull(),
    purpose: text().$type<ClientPurpose>().notNull(),
    templateId: uuid("template_id").references(() => clientTemplate.id),
    channel: text().$type<ClientChannel>(),
    subject: text(),
    body: text(),
    recipients: jsonb()
      .$type<{ channel: "sms" | "email"; to: string }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text().$type<"sent" | "postponed">().notNull(),
    relatedType: text("related_type").notNull(),
    relatedId: uuid("related_id").notNull(),
    relatedKey: text("related_key"),
    taskId: uuid("task_id"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "client_message_purpose_ck",
      sql`${t.purpose} IN ('debtor_reminder','payment_notice','stage_notice')`,
    ),
    check("client_message_status_ck", sql`${t.status} IN ('sent','postponed')`),
    check(
      "client_message_sent_ck",
      sql`(${t.status} = 'sent') = (${t.channel} IS NOT NULL AND ${t.body} IS NOT NULL AND jsonb_array_length(${t.recipients}) > 0)`,
    ),
    check(
      "client_message_channel_ck",
      sql`${t.channel} IS NULL OR ${t.channel} IN ('sms','email','both')`,
    ),
    check("client_message_body_ck", sql`${t.body} IS NULL OR length(${t.body}) BETWEEN 1 AND 2000`),
    check("client_message_related_ck", sql`${t.relatedType} ~ '^[a-z_]+\\.[a-z_]+$'`),
    check("client_message_key_ck", sql`${t.relatedKey} IS NULL OR length(${t.relatedKey}) <= 60`),
    check("client_message_recipients_ck", sql`jsonb_typeof(${t.recipients}) = 'array'`),
    index("client_message_client_idx").on(t.clientId, t.createdAt.desc()),
    index("client_message_related_idx").on(t.relatedType, t.relatedId),
  ],
);

/**
 * Kinds of bell notices a person can switch on or off (ADR-097). Each bell
 * template belongs to exactly one (`service/categories.ts`).
 */
export const NOTICE_CATEGORIES = [
  "tasks",
  "procurement",
  "tenders",
  "sales",
  "billing",
  "field",
  "files",
  "mail",
  "news",
  "suggestions",
  "technical",
] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];

/**
 * A person's own choice per kind of notice (ADR-097): in the CRM bell, in
 * Telegram and as a push. No row means all on. The person's own preference: no audit row.
 */
export const preference = notificationsSchema.table(
  "preference",
  {
    userId: uuid("user_id").notNull(),
    category: text().$type<NoticeCategory>().notNull(),
    bell: boolean().notNull().default(true),
    telegram: boolean().notNull().default(true),
    /** Push on the person's own devices (ADR-119); has effect once a device is on. */
    push: boolean().notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.category] }),
    check(
      "preference_category_ck",
      sql`${t.category} IN ('tasks','procurement','tenders','sales','billing','field','files','mail','news','suggestions','technical')`,
    ),
  ],
);

/**
 * When a person's Telegram notices may arrive (ADR-097): quiet hours in
 * Chisinau minutes of the day (30-minute steps; From after To spans
 * midnight) and at most `burst_limit` messages in 10 minutes (NULL: no
 * limit). No row means the defaults (quiet 20:00 to 08:00, limit 5).
 */
export const deliverySetting = notificationsSchema.table(
  "delivery_setting",
  {
    userId: uuid("user_id").primaryKey(),
    quietEnabled: boolean("quiet_enabled").notNull().default(true),
    quietFrom: smallint("quiet_from").notNull().default(1200),
    quietTo: smallint("quiet_to").notNull().default(480),
    burstLimit: smallint("burst_limit"),
    /** In quiet hours: `silent` sends at once without sound, `hold` waits for the end (Max 2026-12-19). */
    quietMode: text("quiet_mode").notNull().default("silent"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "delivery_setting_quiet_ck",
      sql`${t.quietFrom} BETWEEN 0 AND 1410 AND ${t.quietFrom} % 30 = 0 AND ${t.quietTo} BETWEEN 0 AND 1410 AND ${t.quietTo} % 30 = 0 AND ${t.quietFrom} <> ${t.quietTo}`,
    ),
    check(
      "delivery_setting_burst_ck",
      sql`${t.burstLimit} IS NULL OR ${t.burstLimit} IN (3, 5, 10)`,
    ),
    check("delivery_setting_quiet_mode_ck", sql`${t.quietMode} IN ('silent', 'hold')`),
  ],
);

/**
 * A browser or phone that gets pushes (ADR-119). `endpoint` and the two keys
 * are secrets: never logged, shown or audited. `session_id` is the session
 * that last used the device, so ending it removes the device; a session that
 * simply runs out keeps it.
 */
export const pushSubscription = notificationsSchema.table(
  "push_subscription",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    sessionId: uuid("session_id"),
    endpoint: text().notNull(),
    p256dh: text().notNull(),
    auth: text().notNull(),
    /** The language the CRM was in on this device. */
    locale: text().$type<"ro" | "ru" | "en">().notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
    lastTestAt: timestamp("last_test_at", { withTimezone: true }),
  },
  (t) => [
    unique("push_subscription_endpoint_uq").on(t.endpoint),
    index("push_subscription_user_idx").on(t.userId),
    index("push_subscription_session_idx").on(t.sessionId),
    index("push_subscription_seen_idx").on(t.lastSeenAt),
    check(
      "push_subscription_endpoint_ck",
      sql`${t.endpoint} LIKE 'https://%' AND length(${t.endpoint}) <= 1024`,
    ),
    check("push_subscription_keys_ck", sql`length(${t.p256dh}) = 87 AND length(${t.auth}) = 22`),
    check("push_subscription_locale_ck", sql`${t.locale} IN ('ro','ru','en')`),
    check("push_subscription_agent_ck", sql`length(${t.userAgent}) <= 300`),
  ],
);

export const PUSH_NOTICE_STATES = ["held", "folded", "sent", "summarized", "dropped"] as const;
export type PushNoticeState = (typeof PUSH_NOTICE_STATES)[number];

/**
 * A bell notice on its way to the person's devices (ADR-119), like
 * `telegram.notice`: one row per event (`id` is the event's). The words are
 * made per device when it is sent, because devices can differ in language.
 */
export const pushNotice = notificationsSchema.table(
  "push_notice",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    /** The bell's row; null when the bell is off for the kind. */
    notificationId: uuid("notification_id"),
    category: text().$type<NoticeCategory>().notNull(),
    template: text().notNull(),
    data: jsonb().$type<Record<string, string | number>>().notNull(),
    state: text().$type<PushNoticeState>().notNull(),
    sendAfter: timestamp("send_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("push_notice_user_idx").on(t.userId, t.state, t.updatedAt),
    index("push_notice_held_idx")
      .on(t.sendAfter)
      .where(sql`${t.state} = 'held'`),
    index("push_notice_folded_idx")
      .on(t.userId, t.updatedAt)
      .where(sql`${t.state} = 'folded'`),
    index("push_notice_settled_idx")
      .on(t.updatedAt)
      .where(sql`${t.state} <> 'held'`),
    check(
      "push_notice_state_ck",
      sql`${t.state} IN ('held','folded','sent','summarized','dropped')`,
    ),
    check("push_notice_held_ck", sql`(${t.state} = 'held') = (${t.sendAfter} IS NOT NULL)`),
    check("push_notice_template_ck", sql`${t.template} ~ '^[a-z_]+(\\.[a-z_]+)+$'`),
    check("push_notice_data_ck", sql`jsonb_typeof(${t.data}) = 'object'`),
  ],
);
