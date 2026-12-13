import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Postgres schema owned by the telegram-intake module (docs/DATABASE.md,
 * ADR-063). M5 phases 2-3: chats, the webhook inbox and account links.
 * FKs to identity.user are in the hand-written part of the migration.
 */
export const telegramSchema = pgSchema("telegram");

/**
 * A chat the bot is in: a private chat with a linked user, or a group an
 * admin approved with a context (maintenance: lifts; installation: projects).
 * Groups start pending; only approved groups' messages are kept.
 */
export const chat = telegramSchema.table(
  "chat",
  {
    id: uuid().primaryKey(),
    tgChatId: bigint("tg_chat_id", { mode: "number" }).notNull().unique(),
    kind: text().notNull(),
    title: text(),
    status: text().notNull().default("pending"),
    context: text(),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    botMember: text("bot_member").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("chat_kind_ck", sql`${t.kind} IN ('private','group','supergroup')`),
    check("chat_status_ck", sql`${t.status} IN ('pending','approved','blocked')`),
    check(
      "chat_context_ck",
      sql`${t.context} IS NULL OR ${t.context} IN ('maintenance','installation')`,
    ),
    // A private chat needs no approval or context; an approved group always has a context.
    check(
      "chat_private_ck",
      sql`${t.kind} <> 'private' OR (${t.status} = 'approved' AND ${t.context} IS NULL)`,
    ),
    check(
      "chat_approved_ck",
      sql`${t.kind} = 'private' OR ${t.status} <> 'approved' OR ${t.context} IS NOT NULL`,
    ),
    check("chat_decided_ck", sql`(${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)`),
    check("chat_title_ck", sql`${t.title} IS NULL OR length(${t.title}) <= 255`),
    check("chat_member_ck", sql`${t.botMember} IN ('member','left')`),
    index("chat_decided_by_idx").on(t.decidedBy),
  ],
);

/**
 * The webhook inbox: every update once, by Telegram's update_id (duplicate
 * deliveries are ignored). The payload is cleared 30 days after processing.
 */
export const inboundUpdate = telegramSchema.table(
  "inbound_update",
  {
    updateId: bigint("update_id", { mode: "number" }).primaryKey(),
    payload: jsonb(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    outcome: text(),
  },
  (t) => [
    index("inbound_update_payload_idx")
      .on(t.processedAt)
      .where(sql`${t.payload} IS NOT NULL`),
    index("inbound_update_unprocessed_idx")
      .on(t.receivedAt)
      .where(sql`${t.processedAt} IS NULL`),
    check("inbound_update_outcome_ck", sql`${t.outcome} IS NULL OR length(${t.outcome}) <= 40`),
  ],
);

/**
 * A staff user's Telegram account (one each, one user per account). Unlinked
 * rows are kept for history; only one live link per user and per account.
 */
export const userLink = telegramSchema.table(
  "user_link",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    tgUsername: text("tg_username"),
    tgName: text("tg_name"),
    languageCode: text("language_code"),
    linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
    unlinkedAt: timestamp("unlinked_at", { withTimezone: true }),
    unlinkedBy: uuid("unlinked_by"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("user_link_user_live_uq")
      .on(t.userId)
      .where(sql`${t.unlinkedAt} IS NULL`),
    uniqueIndex("user_link_tg_live_uq")
      .on(t.tgUserId)
      .where(sql`${t.unlinkedAt} IS NULL`),
    index("user_link_user_idx").on(t.userId),
    index("user_link_unlinked_by_idx").on(t.unlinkedBy),
    check("user_link_unlinked_ck", sql`(${t.unlinkedAt} IS NULL) = (${t.unlinkedBy} IS NULL)`),
    check("user_link_username_ck", sql`${t.tgUsername} IS NULL OR length(${t.tgUsername}) <= 64`),
    check("user_link_name_ck", sql`${t.tgName} IS NULL OR length(${t.tgName}) <= 200`),
    check("user_link_lang_ck", sql`${t.languageCode} IS NULL OR length(${t.languageCode}) <= 16`),
  ],
);

/** One-time link codes (SHA-256 only), 10 minutes, single use (docs/SECURITY.md section 5). */
export const linkCode = telegramSchema.table(
  "link_code",
  {
    codeHash: text("code_hash").primaryKey(),
    userId: uuid("user_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("link_code_hash_ck", sql`${t.codeHash} ~ '^[0-9a-f]{64}$'`),
    index("link_code_user_idx").on(t.userId, t.createdAt),
  ],
);

/**
 * What the bot says, written in the transaction that decided it and sent by
 * the `telegram.send` job once (the id is derived from its cause, so a
 * repeated job writes nothing new and a sent row is never sent again).
 */
export const outbound = telegramSchema.table(
  "outbound",
  {
    id: uuid().primaryKey(),
    tgChatId: bigint("tg_chat_id", { mode: "number" }).notNull(),
    replyTo: bigint("reply_to", { mode: "number" }),
    text: text().notNull(),
    keyboard: jsonb(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    tgMessageId: bigint("tg_message_id", { mode: "number" }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
  },
  (t) => [
    check("outbound_text_ck", sql`length(${t.text}) BETWEEN 1 AND 4096`),
    check("outbound_sent_ck", sql`(${t.sentAt} IS NULL) = (${t.tgMessageId} IS NULL)`),
    check("outbound_state_ck", sql`${t.sentAt} IS NULL OR ${t.failedAt} IS NULL`),
    index("outbound_unsent_idx")
      .on(t.createdAt)
      .where(sql`${t.sentAt} IS NULL AND ${t.failedAt} IS NULL`),
  ],
);

/**
 * Who the bot has seen writing in which group (Telegram Users page, F12:
 * "groups seen in"). One row per group and Telegram account, its last time.
 */
export const chatMember = telegramSchema.table(
  "chat_member",
  {
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id),
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.tgUserId] }),
    index("chat_member_tg_idx").on(t.tgUserId),
  ],
);
