import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { NOTE_STATUSES, type NoteText } from "../engine/notes";

/**
 * Postgres schema owned by the help module (ADR-100 step 6,
 * docs/DATABASE.md): company notes on help articles. The articles themselves
 * are code (`articles/`), so a note names its article by id. Notes are never
 * deleted; archiving hides one and keeps its history.
 */
export const helpSchema = pgSchema("help");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const note = helpSchema.table(
  "note",
  {
    id: uuid().primaryKey(),
    /** The article id in code, e.g. "elevator-board". */
    articleId: text("article_id").notNull(),
    /** {ro?, ru?, en?}: at least one language; a missing one shows a written one. */
    body: jsonb().$type<NoteText>().notNull(),
    /** A picture (documents.file, owner module "help"). */
    imageFileId: uuid("image_file_id"),
    status: text().notNull(),
    authorId: uuid("author_id").notNull(),
    version: integer().notNull().default(1),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("note_status_ck", sql.raw(`status IN (${list(NOTE_STATUSES)})`)),
    check("note_article_ck", sql`${t.articleId} ~ '^[a-z][a-z0-9-]{1,59}$'`),
    check("note_body_ck", sql`jsonb_typeof(${t.body}) = 'object' AND ${t.body} <> '{}'::jsonb`),
    check("note_version_ck", sql`${t.version} >= 1`),
    index("note_article_idx").on(t.articleId, t.status, t.createdAt),
    index("note_author_idx").on(t.authorId),
  ],
);
