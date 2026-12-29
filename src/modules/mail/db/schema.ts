import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { bytea } from "@/platform/db/schema";

import {
  ATTACHMENT_STATES,
  DIRECTIONS,
  LINK_ENTITY_TYPES,
  MAIL_PROVIDERS,
  MAILBOX_KINDS,
  MAILBOX_STATUSES,
  MATCH_KINDS,
  OUTGOING_KINDS,
  OUTGOING_STATUSES,
  PARTICIPANT_ROLES,
  THREAD_STATUSES,
} from "../engine/model";

/**
 * Postgres schema owned by the mail module (ADR-065, docs/DATABASE.md).
 * Mail is personal data: only `lift_app` reaches this schema (no
 * `lift_readonly`, no `v_public_*` view). A personal mailbox is read only by
 * its owner; shared mailboxes only by their members. Grants, cross-schema
 * FKs and guard triggers are in the hand-written part of the migration.
 * Messages are append-only; purge and erase delete whole threads.
 */
export const mailSchema = pgSchema("mail");

const citext = customType<{ data: string }>({ dataType: () => "citext" });
const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const mailbox = mailSchema.table(
  "mailbox",
  {
    id: uuid().primaryKey(),
    kind: text().notNull(),
    /** Never changes: another provider's copy of the mailbox is another row. */
    provider: text().notNull().default("gmail"),
    address: citext().notNull(),
    /** The owner of a personal mailbox; null for shared ones. */
    ownerId: uuid("owner_id"),
    displayName: text("display_name"),
    status: text().notNull().default("connecting"),
    /**
     * Gmail: the history id the next sync starts from; null until the backfill
     * has run. Zoho: `imap` once the backfill has run (message_location holds the rest).
     */
    historyId: text("history_id"),
    lastSyncAt: at("last_sync_at"),
    errorCode: text("error_code"),
    connectedBy: uuid("connected_by").notNull(),
    connectedAt: at("connected_at").notNull().defaultNow(),
    disconnectedAt: at("disconnected_at"),
    version: integer().notNull().default(1),
  },
  (t) => [
    check("mailbox_kind_ck", sql.raw(`kind IN (${list(MAILBOX_KINDS)})`)),
    check("mailbox_provider_ck", sql.raw(`provider IN (${list(MAIL_PROVIDERS)})`)),
    check("mailbox_status_ck", sql.raw(`status IN (${list(MAILBOX_STATUSES)})`)),
    check("mailbox_owner_ck", sql`(${t.kind} = 'personal') = (${t.ownerId} IS NOT NULL)`),
    check("mailbox_address_ck", sql`${t.address} ~ '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'`),
    check(
      "mailbox_disconnected_ck",
      sql`(${t.status} = 'disconnected') = (${t.disconnectedAt} IS NOT NULL)`,
    ),
    check("mailbox_error_ck", sql`${t.errorCode} IS NULL OR ${t.errorCode} ~ '^[a-z_]{1,40}$'`),
    check("mailbox_name_ck", sql`${t.displayName} IS NULL OR length(${t.displayName}) <= 120`),
    check("mailbox_version_ck", sql`${t.version} >= 1`),
    index("mailbox_owner_idx").on(t.ownerId),
  ],
);

/** The refresh token (Gmail) or app-specific password (Zoho), sealed with CREDENTIALS_MASTER_KEY (context `mail:mailbox:<id>`). */
export const mailboxSecret = mailSchema.table("mailbox_secret", {
  mailboxId: uuid("mailbox_id").primaryKey(),
  ciphertext: bytea().notNull(),
  nonce: bytea().notNull(),
  keyVersion: integer("key_version").notNull(),
  scope: text().notNull(),
  rotatedAt: at("rotated_at").notNull().defaultNow(),
});

