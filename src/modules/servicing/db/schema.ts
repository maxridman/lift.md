import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { daterange } from "@/platform/db/columns";

/** Postgres schema owned by the servicing module (docs/DATABASE.md). Tables join in their phase. */
export const servicingSchema = pgSchema("servicing");

/**
 * Who opened which elevator page by QR and when (proof-of-visit signal, not
 * billing input). Append-only. FKs to register and identity are in the
 * hand-written part of the migration; location is not collected (ADR-018).
 */
export const qrScan = servicingSchema.table(
  "qr_scan",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    elevatorId: uuid("elevator_id").notNull(),
    qrTagId: uuid("qr_tag_id").notNull(),
    userId: uuid("user_id").notNull(),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("qr_scan_elevator_idx").on(t.elevatorId, t.scannedAt.desc()),
    index("qr_scan_tag_idx").on(t.qrTagId),
    index("qr_scan_user_idx").on(t.userId),
  ],
);

/**
 * An elevator out of service: [first idle day, return-to-service day), upper
 * null while still idle (docs/DATABASE.md section 4). Reported by servicing
 * or a technician, confirmed or rejected by the head of servicing; only
 * confirmed periods with affects_fee reach billing. The exclusion constraint
 * (no overlap among live, non-rejected periods) and the cross-schema FKs are
 * in the hand-written part of the migration.
 */
