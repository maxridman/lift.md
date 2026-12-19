import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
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
  DECLINE_REASONS,
  MAX_KEYWORD,
  MAX_LOOKBACK_DAYS,
  MAX_NOTE,
  MAX_PLATFORM,
  PARTICIPATION_STATUSES,
  RULE_KINDS,
  TENDER_DECISIONS,
  TENDER_SOURCES,
} from "../engine/tenders";

/**
 * Postgres schema owned by the tenders module (ADR-095, docs/DATABASE.md).
 * Public tenders from MTender that match the rules, the procurement
 * department's decision and its participation. What MTender publishes
 * (lots, items, documents, awards) is kept as it was read, in jsonb, and
 * replaced on each change; the CRM's own data is in columns. Users are named
 * by id only; no cross-schema foreign keys. Nothing is deleted; a rule is switched off.
 */
export const tendersSchema = pgSchema("tenders");

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
const at = (name: string) => timestamp(name, { withTimezone: true });
const bani = (name: string) => bigint(name, { mode: "bigint" });

export const tender = tendersSchema.table(
  "tender",
  {
    id: uuid().primaryKey(),
    source: text().notNull(),
    /** The process id on the source, e.g. ocds-b3wdp1-MD-1796914483022. */
    ocid: text().notNull(),
    /** Every stage id of the process (plan, tender, negotiation). */
    stageIds: text("stage_ids").array().notNull(),
    title: text().notNull(),
    description: text(),
    buyerName: text("buyer_name"),
    buyerIdno: text("buyer_idno"),
    region: text(),
    valueBani: bani("value_bani"),
    currency: text(),
    mainCpv: text("main_cpv"),
    cpv: text().array().notNull(),
    /** Why it matched: the rule values that hit. */
    matchedCpv: text("matched_cpv").array().notNull(),
    matchedKeywords: text("matched_keywords").array().notNull(),
    procurementMethod: text("procurement_method"),
    tenderStatus: text("tender_status"),
    statusDetails: text("status_details"),
    bidDeadline: at("bid_deadline"),
    enquiryDeadline: at("enquiry_deadline"),
    /** The bid deadline while the source says bids are taken; null otherwise. */
    openUntil: at("open_until"),
    publishedAt: at("published_at"),
    sourceChangedAt: at("source_changed_at").notNull(),
    /** Lots, items, documents and awards as read (amounts as strings of bani). */
    lots: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    items: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    documents: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    awards: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    decision: text().notNull().default("suggested"),
    declineReason: text("decline_reason"),
    decisionNote: text("decision_note"),
    decidedBy: uuid("decided_by"),
    decidedAt: at("decided_at"),
    version: integer().notNull().default(1),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("tender_source_ck", sql.raw(`source IN (${list(TENDER_SOURCES)})`)),
    check("tender_decision_ck", sql.raw(`decision IN (${list(TENDER_DECISIONS)})`)),
    check(
      "tender_decline_reason_ck",
      sql.raw(`decline_reason IS NULL OR decline_reason IN (${list(DECLINE_REASONS)})`),
    ),
    check(
      "tender_declined_ck",
      sql`(${t.decision} = 'declined') = (${t.declineReason} IS NOT NULL)`,
    ),
    check(
      "tender_decided_ck",
      sql`(${t.decision} = 'suggested') = (${t.decidedAt} IS NULL AND ${t.decidedBy} IS NULL)`,
    ),
    check(
      "tender_note_ck",
      sql.raw(`decision_note IS NULL OR length(decision_note) BETWEEN 1 AND ${MAX_NOTE}`),
    ),
    check("tender_title_ck", sql`length(${t.title}) BETWEEN 1 AND 2000`),
    check("tender_value_ck", sql`${t.valueBani} IS NULL OR ${t.valueBani} >= 0`),
    check("tender_version_ck", sql`${t.version} >= 1`),
    uniqueIndex("tender_source_ocid_uq").on(t.source, t.ocid),
    index("tender_decision_open_idx").on(t.decision, t.openUntil),
    index("tender_changed_idx").on(t.sourceChangedAt),
  ],
);

