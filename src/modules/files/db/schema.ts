import { sql } from "drizzle-orm";
import { check, index, pgSchema, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