export const idlePeriod = servicingSchema.table(
  "idle_period",
  {
    id: uuid().primaryKey(),
    elevatorId: uuid("elevator_id").notNull(),
    period: daterange().notNull(),
    reason: text().notNull(),
    affectsFee: boolean("affects_fee").notNull().default(true),
    status: text().notNull().default("reported"),
    note: text(),
    source: text().notNull().default("web"),
    sourceRef: uuid("source_ref"),
    reportedBy: uuid("reported_by").notNull(),
    confirmedBy: uuid("confirmed_by"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    rejectedBy: uuid("rejected_by"),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check("idle_period_period_ck", sql`NOT isempty(${t.period}) AND NOT lower_inf(${t.period})`),
    check(
      "idle_period_reason_ck",
      sql`${t.reason} IN ('breakdown','awaiting_parts','client_request','power_outage','modernisation','inspection','other')`,
    ),
    check("idle_period_status_ck", sql`${t.status} IN ('reported','confirmed','rejected')`),
    check("idle_period_source_ck", sql`${t.source} IN ('web','qr','telegram','import')`),
    check("idle_period_note_ck", sql`${t.note} IS NULL OR char_length(${t.note}) <= 2000`),
    check(
      "idle_period_confirmed_ck",
      sql`(${t.status} = 'confirmed') = (${t.confirmedBy} IS NOT NULL AND ${t.confirmedAt} IS NOT NULL)`,
    ),
    check(
      "idle_period_rejected_ck",
      sql`(${t.status} = 'rejected') = (${t.rejectedBy} IS NOT NULL AND ${t.rejectedAt} IS NOT NULL)`,
    ),
    // The Head of Servicing's queue (M2 phase 4).
    index("idle_period_reported_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'reported' AND ${t.deletedAt} IS NULL`),
    index("idle_period_elevator_idx")
      .on(t.elevatorId, sql`lower(${t.period}) DESC`)
      .where(sql`${t.deletedAt} IS NULL`),
    uniqueIndex("idle_period_open_idx")
      .on(t.elevatorId)
      .where(sql`upper_inf(${t.period}) AND ${t.deletedAt} IS NULL AND ${t.status} <> 'rejected'`),
  ],
);

/** A spare part installed on an elevator; approved billable parts are billed in their month. */
export const sparePartCharge = servicingSchema.table(
  "spare_part_charge",
  {
    id: uuid().primaryKey(),
    elevatorId: uuid("elevator_id").notNull(),
    installedOn: date("installed_on", { mode: "string" }).notNull(),
    partName: text("part_name").notNull(),
    partCode: text("part_code"),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull().default("buc"),
    unitPriceBani: bigint("unit_price_bani", { mode: "bigint" }),
    billable: boolean().notNull().default(true),
    status: text().notNull().default("requested"),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedBy: uuid("rejected_by"),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    billInMonth: date("bill_in_month", { mode: "string" }),
    procurementRequestId: uuid("procurement_request_id"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check("spare_part_quantity_ck", sql`${t.quantity} > 0`),
    check("spare_part_price_ck", sql`${t.unitPriceBani} IS NULL OR ${t.unitPriceBani} >= 0`),
    check("spare_part_status_ck", sql`${t.status} IN ('requested','approved','rejected')`),
    check("spare_part_name_ck", sql`char_length(${t.partName}) BETWEEN 1 AND 200`),
    check(
      "spare_part_approved_ck",
      // An approved part may wait for its price: the accountant sets it later (ADR-074, remark 2).
      sql`${t.status} <> 'approved' OR (${t.approvedBy} IS NOT NULL AND ${t.approvedAt} IS NOT NULL)`,
    ),
    check(
      "spare_part_rejected_ck",
      sql`(${t.status} = 'rejected') = (${t.rejectedBy} IS NOT NULL AND ${t.rejectedAt} IS NOT NULL)`,
    ),
    check("spare_part_unit_ck", sql`char_length(${t.unit}) BETWEEN 1 AND 10`),
    check("spare_part_code_ck", sql`${t.partCode} IS NULL OR char_length(${t.partCode}) <= 60`),
    check(
      "spare_part_bill_month_ck",
      sql`${t.billInMonth} IS NULL OR extract(day FROM ${t.billInMonth}) = 1`,
    ),
    // Billing inputs: by elevator and install month, or by the later month a late part bills in.
    index("spare_part_month_idx")
      .on(t.elevatorId, t.installedOn)
      .where(sql`${t.deletedAt} IS NULL AND ${t.status} = 'approved' AND ${t.billable}`),
    index("spare_part_bill_month_idx")
      .on(t.billInMonth)
      .where(sql`${t.billInMonth} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    index("spare_part_requested_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'requested' AND ${t.deletedAt} IS NULL`),
    index("spare_part_elevator_idx")
      .on(t.elevatorId, t.installedOn.desc())
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

/**
 * Photos, videos and files that show a requested part (CRM revision 1,
 * remark 2): the Telegram report's media and what the approver adds. They go
 * on to the purchase request with the part. FK to documents in the
 * hand-written part of migration 0075.
 */
export const sparePartFile = servicingSchema.table(
  "spare_part_file",
  {
    sparePartId: uuid("spare_part_id")
      .notNull()
      .references(() => sparePartCharge.id),
    fileId: uuid("file_id").notNull(),
    position: smallint().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.sparePartId, t.fileId] }),
    uniqueIndex("spare_part_file_file_idx").on(t.fileId),
  ],
);

/** The elevator's field history: visits, repairs, notes and documents. */
export const serviceLogEntry = servicingSchema.table(
  "service_log_entry",
  {
    id: uuid().primaryKey(),
    elevatorId: uuid("elevator_id").notNull(),
    kind: text().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    body: text(),
    idlePeriodId: uuid("idle_period_id").references(() => idlePeriod.id),
    sparePartChargeId: uuid("spare_part_charge_id").references(() => sparePartCharge.id),
    source: text().notNull().default("web"),
    authorId: uuid("author_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "service_log_kind_ck",
      sql`${t.kind} IN ('maintenance_visit','repair','inspection','emergency_call','note','document','false_call','rescue','ups_discharge')`,
    ),
    check("service_log_body_ck", sql`${t.body} IS NULL OR char_length(${t.body}) <= 5000`),
    check("service_log_source_ck", sql`${t.source} IN ('web','qr','telegram','import')`),
    index("service_log_elevator_idx")
      .on(t.elevatorId, t.occurredAt.desc())
      .where(sql`${t.deletedAt} IS NULL`),
  ],
);

/**
 * The last reminder of a lift's full UPS discharge (ADR-118): one row per
 * lift, for the due day it was sent about. FK to register.elevator by hand.
 */
export const upsReminder = servicingSchema.table("ups_reminder", {
  elevatorId: uuid("elevator_id").primaryKey(),
  dueOn: date("due_on", { mode: "string" }).notNull(),
  sentOn: date("sent_on", { mode: "string" }).notNull(),
});

/** Files attached to a log entry (uploads arrive in M2 phase 3). */
export const serviceLogFile = servicingSchema.table(
  "service_log_file",
  {
    entryId: uuid("entry_id")
      .notNull()
      .references(() => serviceLogEntry.id),
    fileId: uuid("file_id").notNull(),
    position: smallint().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.entryId, t.fileId] }),
    // A file belongs to one log entry only.
    uniqueIndex("service_log_file_file_idx").on(t.fileId),
  ],
);

