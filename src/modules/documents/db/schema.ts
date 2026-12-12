import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Postgres schema owned by the documents module (docs/DATABASE.md section 6).
 * M1 phase 10: stored files and their generic links. Templates join in phase
 * 11. FKs to identity.user are in the hand-written part of the migration.
 */
export const documentsSchema = pgSchema("documents");

export const file = documentsSchema.table(
  "file",
  {
    id: uuid().primaryKey(),
    bucket: text().notNull(),
    /** '{module}/{yyyy}/{mm}/{uuid}': never derived from the uploaded name. */
    objectKey: text("object_key").notNull().unique(),
    originalName: text("original_name").notNull(),
    /** Sniffed from the bytes, never taken from the client. */
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text().notNull(),
    ownerModule: text("owner_module").notNull(),
    uploadStatus: text("upload_status").notNull().default("pending"),
    scanStatus: text("scan_status").notNull().default("not_scanned"),
    uploadedBy: uuid("uploaded_by"),
    /** Direct uploads: when the uploader asked for the check (queued once, ADR-022). */
    verifyRequestedAt: timestamp("verify_requested_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check("file_size_ck", sql`${t.sizeBytes} > 0`),
    check("file_sha256_ck", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check("file_upload_status_ck", sql`${t.uploadStatus} IN ('pending','verified','rejected')`),
    check(
      "file_scan_status_ck",
      sql`${t.scanStatus} IN ('not_scanned','clean','infected','skipped')`,
    ),
    check("file_owner_module_ck", sql`${t.ownerModule} ~ '^[a-z]{2,32}$'`),
    check("file_original_name_ck", sql`length(${t.originalName}) BETWEEN 1 AND 255`),
    index("file_uploaded_by_idx").on(t.uploadedBy),
    index("file_pending_uploader_idx")
      .on(t.uploadedBy)
      .where(sql`${t.uploadStatus} = 'pending'`),
    index("file_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.uploadStatus} = 'pending'`),
  ],
);

export const fileLink = documentsSchema.table(
  "file_link",
  {
    fileId: uuid("file_id")
      .notNull()
      .references(() => file.id),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    role: text().notNull().default("attachment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.fileId, t.entityType, t.entityId] }),
    index("file_link_entity_idx").on(t.entityType, t.entityId),
    index("file_link_created_by_idx").on(t.createdBy),
    check("file_link_entity_type_ck", sql`${t.entityType} ~ '^[a-z_]{2,40}$'`),
  ],
);
