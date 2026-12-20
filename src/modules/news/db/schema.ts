import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { type LocalText, MAX_REASON, POST_KINDS, POST_STATUSES } from "../engine/news";

/**
 * Postgres schema owned by the news module (ADR-100 part B,
 * docs/DATABASE.md): company news written in the CRM and who has read what.
 * CRM version notes are code (`releases/`), never copied here. Posts are never
 * deleted (archived instead); read marks are a person's own and never removed.
 */
export const newsSchema = pgSchema("news");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const post = newsSchema.table(
  "post",
  {
    id: uuid().primaryKey(),
    kind: text().notNull(),
    /** {ro?, ru?, en?}: at least one language; a missing one shows a written one. */
    title: jsonb().$type<LocalText>().notNull(),
    body: jsonb().$type<LocalText>().notNull(),
    /** A picture (documents.file, owner module "news"). */
    imageFileId: uuid("image_file_id"),
    /** Important only: stays on top of the feed until this day. */
    pinnedUntil: date("pinned_until"),
    status: text().notNull(),
    declineReason: text("decline_reason"),
    authorId: uuid("author_id").notNull(),
    publishedBy: uuid("published_by"),
    publishedAt: at("published_at"),
    version: integer().notNull().default(1),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("post_kind_ck", sql.raw(`kind IN (${list(POST_KINDS)})`)),
    check("post_status_ck", sql.raw(`status IN (${list(POST_STATUSES)})`)),
    check("post_title_ck", sql`jsonb_typeof(${t.title}) = 'object' AND ${t.title} <> '{}'::jsonb`),
    check("post_body_ck", sql`jsonb_typeof(${t.body}) = 'object' AND ${t.body} <> '{}'::jsonb`),
    check(
      "post_published_ck",
      sql`(${t.publishedAt} IS NOT NULL) = (${t.publishedBy} IS NOT NULL)
        AND (${t.status} <> 'published' OR ${t.publishedAt} IS NOT NULL)`,
    ),
    check(
      "post_declined_ck",
      sql.raw(
        `(status = 'declined') = (decline_reason IS NOT NULL) AND (decline_reason IS NULL OR length(decline_reason) BETWEEN 1 AND ${MAX_REASON})`,
      ),
    ),
    check("post_pinned_ck", sql`${t.pinnedUntil} IS NULL OR ${t.kind} = 'important'`),
    check("post_version_ck", sql`${t.version} >= 1`),
    index("post_status_idx").on(t.status, t.publishedAt),
    index("post_author_idx").on(t.authorId, t.createdAt),
  ],
);

/** "This person has seen it": `post:<id>` or `version:<name>#<changes>`. */
export const read = newsSchema.table(
  "read",
  {
    userId: uuid("user_id").notNull(),
    itemKey: text("item_key").notNull(),
    readAt: at("read_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "read_pk", columns: [t.userId, t.itemKey] }),
    check("read_key_ck", sql`length(${t.itemKey}) BETWEEN 5 AND 60`),
    index("read_item_idx").on(t.itemKey),
  ],
);
