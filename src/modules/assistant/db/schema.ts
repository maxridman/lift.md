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
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  FAILURES,
  LINE_PURPOSES,
  LINES,
  MAX_ANSWER,
  MAX_AUDIO_BYTES,
  MAX_BUDGET_CENTS,
  MAX_QUESTION,
  QUESTION_STATUSES,
  SPEECH_STATUSES,
} from "../engine/limits";

/**
 * Postgres schema owned by the assistant module (ADR-105, docs/DATABASE.md):
 * questions with their answers, paid calls to providers, and the monthly
 * budget. A question is its author's only and is deleted after 90 days; a
 * paid call holds no text and stays. User columns get hand-written FKs to
 * identity."user" in the migration.
 */
export const assistantSchema = pgSchema("assistant");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const question = assistantSchema.table(
  "question",
  {
    id: uuid().primaryKey(),
    conversationId: uuid("conversation_id").notNull(),
    authorId: uuid("author_id").notNull(),
    locale: text().notNull(),
    /** Help article of the window it was asked from; the address itself is never kept. */
    pageArticleId: text("page_article_id"),
    /** Null while a spoken question is not transcribed yet. */
    body: text(),
    spoken: boolean().notNull().default(false),
    status: text({ enum: QUESTION_STATUSES }).notNull().default("waiting"),
    attempts: smallint().notNull().default(0),
    leaseUntil: at("lease_until"),
    answer: text(),
    /** False: the help does not cover it. */
    answered: boolean(),
    guideId: text("guide_id"),
    articleIds: text("article_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    companyRule: boolean("company_rule").notNull().default(false),
    failure: text({ enum: FAILURES }),
    /** Read the answer aloud as soon as it is there. */
    speak: boolean().notNull().default(false),
    speech: text({ enum: SPEECH_STATUSES }).notNull().default("none"),
    /** When the spoken answer last changed state, so a lost one is given up. */
    speechAt: timestamp("speech_at", { withTimezone: true }),
    createdAt: at("created_at").notNull().defaultNow(),
    finishedAt: at("finished_at"),
  },
  (t) => [
    check("question_locale_ck", sql.raw("locale IN ('ro','ru','en')")),
    check("question_status_ck", sql.raw(`status IN (${list(QUESTION_STATUSES)})`)),
    check(
      "question_failure_ck",
      sql.raw(
        `(status = 'failed') = (failure IS NOT NULL) AND (failure IS NULL OR failure IN (${list(FAILURES)}))`,
      ),
    ),
    check(
      "question_body_ck",
      sql.raw(
        `CASE WHEN body IS NULL THEN spoken AND status <> 'answered' ELSE length(body) BETWEEN 1 AND ${MAX_QUESTION} END`,
      ),
    ),
    check("question_speech_ck", sql.raw(`speech IN (${list(SPEECH_STATUSES)})`)),
    check(
      "question_answer_ck",
      sql.raw(
        `(status = 'answered') = (answered IS NOT NULL) AND (answer IS NULL OR length(answer) BETWEEN 1 AND ${MAX_ANSWER})`,
      ),
    ),
    check(
      "question_finished_ck",
      sql.raw("(status IN ('answered','failed')) = (finished_at IS NOT NULL)"),
    ),
    // One question at a time per person.
    uniqueIndex("question_open_uq")
      .on(t.authorId)
      .where(sql.raw("status IN ('waiting','working')")),
    index("question_author_idx").on(t.authorId, t.createdAt),
    index("question_created_idx").on(t.createdAt),
  ],
);

const bytes = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
});

/**
 * Recordings, for a short time only: a spoken question until it is
 * transcribed, a spoken answer for a day. Kept here and not in documents,
 * which never deletes a file. Its rows are left out of the nightly dump.
 */
export const audio = assistantSchema.table(
  "audio",
  {
    questionId: uuid("question_id")
      .notNull()
      .references(() => question.id, { onDelete: "cascade" }),
    kind: text({ enum: ["question", "answer"] }).notNull(),
    mimeType: text("mime_type").notNull(),
    bytes: bytes().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "audio_pk", columns: [t.questionId, t.kind] }),
    check("audio_kind_ck", sql.raw("kind IN ('question','answer')")),
    check("audio_mime_ck", sql.raw("mime_type IN ('audio/mp4','audio/webm','audio/mpeg')")),
    check("audio_size_ck", sql.raw(`octet_length(bytes) BETWEEN 1 AND ${MAX_AUDIO_BYTES}`)),
    index("audio_created_idx").on(t.createdAt),
  ],
);

export const paidCall = assistantSchema.table(
  "paid_call",
  {
    id: uuid().primaryKey(),
    /** Emptied when the question is deleted; the cost stays. */
    questionId: uuid("question_id").references(() => question.id, { onDelete: "set null" }),
    userId: uuid("user_id").notNull(),
    provider: text().notNull(),
    purpose: text().notNull(),
    model: text().notNull(),
    /** Micro-dollars: the most the call can cost, held before it is made. */
    reservedMicroUsd: bigint("reserved_micro_usd", { mode: "number" }).notNull(),
    /** Micro-dollars: what it cost. Null while running, and for good when the outcome is unknown. */
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" }),
    inputTokens: integer("input_tokens"),
    cachedTokens: integer("cached_tokens"),
    outputTokens: integer("output_tokens"),
    createdAt: at("created_at").notNull().defaultNow(),
    settledAt: at("settled_at"),
  },
  (t) => [
    check("paid_call_provider_ck", sql.raw("provider IN ('anthropic','elevenlabs')")),
    check(
      "paid_call_purpose_ck",
      sql.raw(`purpose IN (${list(Object.values(LINE_PURPOSES).flat())})`),
    ),
    check(
      "paid_call_cost_ck",
      sql.raw("reserved_micro_usd >= 0 AND (cost_micro_usd IS NULL OR cost_micro_usd >= 0)"),
    ),
    index("paid_call_created_idx").on(t.createdAt),
    index("paid_call_question_idx").on(t.questionId),
  ],
);

/** One row per budget line, numbered as in LINES: 1 the assistant, 2 the parts search (ADR-108), 3 the voice secretary (ADR-123). Every reservation locks its row. */
export const settings = assistantSchema.table(
  "settings",
  {
    id: smallint().primaryKey(),
    monthlyBudgetCents: integer("monthly_budget_cents").notNull(),
    version: integer().notNull().default(1),
    updatedBy: uuid("updated_by"),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  () => [
    check("settings_line_ck", sql.raw("id IN (1,2,3)")),
    check("settings_budget_ck", sql.raw(`monthly_budget_cents BETWEEN 0 AND ${MAX_BUDGET_CENTS}`)),
  ],
);

/** The bell about a budget, once per line, month and level. */
export const budgetNotice = assistantSchema.table(
  "budget_notice",
  {
    line: text().notNull().default("assistant"),
    month: text().notNull(),
    level: text().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "budget_notice_pk", columns: [t.line, t.month, t.level] }),
    check("budget_notice_line_ck", sql.raw(`line IN (${list(LINES)})`)),
    check("budget_notice_level_ck", sql.raw("level IN ('warning','reached')")),
    check("budget_notice_month_ck", sql.raw("month ~ '^[0-9]{4}-[0-9]{2}$'")),
  ],
);