export const participation = tendersSchema.table(
  "participation",
  {
    tenderId: uuid("tender_id")
      .primaryKey()
      .references(() => tender.id),
    status: text().notNull().default("preparing"),
    leadUserId: uuid("lead_user_id"),
    platform: text(),
    guaranteeBani: bani("guarantee_bani"),
    guaranteeBank: text("guarantee_bank"),
    guaranteeDueOn: date("guarantee_due_on", { mode: "string" }),
    submittedAt: at("submitted_at"),
    /** What MTender's awards suggest (won, lost); a person confirms it in `status`. */
    suggestedOutcome: text("suggested_outcome"),
    notes: text(),
    /** Questions sent to the buyer (clarifications) and their answers, as text. */
    questions: text(),
    /** The last deadline reminder sent (3, 1 or 0 days before); each goes out once. */
    remindedDays: smallint("reminded_days"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("participation_status_ck", sql.raw(`status IN (${list(PARTICIPATION_STATUSES)})`)),
    check(
      "participation_submitted_ck",
      sql`${t.status} IN ('preparing', 'withdrawn') OR ${t.submittedAt} IS NOT NULL`,
    ),
    check(
      "participation_outcome_ck",
      sql`${t.suggestedOutcome} IS NULL OR ${t.suggestedOutcome} IN ('won','lost')`,
    ),
    check(
      "participation_questions_ck",
      sql.raw(`questions IS NULL OR length(questions) <= ${MAX_NOTE}`),
    ),
    check("participation_reminded_ck", sql`${t.remindedDays} IS NULL OR ${t.remindedDays} >= 0`),
    check(
      "participation_platform_ck",
      sql.raw(`platform IS NULL OR length(platform) BETWEEN 1 AND ${MAX_PLATFORM}`),
    ),
    check("participation_guarantee_ck", sql`${t.guaranteeBani} IS NULL OR ${t.guaranteeBani} >= 0`),
    check(
      "participation_bank_ck",
      sql`${t.guaranteeBank} IS NULL OR length(${t.guaranteeBank}) BETWEEN 1 AND 200`,
    ),
    check("participation_notes_ck", sql.raw(`notes IS NULL OR length(notes) <= ${MAX_NOTE}`)),
    check("participation_version_ck", sql`${t.version} >= 1`),
  ],
);

/** Our price per lot; a tender without lots on the source uses the lot id `-`. */
export const participationLot = tendersSchema.table(
  "participation_lot",
  {
    tenderId: uuid("tender_id")
      .notNull()
      .references(() => participation.tenderId),
    lotId: text("lot_id").notNull(),
    priceBani: bani("price_bani"),
    vatIncluded: boolean("vat_included").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.tenderId, t.lotId] }),
    check("participation_lot_price_ck", sql`${t.priceBani} IS NULL OR ${t.priceBani} >= 0`),
    check("participation_lot_id_ck", sql`length(${t.lotId}) BETWEEN 1 AND 100`),
  ],
);

export const rule = tendersSchema.table(
  "rule",
  {
    id: uuid().primaryKey(),
    kind: text().notNull(),
    value: text().notNull(),
    active: boolean().notNull().default(true),
    createdBy: uuid("created_by"),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("rule_kind_ck", sql.raw(`kind IN (${list(RULE_KINDS)})`)),
    check(
      "rule_value_ck",
      sql.raw(
        `(kind = 'cpv' AND value ~ '^[0-9]{8}(-[0-9])?$') OR (kind = 'keyword' AND length(value) BETWEEN 2 AND ${MAX_KEYWORD})`,
      ),
    ),
    uniqueIndex("rule_kind_value_uq").on(t.kind, sql`lower(${t.value})`),
  ],
);

/** One row: the module's settings. */
export const setting = tendersSchema.table(
  "setting",
  {
    id: smallint().primaryKey().default(1),
    lookbackDays: integer("lookback_days").notNull(),
    platforms: text().array().notNull(),
    version: integer().notNull().default(1),
    updatedBy: uuid("updated_by"),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  () => [
    check("setting_single_ck", sql`id = 1`),
    check("setting_lookback_ck", sql.raw(`lookback_days BETWEEN 1 AND ${MAX_LOOKBACK_DAYS}`)),
  ],
);

/** Where the daily read of a source stands (one row per source). */
export const syncState = tendersSchema.table(
  "sync_state",
  {
    source: text().primaryKey(),
    /** The feed's own cursor (MTender: the `offset` time it returned last). */
    cursor: text(),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
    lastOkAt: at("last_ok_at"),
    lastError: text("last_error"),
    /** Counts of the last run: read, matched, created, updated, failed. */
    lastCounts: jsonb("last_counts"),
    requestedBy: uuid("requested_by"),
    requestedAt: at("requested_at"),
  },
  () => [check("sync_state_source_ck", sql.raw(`source IN (${list(TENDER_SOURCES)})`))],
);