/** An authorization code or a pasted password waiting for the worker (sealed, deleted once used). */
export const oauthCode = mailSchema.table(
  "oauth_code",
  {
    id: uuid().primaryKey(),
    mailboxId: uuid("mailbox_id").notNull(),
    userId: uuid("user_id").notNull(),
    ciphertext: bytea().notNull(),
    nonce: bytea().notNull(),
    keyVersion: integer("key_version").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [index("oauth_code_mailbox_idx").on(t.mailboxId)],
);

export const inboxMember = mailSchema.table(
  "inbox_member",
  {
    mailboxId: uuid("mailbox_id").notNull(),
    userId: uuid("user_id").notNull(),
    addedBy: uuid("added_by").notNull(),
    addedAt: at("added_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.mailboxId, t.userId] }),
    index("inbox_member_user_idx").on(t.userId),
  ],
);

export const label = mailSchema.table(
  "label",
  {
    mailboxId: uuid("mailbox_id").notNull(),
    gmailId: text("gmail_id").notNull(),
    name: text().notNull(),
    system: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.gmailId] })],
);

export const thread = mailSchema.table(
  "thread",
  {
    id: uuid().primaryKey(),
    mailboxId: uuid("mailbox_id").notNull(),
    gmailThreadId: text("gmail_thread_id").notNull(),
    subject: text().notNull().default(""),
    lastMessageAt: at("last_message_at").notNull(),
    /** Shared inboxes only: the queue state. */
    status: text(),
    assigneeId: uuid("assignee_id"),
    version: integer().notNull().default(1),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("thread_gmail_unique").on(t.mailboxId, t.gmailThreadId),
    check("thread_status_ck", sql.raw(`status IS NULL OR status IN (${list(THREAD_STATUSES)})`)),
    check("thread_subject_ck", sql`length(${t.subject}) <= 1000`),
    check("thread_version_ck", sql`${t.version} >= 1`),
    // Keyset paging of a mailbox's threads: (last_message_at, id) < cursor.
    index("thread_mailbox_last_idx").on(t.mailboxId, t.lastMessageAt.desc(), t.id.desc()),
    // Retention purge across mailboxes.
    index("thread_last_message_idx").on(t.lastMessageAt),
    // The shared-inbox queue.
    index("thread_queue_idx")
      .on(t.mailboxId, t.status)
      .where(sql`${t.status} IS NOT NULL`),
  ],
);

export const threadClient = mailSchema.table(
  "thread_client",
  {
    threadId: uuid("thread_id").notNull(),
    clientId: uuid("client_id").notNull(),
    match: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.clientId] }),
    check("thread_client_match_ck", sql.raw(`match IN (${list(MATCH_KINDS)})`)),
    index("thread_client_client_idx").on(t.clientId, t.threadId),
  ],
);

export const message = mailSchema.table(
  "message",
  {
    id: uuid().primaryKey(),
    threadId: uuid("thread_id").notNull(),
    mailboxId: uuid("mailbox_id").notNull(),
    /** Gmail's id; for Zoho a hash of the message's own headers (engine/imap.ts). */
    gmailId: text("gmail_id").notNull(),
    rfcMessageId: text("rfc_message_id"),
    direction: text().notNull(),
    sentAt: at("sent_at").notNull(),
    fromName: text("from_name"),
    subject: text().notNull().default(""),
    snippet: text().notNull().default(""),
    bodyText: text("body_text").notNull().default(""),
    bodyHtml: text("body_html"),
    sizeBytes: integer("size_bytes").notNull(),
    labelIds: text("label_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    unread: boolean().notNull().default(false),
    trashed: boolean().notNull().default(false),
    importedAt: at("imported_at").notNull().defaultNow(),
  },
  (t) => [
    unique("message_gmail_unique").on(t.mailboxId, t.gmailId),
    check("message_direction_ck", sql.raw(`direction IN (${list(DIRECTIONS)})`)),
    check("message_text_ck", sql`octet_length(${t.bodyText}) <= 1048576`),
    check("message_html_ck", sql`${t.bodyHtml} IS NULL OR octet_length(${t.bodyHtml}) <= 1048576`),
    check("message_size_ck", sql`${t.sizeBytes} >= 0`),
    // Bounded, so one crafted message can't break an index or the sync.
    check(
      "message_rfc_id_ck",
      sql`${t.rfcMessageId} IS NULL OR length(${t.rfcMessageId}) BETWEEN 3 AND 998`,
    ),
    check("message_subject_ck", sql`length(${t.subject}) <= 1000`),
    check("message_snippet_ck", sql`length(${t.snippet}) <= 1000`),
    check("message_from_name_ck", sql`${t.fromName} IS NULL OR length(${t.fromName}) <= 500`),
    index("message_thread_idx").on(t.threadId, t.sentAt),
    // Unread counts per mailbox (menu and picker).
    index("message_unread_idx")
      .on(t.mailboxId)
      .where(sql`${t.unread} AND NOT ${t.trashed}`),
  ],
);

/**
 * Where the copies of a Zoho mailbox's messages lie (ADR-112): IMAP names a
 * message only by its folder and a number that changes when it is moved. A
 * place not seen in one run is `missing`; not seen again, it is deleted, and
 * with its last place the message.
 */
export const messageLocation = mailSchema.table(
  "message_location",
  {
    mailboxId: uuid("mailbox_id").notNull(),
    folder: text().notNull(),
    uidValidity: bigint("uid_validity", { mode: "number" }).notNull(),
    uid: bigint({ mode: "number" }).notNull(),
    /** message.gmail_id. A message that could not be read has a place but no row. */
    messageKey: text("message_key").notNull(),
    seen: boolean().notNull(),
    internalDate: at("internal_date").notNull(),
    missing: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.mailboxId, t.folder, t.uidValidity, t.uid] }),
    check("message_location_key_ck", sql`length(${t.messageKey}) = 64`),
    check("message_location_folder_ck", sql`length(${t.folder}) BETWEEN 1 AND 1000`),
    index("message_location_key_idx").on(t.mailboxId, t.messageKey),
  ],
);

