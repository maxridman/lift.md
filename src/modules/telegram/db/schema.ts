import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  check,
  index,
  integer,
  jsonb,
  real,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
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
    // 'admin': an administrator that may delete messages (bot v2 cleans a closed visit's chat).
    check("chat_member_ck", sql`${t.botMember} IN ('member','admin','left')`),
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
    /** The reply language the person chose with /language (else Telegram's language_code). */
    botLocale: text("bot_locale"),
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
    check("user_link_bot_locale_ck", sql`${t.botLocale} IS NULL OR ${t.botLocale} IN ('ro', 'ru')`),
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
    /** A button press this message answers (the spinner stops; phase 4). */
    callbackId: text("callback_id"),
    /** The bot's earlier message whose buttons are removed first (the answered question). */
    clearMessageId: bigint("clear_message_id", { mode: "number" }),
    /**
     * No chat message: only a toast on the button press (the text), or only the
     * answered question going away (`clear_message_id`, Max 2026-12-14).
     */
    toast: boolean().notNull().default(false),
    /** Sent without sound: a notice in the person's quiet hours (Max 2026-12-19). */
    silent: boolean().notNull().default(false),
    /**
     * A refresh of this visit's live card (Max 2026-12-14): the text is drawn
     * when it is sent, from the visit as it is then, and edits the card once
     * it exists. A row older than the visit's latest refresh is skipped.
     */
    visitId: uuid("visit_id").references((): AnyPgColumn => visit.id),
    cardVersion: integer("card_version"),
  },
  (t) => [
    check("outbound_text_ck", sql`length(${t.text}) BETWEEN 1 AND 4096`),
    check(
      "outbound_sent_ck",
      sql`${t.toast} OR ${t.visitId} IS NOT NULL OR (${t.sentAt} IS NULL) = (${t.tgMessageId} IS NULL)`,
    ),
    check(
      "outbound_card_ck",
      sql`(${t.visitId} IS NULL) = (${t.cardVersion} IS NULL) AND (${t.visitId} IS NULL OR NOT ${t.toast})`,
    ),
    index("outbound_visit_idx")
      .on(t.visitId)
      .where(sql`${t.visitId} IS NOT NULL`),
    check(
      "outbound_toast_ck",
      sql`NOT ${t.toast} OR ((${t.callbackId} IS NOT NULL OR ${t.clearMessageId} IS NOT NULL) AND ${t.tgMessageId} IS NULL)`,
    ),
    check("outbound_state_ck", sql`${t.sentAt} IS NULL OR ${t.failedAt} IS NULL`),
    index("outbound_unsent_idx")
      .on(t.createdAt)
      .where(sql`${t.sentAt} IS NULL AND ${t.failedAt} IS NULL`),
    // A private reply names the bot message it answers (ADR-090).
    index("outbound_tg_msg_idx")
      .on(t.tgChatId, t.tgMessageId)
      .where(sql`${t.tgMessageId} IS NOT NULL`),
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

/**
 * A field report message (M5 phase 4): what a linked sender wrote or sent in
 * an approved group or the private chat, and what it is about. The target is
 * set once by the sender (named by code or sticker, picked, or inherited by
 * a burst); only a reviewer changes it later.
 */
export const message = telegramSchema.table(
  "message",
  {
    id: uuid().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id),
    tgMessageId: bigint("tg_message_id", { mode: "number" }).notNull(),
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    userId: uuid("user_id").notNull(),
    mediaGroupId: text("media_group_id"),
    kind: text().notNull(),
    text: text(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    targetKind: text("target_kind"),
    elevatorId: uuid("elevator_id"),
    projectId: uuid("project_id"),
    targetVia: text("target_via"),
    burstRootId: uuid("burst_root_id"),
    /** The visit a lift report belongs to (Max 2026-12-14: one query and one card per visit). */
    visitId: uuid("visit_id").references((): AnyPgColumn => visit.id),
    status: text().notNull(),
    /**
     * Typed words that answered "which lift?" (an address, a street): they only pick
     * the lift and are never a note for the office (CRM revision 2 T1, ADR-087).
     */
    answersQuestion: boolean("answers_question").notNull().default(false),
    /**
     * Forwarded from someone else (Max 2026-12-20): the words are not the
     * sender's own, so the bot answers in the sender's language, not theirs.
     */
    forwarded: boolean().notNull().default(false),
    /** When the structurer turned the text or transcript into suggestions (phase 6); once only. */
    structuredAt: timestamp("structured_at", { withTimezone: true }),
    /** A worker is calling the model for it (a lease: one paid call at a time; phase 6). */
    structureClaimedAt: timestamp("structure_claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("message_chat_tg_uq").on(t.chatId, t.tgMessageId),
    index("message_sender_idx").on(t.chatId, t.tgUserId, t.sentAt),
    index("message_media_group_idx")
      .on(t.chatId, t.mediaGroupId)
      .where(sql`${t.mediaGroupId} IS NOT NULL`),
    index("message_burst_idx")
      .on(t.burstRootId)
      .where(sql`${t.burstRootId} IS NOT NULL`),
    index("message_user_idx").on(t.userId),
    index("message_visit_idx")
      .on(t.visitId, t.sentAt)
      .where(sql`${t.visitId} IS NOT NULL`),
    index("message_elevator_idx")
      .on(t.elevatorId)
      .where(sql`${t.elevatorId} IS NOT NULL`),
    index("message_project_idx")
      .on(t.projectId)
      .where(sql`${t.projectId} IS NOT NULL`),
    // The sweep of reports the structurer never finished (phase 6).
    index("message_unstructured_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'ready' AND ${t.structuredAt} IS NULL`),
    check(
      "message_kind_ck",
      sql`${t.kind} IN ('text','photo','video','voice','audio','document','location')`,
    ),
    check("message_text_ck", sql`${t.text} IS NULL OR length(${t.text}) <= 4096`),
    check("message_status_ck", sql`${t.status} IN ('awaiting_target','ready')`),
    check(
      "message_target_ck",
      sql`(${t.targetKind} IS NULL AND ${t.elevatorId} IS NULL AND ${t.projectId} IS NULL)
        OR (${t.targetKind} = 'elevator' AND ${t.elevatorId} IS NOT NULL AND ${t.projectId} IS NULL)
        OR (${t.targetKind} = 'project' AND ${t.projectId} IS NOT NULL)
        OR (${t.targetKind} = 'none' AND ${t.elevatorId} IS NULL AND ${t.projectId} IS NULL)`,
    ),
    check(
      "message_ready_ck",
      sql`(${t.status} = 'ready') = (${t.targetKind} IS NOT NULL)
        AND (${t.targetKind} IS NULL) = (${t.targetVia} IS NULL)`,
    ),
    check(
      "message_via_ck",
      // 'visit': a message naming no lift joined the sender's open visit (bot v2, ADR-091).
      sql`${t.targetVia} IS NULL OR ${t.targetVia} IN ('code','qr','picked','burst','reviewer','reminder','visit')`,
    ),
    check(
      "message_visit_ck",
      sql`${t.visitId} IS NULL OR (${t.targetKind} = 'elevator' AND ${t.elevatorId} IS NOT NULL)`,
    ),
    check(
      "message_media_group_ck",
      sql`${t.mediaGroupId} IS NULL OR length(${t.mediaGroupId}) <= 64`,
    ),
  ],
);

/** A Telegram file of a message; fetched and scanned in phase 5. */
export const media = telegramSchema.table(
  "media",
  {
    id: uuid().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id),
    tgFileId: text("tg_file_id").notNull(),
    tgFileUniqueId: text("tg_file_unique_id").notNull(),
    kind: text().notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    fileId: uuid("file_id"),
    status: text().notNull().default("pending"),
    /** A worker is sending it to speech-to-text (a lease: one paid call at a time; phase 6). */
    transcribeClaimedAt: timestamp("transcribe_claimed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One row per file of a message; the same file in another message is its own row.
    uniqueIndex("media_message_file_uq").on(t.messageId, t.tgFileUniqueId),
    index("media_file_idx")
      .on(t.fileId)
      .where(sql`${t.fileId} IS NOT NULL`),
    check("media_kind_ck", sql`${t.kind} IN ('photo','video','voice','audio','document')`),
    check(
      "media_status_ck",
      sql`${t.status} IN ('pending','stored','too_large','infected','failed')`,
    ),
    check("media_ids_ck", sql`length(${t.tgFileId}) <= 256 AND length(${t.tgFileUniqueId}) <= 128`),
  ],
);

/**
 * The bot's open question to one sender in one chat ("which lift?"): one per
 * sender and chat, closed when answered, replaced by a newer one, or expired
 * after 2 hours. A button counts only on the question's own message.
 */
export const conversation = telegramSchema.table(
  "conversation",
  {
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id),
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    step: text().notNull(),
    rootMessageId: uuid("root_message_id")
      .notNull()
      .references(() => message.id),
    options: jsonb().notNull(),
    promptOutboundId: uuid("prompt_outbound_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.chatId, t.tgUserId] }),
    index("conversation_root_idx").on(t.rootMessageId),
    check("conversation_step_ck", sql`${t.step} IN ('pick','search','detail')`),
  ],
);

/**
 * The speech-to-text result of a voice or audio message (M5 phase 6). The
 * text is personal data: never logged, only shown to reviewers.
 */
export const transcript = telegramSchema.table(
  "transcript",
  {
    messageId: uuid("message_id")
      .primaryKey()
      .references(() => message.id),
    provider: text().notNull(),
    model: text().notNull(),
    language: text(),
    confidence: real(),
    text: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("transcript_text_ck", sql`length(${t.text}) <= 20000`),
    check("transcript_language_ck", sql`${t.language} IS NULL OR length(${t.language}) <= 8`),
    check(
      "transcript_confidence_ck",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
  ],
);

/**
 * What a report probably asks for (M5 phase 6, F11): a stop, its end, a
 * part, a visit, project progress, or "other" for the office to read. It
 * changes nothing until a reviewer confirms it (phase 8). The target is the
 * message's at the time; only a reviewer changes it.
 */
export const suggestion = telegramSchema.table(
  "suggestion",
  {
    id: uuid().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id),
    position: integer().notNull(),
    kind: text().notNull(),
    origin: text().notNull(),
    targetKind: text("target_kind").notNull(),
    elevatorId: uuid("elevator_id"),
    projectId: uuid("project_id"),
    proposal: jsonb().notNull(),
    status: text().notNull().default("pending"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    rejectReason: text("reject_reason"),
    appliedRef: text("applied_ref"),
    /**
     * An installation problem the installer says stops the launch (true) or not
     * (false); null until answered (CRM revision 2 T3, ADR-090).
     */
    blocksLaunch: boolean("blocks_launch"),
    /** A blocking problem cleared on the project page or by Close and Archive. */
    blockerSolvedAt: timestamp("blocker_solved_at", { withTimezone: true }),
    blockerSolvedBy: uuid("blocker_solved_by"),
    version: integer().notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("suggestion_blocker_idx")
      .on(t.projectId)
      .where(sql`${t.blocksLaunch} AND ${t.blockerSolvedAt} IS NULL`),
    check(
      "suggestion_blocker_solved_ck",
      sql`(${t.blockerSolvedAt} IS NULL) = (${t.blockerSolvedBy} IS NULL)
        AND (${t.blockerSolvedAt} IS NULL OR ${t.blocksLaunch} IS TRUE)`,
    ),
    uniqueIndex("suggestion_message_position_uq").on(t.messageId, t.origin, t.position),
    index("suggestion_pending_idx")
      .on(t.targetKind, t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    index("suggestion_elevator_idx")
      .on(t.elevatorId)
      .where(sql`${t.elevatorId} IS NOT NULL`),
    index("suggestion_project_idx")
      .on(t.projectId)
      .where(sql`${t.projectId} IS NOT NULL`),
    check(
      "suggestion_kind_ck",
      sql`${t.kind} IN ('idle_start','idle_end','part','visit','progress','media','other')`,
    ),
    check("suggestion_origin_ck", sql`${t.origin} IN ('structurer','button')`),
    check(
      "suggestion_status_ck",
      sql`${t.status} IN ('pending','confirmed','rejected','superseded','archived')`,
    ),
    check("suggestion_position_ck", sql`${t.position} BETWEEN 0 AND 9`),
    check(
      "suggestion_target_ck",
      sql`(${t.targetKind} = 'elevator' AND ${t.elevatorId} IS NOT NULL AND ${t.projectId} IS NULL)
        OR (${t.targetKind} = 'project' AND ${t.projectId} IS NOT NULL)
        OR (${t.targetKind} = 'none' AND ${t.elevatorId} IS NULL AND ${t.projectId} IS NULL)`,
    ),
    check(
      "suggestion_decided_ck",
      sql`(${t.status} IN ('confirmed','rejected','archived')) = (${t.decidedAt} IS NOT NULL)
        AND (${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)`,
    ),
    check(
      "suggestion_reject_ck",
      sql`(${t.status} = 'rejected') = (${t.rejectReason} IS NOT NULL)
        AND (${t.rejectReason} IS NULL OR length(${t.rejectReason}) BETWEEN 1 AND 500)`,
    ),
    check("suggestion_version_ck", sql`${t.version} >= 1`),
  ],
);

/**
 * A reminder about a stop that is still open (M5 phase 9, F8): at most one
 * a day per stop, three in all. The idle period and the user are other
 * modules' ids (FKs added by hand in the migration). The "Back in service"
 * button under it carries this row's id; only `user_id` may press it.
 */
export const reminder = telegramSchema.table(
  "reminder",
  {
    id: uuid().primaryKey(),
    idlePeriodId: uuid("idle_period_id").notNull(),
    day: date({ mode: "string" }).notNull(),
    elevatorId: uuid("elevator_id").notNull(),
    userId: uuid("user_id").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("reminder_stop_day_uq").on(t.idlePeriodId, t.day),
    index("reminder_user_idx").on(t.userId),
    index("reminder_elevator_idx").on(t.elevatorId),
  ],
);

/**
 * Paid provider calls a sender started on one Chisinau day (M5 phase 10):
 * `stt` (speech-to-text) and `llm` (the model). `tg_user_id` 0 counts every
 * sender together, the daily total. A call is spent before it is made and
 * refused once the day's limit is reached (engine/limits.ts).
 */
export const paidCall = telegramSchema.table(
  "paid_call",
  {
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    day: date({ mode: "string" }).notNull(),
    kind: text().notNull(),
    calls: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tgUserId, t.day, t.kind] }),
    check("paid_call_kind_ck", sql`${t.kind} IN ('stt','llm')`),
    check("paid_call_calls_ck", sql`${t.calls} >= 1`),
  ],
);

/**
 * Mini App launches already used to sign in (ADR-066): each signed launch
 * opens at most one session. Kept an hour, well past the 5-minute window in
 * which a launch is accepted, then deleted by the next sign-in.
 */
export const launchUse = telegramSchema.table(
  "launch_use",
  {
    hash: text("hash").primaryKey(),
    tgUserId: bigint("tg_user_id", { mode: "number" }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("launch_use_used_at_idx").on(t.usedAt),
    check("launch_use_hash_ck", sql`${t.hash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * A technician's visit to one lift, as one chat reports it (Max 2026-12-14):
 * every report on that lift in that chat on that Chisinau day joins it, so
 * the office reviews one query and the chat shows one live card that the bot
 * keeps editing. It ends with the card's Close visit button or with the day.
 * The elevator and the users are other modules' ids.
 */
export const visit = telegramSchema.table(
  "visit",
  {
    id: uuid().primaryKey(),
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chat.id),
    elevatorId: uuid("elevator_id").notNull(),
    day: date({ mode: "string" }).notNull(),
    openedBy: uuid("opened_by").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    lastReportAt: timestamp("last_report_at", { withTimezone: true }).notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by"),
    closeReason: text("close_reason"),
    /** The last "visit still open" reminder (CRM revision 2 T2). */
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
    /** Bot v2: the closed visit's messages were queued for deletion (only the card stays). */
    chatCleanedAt: timestamp("chat_cleaned_at", { withTimezone: true }),
    /** The card in the chat, once sent; later refreshes edit it. */
    cardTgMessageId: bigint("card_tg_message_id", { mode: "number" }),
    /** The latest refresh queued, and the latest one drawn in the chat. */
    cardVersion: integer("card_version").notNull().default(0),
    cardSentVersion: integer("card_sent_version").notNull().default(0),
  },
  (t) => [
    uniqueIndex("visit_open_uq")
      .on(t.chatId, t.elevatorId)
      .where(sql`${t.closedAt} IS NULL`),
    index("visit_elevator_idx").on(t.elevatorId, t.day),
    // The one-minute sweeps (bot v2 PR D): visits still open by day, closed ones to clean.
    index("visit_open_day_idx")
      .on(t.day)
      .where(sql`${t.closedAt} IS NULL`),
    index("visit_to_clean_idx")
      .on(t.closedAt)
      .where(sql`${t.closedAt} IS NOT NULL AND ${t.chatCleanedAt} IS NULL`),
    check(
      "visit_close_reason_ck",
      // 'button' is a close before CRM revision 2 T2 (no reason asked yet); done to other are
      // ADR-088's reasons; in_service, out_of_service and auto (20:00) are bot v2's (ADR-091).
      sql`${t.closeReason} IS NULL OR ${t.closeReason} IN ('button','day_end','done','needs_parts','will_return','other','rescue','in_service','out_of_service','auto')`,
    ),
    check(
      "visit_closed_ck",
      sql`(${t.closedAt} IS NULL) = (${t.closeReason} IS NULL)
        AND coalesce(${t.closeReason} NOT IN ('day_end', 'auto'), false) = (${t.closedBy} IS NOT NULL)`,
    ),
    check("visit_card_ck", sql`${t.cardSentVersion} BETWEEN 0 AND ${t.cardVersion}`),
  ],
);

/**
 * Ask on a query card (CRM revision 2 T3, ADR-090): an office question sent
 * to a person's private chat about a report (the card's anchor message), and
 * the answer they give by replying to it. `outbound_id` is the bot message
 * that carried the question; a reply to its Telegram message is the answer.
 */
export const queryQuestion = telegramSchema.table(
  "query_question",
  {
    id: uuid().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id),
    visitId: uuid("visit_id").references((): AnyPgColumn => visit.id),
    askedBy: uuid("asked_by").notNull(),
    toUserId: uuid("to_user_id").notNull(),
    text: text().notNull(),
    outboundId: uuid("outbound_id")
      .notNull()
      .references(() => outbound.id),
    answer: text(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("query_question_message_idx").on(t.messageId),
    index("query_question_visit_idx")
      .on(t.visitId)
      .where(sql`${t.visitId} IS NOT NULL`),
    uniqueIndex("query_question_outbound_uq").on(t.outboundId),
    check("query_question_text_ck", sql`length(${t.text}) BETWEEN 1 AND 1000`),
    check(
      "query_question_answer_ck",
      sql`(${t.answer} IS NULL) = (${t.answeredAt} IS NULL)
        AND (${t.answer} IS NULL OR length(${t.answer}) BETWEEN 1 AND 4096)`,
    ),
  ],
);

/**
 * Make Task on a query card (ADR-090): the tasks made from a report (the
 * card's anchor message). The task itself is the tasks module's (source
 * `query`); this row only links it to the card.
 */
export const queryTask = telegramSchema.table(
  "query_task",
  {
    taskId: uuid("task_id").primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id),
    visitId: uuid("visit_id").references((): AnyPgColumn => visit.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("query_task_message_idx").on(t.messageId),
    index("query_task_visit_idx")
      .on(t.visitId)
      .where(sql`${t.visitId} IS NOT NULL`),
  ],
);

/**
 * A notice for a person's private chat (ADR-097): a CRM bell notice or a
 * task message. `held` waits for the end of the person's quiet hours
 * (`send_after`); `sent` was queued (it counts towards the burst limit);
 * `folded` was over the limit and waits for one "N more" message, after
 * which it is `summarized`; `dropped` was held but the person was unlinked,
 * deactivated or lost the right before it could go. The id is the outbound cause id, so a notice is
 * queued once. Rows older than 30 days are deleted.
 */
export const notice = telegramSchema.table(
  "notice",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    tgChatId: bigint("tg_chat_id", { mode: "number" }).notNull(),
    text: text().notNull(),
    keyboard: jsonb(),
    /** The right the notice needs and its kind; both checked again when a held notice is released. */
    permission: text().notNull(),
    category: text().notNull(),
    state: text().notNull(),
    sendAfter: timestamp("send_after", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("notice_state_ck", sql`${t.state} IN ('held','sent','folded','summarized','dropped')`),
    check("notice_held_ck", sql`(${t.state} = 'held') = (${t.sendAfter} IS NOT NULL)`),
    check("notice_text_ck", sql`length(${t.text}) BETWEEN 1 AND 4096`),
    index("notice_user_idx").on(t.userId, t.state, t.updatedAt),
    index("notice_held_idx")
      .on(t.sendAfter)
      .where(sql`${t.state} = 'held'`),
    index("notice_folded_idx")
      .on(t.userId, t.updatedAt)
      .where(sql`${t.state} = 'folded'`),
    index("notice_settled_idx")
      .on(t.updatedAt)
      .where(sql`${t.state} <> 'held'`),
  ],
);
