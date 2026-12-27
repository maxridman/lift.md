import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { LEVELS, SPACES } from "../engine/access";

/**
 * Postgres schema owned by the files module (M9, ADR-070, docs/DATABASE.md).
 * Only `lift_app` reaches it (no `lift_readonly`, no `v_public_*` view):
 * private storage is personal. The bytes live in `documents.file`; an entry
 * points at one. Grants, cross-schema FKs and the name uniqueness are in the
 * hand-written part of the migration. Deleting moves to the bin
 * (`deleted_at`); the purge job removes binned rows after 30 days.
 */
export const filesSchema = pgSchema("files");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const folder = filesSchema.table(
  "folder",
  {
    id: uuid().primaryKey(),
    space: text().notNull(),
    /** Private storage's owner; null for shared folders. */
    ownerId: uuid("owner_id"),
    /** Null for a top folder (of the owner's My Files, or of Shared Files). */
    parentId: uuid("parent_id"),
    /** The shared top folder whose rights hold here (itself for a top folder); null in private. */
    rootId: uuid("root_id"),
    name: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    deletedAt: at("deleted_at"),
    deletedBy: uuid("deleted_by"),
  },
  (t) => [
    check("folder_space_ck", sql.raw(`space IN (${list(SPACES)})`)),
    check("folder_name_ck", sql`length(${t.name}) BETWEEN 1 AND 200`),
    check(
      "folder_owner_ck",
      sql`(${t.space} = 'private') = (${t.ownerId} IS NOT NULL) AND (${t.space} = 'shared') = (${t.rootId} IS NOT NULL)`,
    ),
    check("folder_deleted_ck", sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL)`),
    index("folder_parent_idx").on(t.parentId),
    index("folder_owner_idx").on(t.ownerId),
    index("folder_root_idx").on(t.rootId),
    index("folder_bin_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
  ],
);

export const folderAccess = filesSchema.table(
  "folder_access",
  {
    /** A shared top folder. */
    folderId: uuid("folder_id").notNull(),
    userId: uuid("user_id").notNull(),
    level: text().notNull(),
    grantedBy: uuid("granted_by").notNull(),
    grantedAt: at("granted_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.folderId, t.userId] }),
    check("folder_access_level_ck", sql.raw(`level IN (${list(LEVELS)})`)),
    index("folder_access_user_idx").on(t.userId),
  ],
);

export const entry = filesSchema.table(
  "entry",
  {
    id: uuid().primaryKey(),
    space: text().notNull(),
    ownerId: uuid("owner_id"),
    /** Null only at the top of someone's My Files; shared files are always in a folder. */
    folderId: uuid("folder_id"),
    /** documents.file holding the bytes (owner module `files`). */
    fileId: uuid("file_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    deletedAt: at("deleted_at"),
    deletedBy: uuid("deleted_by"),
  },
  (t) => [
    check("entry_space_ck", sql.raw(`space IN (${list(SPACES)})`)),
    check(
      "entry_place_ck",
      sql`(${t.space} = 'private') = (${t.ownerId} IS NOT NULL) AND (${t.space} = 'private' OR ${t.folderId} IS NOT NULL)`,
    ),
    check("entry_deleted_ck", sql`(${t.deletedAt} IS NULL) = (${t.deletedBy} IS NULL)`),
    index("entry_folder_idx").on(t.folderId),
    index("entry_owner_idx").on(t.ownerId),
    index("entry_file_idx").on(t.fileId),
    index("entry_bin_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
  ],
);

/**
 * A link for someone outside the company (ADR-111): one file or one folder,
 * a password and a date. The address itself is never kept, only its SHA-256.
 * The target has no foreign key: the purge deletes it freely, and a link
 * whose target is gone doesn't open.
 */
export const link = filesSchema.table(
  "link",
  {
    id: uuid().primaryKey(),
    /** SHA-256 of the token in the address, hex. */
    tokenHash: text("token_hash").notNull(),
    /** scrypt, with its salt. */
    passwordHash: text("password_hash").notNull(),
    entryId: uuid("entry_id"),
    folderId: uuid("folder_id"),
    /** For whom, in the author's words. */
    recipient: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    expiresAt: at("expires_at").notNull(),
    closedAt: at("closed_at"),
    /** Null with `closedAt` set: closed itself after too many wrong passwords. */
    closedBy: uuid("closed_by"),
    failedAttempts: integer("failed_attempts").notNull().default(0),
  },
  (t) => [
    uniqueIndex("link_token_uq").on(t.tokenHash),
    check("link_target_ck", sql`num_nonnulls(${t.entryId}, ${t.folderId}) = 1`),
    check("link_recipient_ck", sql`length(${t.recipient}) BETWEEN 1 AND 200`),
    check("link_closed_ck", sql`${t.closedBy} IS NULL OR ${t.closedAt} IS NOT NULL`),
    index("link_author_idx").on(t.createdBy),
    index("link_expires_idx").on(t.expiresAt),
  ],
);

export const LINK_EVENTS = ["opened", "downloaded"] as const;

/** What was done with a link and when; never who by or from where. */
export const linkEvent = filesSchema.table(
  "link_event",
  {
    id: uuid().primaryKey(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => link.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    /** The file, for a download. */
    entryId: uuid("entry_id"),
    at: at("at").notNull(),
  },
  (t) => [
    check("link_event_kind_ck", sql.raw(`kind IN (${list(LINK_EVENTS)})`)),
    index("link_event_link_idx").on(t.linkId, t.at),
    index("link_event_at_idx").on(t.at),
  ],
);

/** Password tries of one visitor in the current window; kept for a day. */
export const linkAttempt = filesSchema.table(
  "link_attempt",
  {
    linkId: uuid("link_id")
      .notNull()
      .references(() => link.id, { onDelete: "cascade" }),
    /** Keyed hash of the address, different for each link. */
    addressHash: text("address_hash").notNull(),
    windowStart: at("window_start").notNull(),
    count: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.linkId, t.addressHash] }),
    index("link_attempt_window_idx").on(t.windowStart),
  ],
);