export const participant = mailSchema.table(
  "participant",
  {
    messageId: uuid("message_id").notNull(),
    role: text().notNull(),
    position: integer().notNull(),
    address: citext().notNull(),
    name: text(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.role, t.position] }),
    check("participant_role_ck", sql.raw(`role IN (${list(PARTICIPANT_ROLES)})`)),
    check("participant_address_ck", sql`length(${t.address}) BETWEEN 3 AND 320`),
    check("participant_name_ck", sql`${t.name} IS NULL OR length(${t.name}) <= 500`),
    index("participant_address_idx").on(t.address),
  ],
);

export const attachment = mailSchema.table(
  "attachment",
  {
    id: uuid().primaryKey(),
    messageId: uuid("message_id").notNull(),
    gmailAttachmentId: text("gmail_attachment_id"),
    /** Inline image id (`cid:`), when the part is shown inside the HTML. */
    contentId: text("content_id"),
    filename: text().notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    /** documents.file, once the bytes are stored. */
    fileId: uuid("file_id"),
    state: text().notNull(),
  },
  (t) => [
    check("attachment_state_ck", sql.raw(`state IN (${list(ATTACHMENT_STATES)})`)),
    check("attachment_name_ck", sql`length(${t.filename}) BETWEEN 1 AND 255`),
    check("attachment_size_ck", sql`${t.sizeBytes} >= 0`),
    check("attachment_stored_ck", sql`(${t.state} = 'stored') = (${t.fileId} IS NOT NULL)`),
    index("attachment_message_idx").on(t.messageId),
  ],
);

export const threadLink = mailSchema.table(
  "thread_link",
  {
    threadId: uuid("thread_id").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.entityType, t.entityId] }),
    check("thread_link_type_ck", sql.raw(`entity_type IN (${list(LINK_ENTITY_TYPES)})`)),
    index("thread_link_entity_idx").on(t.entityType, t.entityId),
  ],
);