/**
 * A visit's voice note as text (2026-12-14, Max: transcribed like the
 * bot's). One row per audio file of a log entry: a row without text is a
 * worker's lease on the paid speech-to-text call (`claimed_at`), a row with
 * `transcribed_at` is done. The text is personal data: shown in the lift's
 * history, never logged or audited as text. FK to documents.file by hand.
 */
export const fileTranscript = servicingSchema.table(
  "file_transcript",
  {
    fileId: uuid("file_id").primaryKey(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => serviceLogEntry.id),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull(),
    transcribedAt: timestamp("transcribed_at", { withTimezone: true }),
    provider: text(),
    model: text(),
    language: text(),
    confidence: numeric({ precision: 4, scale: 3 }),
    text: text(),
  },
  (t) => [
    check("file_transcript_text_ck", sql`${t.text} IS NULL OR char_length(${t.text}) <= 20000`),
    check(
      "file_transcript_language_ck",
      sql`${t.language} IS NULL OR char_length(${t.language}) <= 8`,
    ),
    check(
      "file_transcript_confidence_ck",
      sql`${t.confidence} IS NULL OR (${t.confidence} >= 0 AND ${t.confidence} <= 1)`,
    ),
    // Done exactly when the text, provider and model are stored.
    check(
      "file_transcript_done_ck",
      sql`(${t.transcribedAt} IS NULL) = (${t.text} IS NULL) AND (${t.text} IS NULL) = (${t.provider} IS NULL) AND (${t.provider} IS NULL) = (${t.model} IS NULL)`,
    ),
    index("file_transcript_entry_idx").on(t.entryId),
  ],
);

/**
 * Which technicians service which elevator (M5, ADR-063; OQ-26: technicians
 * see their assigned lifts first). Ending an assignment sets unassigned_at;
 * at most one live assignment per elevator and user.
 */
export const elevatorAssignment = servicingSchema.table(
  "elevator_assignment",
  {
    id: uuid().primaryKey(),
    elevatorId: uuid("elevator_id").notNull(),
    userId: uuid("user_id").notNull(),
    assignedBy: uuid("assigned_by").notNull(),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    unassignedBy: uuid("unassigned_by"),
    unassignedAt: timestamp("unassigned_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("elevator_assignment_live_uq")
      .on(t.elevatorId, t.userId)
      .where(sql`${t.unassignedAt} IS NULL`),
    index("elevator_assignment_assigned_by_idx").on(t.assignedBy),
    index("elevator_assignment_unassigned_by_idx").on(t.unassignedBy),
    check(
      "elevator_assignment_order_ck",
      sql`${t.unassignedAt} IS NULL OR ${t.unassignedAt} >= ${t.assignedAt}`,
    ),
    index("elevator_assignment_user_idx")
      .on(t.userId)
      .where(sql`${t.unassignedAt} IS NULL`),
    check(
      "elevator_assignment_end_ck",
      sql`(${t.unassignedAt} IS NULL) = (${t.unassignedBy} IS NULL)`,
    ),
  ],
);
