import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  CALL_FAILURES,
  CALL_STATUSES,
  LENGTHS,
  LOCALES,
  MAX_ADDRESS,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MODELS,
  OPEN_STATUSES,
  SPEED,
  STABILITY,
  TONES,
  VOICE_MODELS,
} from "../engine/limits";
import type { RefKind } from "../tools/refs";

/**
 * Postgres schema owned by the secretary module (ADR-123, docs/DATABASE.md):
 * her character, each person's format, the provider's voice engines, calls
 * with the records they opened, and questions she could not answer. No words
 * of a call are kept. User columns get hand-written FKs to identity."user" in
 * the migration.
 */
export const secretarySchema = pgSchema("secretary");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });
const within = (column: string, max: number) => `length(${column}) BETWEEN 1 AND ${max}`;

/** One row: the character and the voice for each language, the same for everyone. */
export const settings = secretarySchema.table(
  "settings",
  {
    id: smallint().primaryKey(),
    nameRo: text("name_ro").notNull(),
    nameRu: text("name_ru").notNull(),
    nameEn: text("name_en").notNull(),
    tone: text({ enum: TONES }).notNull().default("warm"),
    answerLength: text("answer_length", { enum: LENGTHS }).notNull().default("normal"),
    jokes: boolean().notNull().default(true),
    instructions: text().notNull().default(""),
    /** The provider's voice for each language; null uses ELEVENLABS_VOICE_ID. */
    voiceIdRo: text("voice_id_ro"),
    voiceIdRu: text("voice_id_ru"),
    voiceIdEn: text("voice_id_en"),
    /** Before migration 0135 the one voice for all languages. No longer read; to be dropped. */
    voiceId: text("voice_id"),
    voiceModel: text("voice_model", { enum: VOICE_MODELS }).notNull().default("v4"),
    /** Hundredths. */
    speed: smallint().notNull().default(100),
    stability: smallint().notNull().default(50),
    model: text({ enum: MODELS }).notNull().default("fast"),
    version: integer().notNull().default(1),
    updatedBy: uuid("updated_by"),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  () => [
    check("settings_one_ck", sql.raw("id = 1")),
    check(
      "settings_names_ck",
      sql.raw(["name_ro", "name_ru", "name_en"].map((c) => within(c, MAX_NAME)).join(" AND ")),
    ),
    check("settings_tone_ck", sql.raw(`tone IN (${list(TONES)})`)),
    check("settings_length_ck", sql.raw(`answer_length IN (${list(LENGTHS)})`)),
    check("settings_voice_model_ck", sql.raw(`voice_model IN (${list(VOICE_MODELS)})`)),
    check("settings_model_ck", sql.raw(`model IN (${list(MODELS)})`)),
    check("settings_instructions_ck", sql.raw(`length(instructions) <= ${MAX_INSTRUCTIONS}`)),
    check("settings_voice_ck", sql.raw("voice_id IS NULL OR voice_id ~ '^[A-Za-z0-9]{8,64}$'")),
    check(
      "settings_voices_ck",
      sql.raw(
        ["voice_id_ro", "voice_id_ru", "voice_id_en"]
          .map((c) => `(${c} IS NULL OR ${c} ~ '^[A-Za-z0-9]{8,64}$')`)
          .join(" AND "),
      ),
    ),
    check(
      "settings_sound_ck",
      sql.raw(
        `speed BETWEEN ${SPEED.min} AND ${SPEED.max} AND stability BETWEEN ${STABILITY.min} AND ${STABILITY.max}`,
      ),
    ),
  ],
);

/** How she talks to one person; null in a column means "as for everyone". */
export const person = secretarySchema.table(
  "person",
  {
    userId: uuid("user_id").primaryKey(),
    language: text({ enum: LOCALES }),
    addressRo: text("address_ro"),
    addressRu: text("address_ru"),
    addressEn: text("address_en"),
    tone: text({ enum: TONES }),
    answerLength: text("answer_length", { enum: LENGTHS }),
    jokes: boolean(),
    /** Said to her on top of the instructions for everyone. */
    instructions: text(),
    version: integer().notNull().default(1),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  () => [
    check("person_language_ck", sql.raw(`language IN (${list(LOCALES)})`)),
    check("person_tone_ck", sql.raw(`tone IN (${list(TONES)})`)),
    check(
      "person_instructions_ck",
      sql.raw(`instructions IS NULL OR ${within("instructions", MAX_INSTRUCTIONS)}`),
    ),
    check("person_length_ck", sql.raw(`answer_length IN (${list(LENGTHS)})`)),
    check(
      "person_address_ck",
      sql.raw(
        ["address_ro", "address_ru", "address_en"]
          .map((c) => `(${c} IS NULL OR ${within(c, MAX_ADDRESS)})`)
          .join(" AND "),
      ),
    ),
  ],
);

/** The provider's engine for each language, and the public keys it signs its connections with. */
export const engine = secretarySchema.table(
  "engine",
  {
    locale: text({ enum: LOCALES }).primaryKey(),
    engineId: text("engine_id").notNull(),
    issuer: text().notNull(),
    keys: jsonb().$type<{ kid: string; pub: string }[]>().notNull(),
    /** Of the settings it was last given; another value means it must be updated. */
    configHash: text("config_hash").notNull(),
    syncedAt: at("synced_at").notNull(),
  },
  (t) => [
    check("engine_locale_ck", sql.raw(`locale IN (${list(LOCALES)})`)),
    uniqueIndex("engine_id_uq").on(t.engineId),
  ],
);

export const call = secretarySchema.table(
  "call",
  {
    id: uuid().primaryKey(),
    userId: uuid("user_id").notNull(),
    /** The sign-in it was started from; signing out ends her answers. */
    sessionId: uuid("session_id").notNull(),
    locale: text({ enum: LOCALES }).notNull(),
    status: text({ enum: CALL_STATUSES }).notNull().default("requested"),
    failure: text({ enum: CALL_FAILURES }),
    /** The provider's id of the conversation; the voice service accepts no other. */
    conversationId: text("conversation_id"),
    engineId: text("engine_id"),
    /** Lets one browser join. Erased when the browser has it. */
    token: text(),
    greeting: text(),
    /** The held cost of the voice (assistant.paid_call). */
    paidCallId: uuid("paid_call_id"),
    questions: integer().notNull().default(0),
    createdAt: at("created_at").notNull().defaultNow(),
    startedAt: at("started_at"),
    endedAt: at("ended_at"),
    seconds: integer(),
  },
  (t) => [
    check("call_locale_ck", sql.raw(`locale IN (${list(LOCALES)})`)),
    check("call_status_ck", sql.raw(`status IN (${list(CALL_STATUSES)})`)),
    check(
      "call_failure_ck",
      sql.raw(
        `(status = 'failed') = (failure IS NOT NULL) AND (failure IS NULL OR failure IN (${list(CALL_FAILURES)}))`,
      ),
    ),
    check("call_token_ck", sql.raw("token IS NULL OR status = 'ready'")),
    check("call_ended_ck", sql.raw("(status IN ('ended','failed')) = (ended_at IS NOT NULL)")),
    // One call at a time per person.
    uniqueIndex("call_open_uq")
      .on(t.userId)
      .where(sql.raw(`status IN (${list(OPEN_STATUSES)})`)),
    uniqueIndex("call_conversation_uq").on(t.conversationId),
    index("call_user_idx").on(t.userId, t.createdAt),
    index("call_created_idx").on(t.createdAt),
  ],
);

/** What she looked up in a call, and the records it opened. Never what was said. */
export const lookup = secretarySchema.table(
  "lookup",
  {
    callId: uuid("call_id")
      .notNull()
      .references(() => call.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    tool: text().notNull(),
    outcome: text().notNull(),
    links: jsonb().$type<{ kind: RefKind; id: string; label: string }[]>().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "lookup_pk", columns: [t.callId, t.seq] }),
    check("lookup_outcome_ck", sql.raw("outcome IN ('ok','no_access','error')")),
  ],
);

/** Questions she had no answer to, for whoever manages her. Without the asker's name. */
export const unanswered = secretarySchema.table(
  "unanswered",
  {
    id: uuid().primaryKey(),
    locale: text({ enum: LOCALES }).notNull(),
    question: text().notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("unanswered_question_ck", sql.raw(within("question", 300))),
    index("unanswered_created_idx").on(t.createdAt),
  ],
);