/** Messages written here (reply, forward, new), sent through the mailbox by the worker. */
export const outgoing = mailSchema.table(
  "outgoing",
  {
    /** Chosen by the browser, so sending the same form twice stores one message. */
    id: uuid().primaryKey(),
    /** The conversation it was written from; null for a new message. */
    threadId: uuid("thread_id"),
    mailboxId: uuid("mailbox_id").notNull(),
    requestedBy: uuid("requested_by").notNull(),
    kind: text().notNull(),
    /** The message answered or forwarded, quoted under the text. */
    sourceMessageId: uuid("source_message_id"),
    fromName: text("from_name"),
    toAddresses: text("to_addresses").array().notNull(),
    ccAddresses: text("cc_addresses")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    bccAddresses: text("bcc_addresses")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    subject: text().notNull(),
    body: text().notNull(),
    withSignature: boolean("with_signature").notNull(),
    /** The address's signature as it was when the message was written. */
    signatureHtml: text("signature_html"),
    /** documents.file ids, in order. */
    attachmentFileIds: uuid("attachment_file_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** mail.attachment ids of the source message that go along with a forward. */
    forwardAttachmentIds: uuid("forward_attachment_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    status: text().notNull().default("queued"),
    gmailId: text("gmail_id"),
    errorCode: text("error_code"),
    /** Recipients the mail server refused although the others got it (Zoho). */
    refusedAddresses: text("refused_addresses")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    requestedAt: at("requested_at").notNull().defaultNow(),
    /** When it was last put in the queue (written, or sent again by hand). */
    queuedAt: at("queued_at").notNull().defaultNow(),
    /** The last time the worker began sending it; a later attempt first looks for it in Gmail. */
    attemptedAt: at("attempted_at"),
    sentAt: at("sent_at"),
  },
  (t) => [
    check("outgoing_status_ck", sql.raw(`status IN (${list(OUTGOING_STATUSES)})`)),
    check("outgoing_kind_ck", sql.raw(`kind IN (${list(OUTGOING_KINDS)})`)),
    check("outgoing_thread_ck", sql`(${t.kind} = 'new') = (${t.threadId} IS NULL)`),
    check("outgoing_subject_ck", sql`length(${t.subject}) <= 1000`),
    check("outgoing_from_name_ck", sql`${t.fromName} IS NULL OR length(${t.fromName}) <= 200`),
    check("outgoing_body_ck", sql`octet_length(${t.body}) <= 262144`),
    check(
      "outgoing_signature_ck",
      sql`${t.signatureHtml} IS NULL OR octet_length(${t.signatureHtml}) <= 65536`,
    ),
    check(
      "outgoing_to_ck",
      sql`cardinality(${t.toAddresses}) BETWEEN 1 AND 50 AND cardinality(${t.ccAddresses}) <= 50 AND cardinality(${t.bccAddresses}) <= 50`,
    ),
    check(
      "outgoing_files_ck",
      sql`cardinality(${t.attachmentFileIds}) <= 20 AND cardinality(${t.forwardAttachmentIds}) <= 20`,
    ),
    check("outgoing_sent_ck", sql`(${t.status} = 'sent') = (${t.sentAt} IS NOT NULL)`),
    index("outgoing_thread_idx").on(t.threadId),
    index("outgoing_source_idx").on(t.sourceMessageId),
    // Messages still on their way or not sent, shown above the list.
    index("outgoing_open_idx")
      .on(t.mailboxId, t.requestedAt)
      .where(sql`${t.status} IN ('queued','failed')`),
    // Sent moments ago, until the sync brings them back.
    index("outgoing_sent_idx")
      .on(t.mailboxId, t.sentAt)
      .where(sql`${t.status} = 'sent'`),
  ],
);

/**
 * The company signature (one row, id = 1), used for every address without its
 * own. Holds the source as typed (text or HTML) with {name}, {email}, {phone}.
 */
export const signatureTemplate = mailSchema.table(
  "signature_template",
  {
    id: integer().primaryKey(),
    html: text().notNull(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("signature_template_one_ck", sql`${t.id} = 1`),
    check("signature_template_size_ck", sql`octet_length(${t.html}) <= 32768`),
  ],
);

/** One address's own signature (a person's or a shared inbox's), set by a Global Admin. */
export const addressSignature = mailSchema.table(
  "address_signature",
  {
    address: citext().primaryKey(),
    /** The source as typed (text or HTML), with the same placeholders as the company's. */
    body: text().notNull(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [check("address_signature_size_ck", sql`octet_length(${t.body}) <= 32768`)],
);

/** Unused: signatures are per address since 2026-12-13 (docs/PROGRESS.md, delete-zone). */
export const signature = mailSchema.table(
  "signature",
  {
    userId: uuid("user_id").primaryKey(),
    html: text().notNull(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [check("signature_size_ck", sql`octet_length(${t.html}) <= 32768`)],
);

/** Public mail providers never used for domain matching (admins can extend the list). */
export const publicDomain = mailSchema.table(
  "public_domain",
  {
    domain: citext().primaryKey(),
    addedBy: uuid("added_by"),
    addedAt: at("added_at").notNull().defaultNow(),
  },
  (t) => [
    check("public_domain_ck", sql`${t.domain} ~ '^([a-z0-9-]+\\.)+([a-z]{2,}|xn--[a-z0-9-]+)$'`),
  ],
);
