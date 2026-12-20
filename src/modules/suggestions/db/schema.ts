import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import {
  MAX_BENEFIT,
  MAX_COMMENT,
  MAX_PAGE,
  MAX_REASON,
  MAX_TEXT,
  MAX_TITLE,
  MAX_VERSION,
  SUGGESTION_KINDS,
  SUGGESTION_STATUSES,
  SUGGESTION_URGENCIES,
} from "../engine/suggestions";

/**
 * Postgres schema owned by the suggestions module (ADR-100 part C,
 * docs/DATABASE.md): improvement requests from staff, comments, support
 * ("+1") and attached files. User columns get hand-written FKs to
 * identity."user" in the migration. Requests and comments are never deleted;
 * a person may take back their own support (DELETE on vote only).
 */
export const suggestionsSchema = pgSchema("suggestions");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const request = suggestionsSchema.table(
  "request",
  {
    id: uuid().primaryKey(),
    /** Shown as #12; given by the database in order of sending. */
    number: integer().generatedAlwaysAsIdentity().notNull().unique("request_number_uq"),
    kind: text().notNull(),
    /** The window's path without the locale ("/servicing/board"), when sent from its Help tab. */
    pagePath: text("page_path"),
    /** The window's name as its author saw it, in their language. */
    pageLabel: text("page_label"),
    title: text().notNull(),
    currentText: text("current_text"),
    proposalText: text("proposal_text").notNull(),
    benefitText: text("benefit_text"),
    urgency: text().notNull().default("normal"),
    status: text().notNull().default("new"),
    plannedVersion: text("planned_version"),
    declineReason: text("decline_reason"),
    duplicateOf: uuid("duplicate_of"),
    authorId: uuid("author_id").notNull(),
    /** The author's role when they sent it (their department), for the manager's filter. */
    authorRole: text("author_role").notNull(),
    version: integer().notNull().default(1),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("request_kind_ck", sql.raw(`kind IN (${list(SUGGESTION_KINDS)})`)),
    check("request_urgency_ck", sql.raw(`urgency IN (${list(SUGGESTION_URGENCIES)})`)),
    check("request_status_ck", sql.raw(`status IN (${list(SUGGESTION_STATUSES)})`)),
    check("request_title_ck", sql.raw(`length(title) BETWEEN 3 AND ${MAX_TITLE}`)),
    check("request_proposal_ck", sql.raw(`length(proposal_text) BETWEEN 1 AND ${MAX_TEXT}`)),
    check(
      "request_current_ck",
      sql.raw(`current_text IS NULL OR length(current_text) BETWEEN 1 AND ${MAX_TEXT}`),
    ),
    check(
      "request_benefit_ck",
      sql.raw(`benefit_text IS NULL OR length(benefit_text) BETWEEN 1 AND ${MAX_BENEFIT}`),
    ),
    check(
      "request_page_ck",
      sql.raw(
        `(page_path IS NULL OR (page_path LIKE '/%' AND length(page_path) <= ${MAX_PAGE})) AND (page_label IS NULL OR length(page_label) BETWEEN 1 AND 120)`,
      ),
    ),
    check(
      "request_version_text_ck",
      sql.raw(`planned_version IS NULL OR length(planned_version) BETWEEN 1 AND ${MAX_VERSION}`),
    ),
    check(
      "request_declined_ck",
      sql.raw(
        `(status = 'declined') = (decline_reason IS NOT NULL) AND (decline_reason IS NULL OR length(decline_reason) BETWEEN 1 AND ${MAX_REASON})`,
      ),
    ),
    check(
      "request_duplicate_ck",
      sql`(${t.status} = 'duplicate') = (${t.duplicateOf} IS NOT NULL) AND ${t.duplicateOf} IS DISTINCT FROM ${t.id}`,
    ),
    check("request_version_ck", sql`${t.version} >= 1`),
    foreignKey({ name: "request_duplicate_fk", columns: [t.duplicateOf], foreignColumns: [t.id] }),
    index("request_status_idx").on(t.status, t.createdAt),
    index("request_author_idx").on(t.authorId, t.createdAt),
  ],
);

export const comment = suggestionsSchema.table(
  "comment",
  {
    id: uuid().primaryKey(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => request.id),
    authorId: uuid("author_id").notNull(),
    body: text().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("comment_body_ck", sql.raw(`length(body) BETWEEN 1 AND ${MAX_COMMENT}`)),
    index("comment_request_idx").on(t.requestId, t.createdAt),
  ],
);

export const vote = suggestionsSchema.table(
  "vote",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => request.id),
    userId: uuid("user_id").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "vote_pk", columns: [t.requestId, t.userId] })],
);

/** Files sent with a request (documents.file ids, owner module "suggestions"); each file once. */
export const attachment = suggestionsSchema.table(
  "attachment",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => request.id),
    fileId: uuid("file_id").primaryKey(),
  },
  (t) => [index("attachment_request_idx").on(t.requestId)],
);
