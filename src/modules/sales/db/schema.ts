import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  primaryKey,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import {
  BUILDING_STAGES,
  CLIENT_PROJECT_STAGES,
  ELEVATOR_KINDS,
  MACHINE_ROOMS,
} from "../engine/lead";
import { DUE_KINDS, DUE_STAGES } from "../engine/milestones";
import { VAT_TREATMENTS } from "../engine/offer";
import { OPPORTUNITY_SOURCES, OPPORTUNITY_STAGES } from "../engine/pipeline";

/**
 * Postgres schema owned by the sales module (docs/DATABASE.md section 9,
 * ADR-059). A lead is an opportunity in the first column. `opportunity_event`
 * is the opportunity history: append only. Cross-schema FKs, grants, the
 * number sequence and guard triggers are in the hand-written part of 0035.
 */
export const salesSchema = pgSchema("sales");

export { OPPORTUNITY_SOURCES, OPPORTUNITY_STAGES };
export const SPEC_STATUSES = ["requested", "received", "cancelled"] as const;
export const SALES_FILE_PURPOSES = ["spec", "contract_scan", "other"] as const;
export const OFFER_STATUSES = ["draft", "submitted", "approved", "returned", "superseded"] as const;
export const CONTRACT_STATUSES = ["awaiting_registration", "registered", "cancelled"] as const;

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

export const opportunity = salesSchema.table(
  "opportunity",
  {
    id: uuid().primaryKey(),
    number: text().notNull().unique(),
    title: text().notNull(),
    stage: text().notNull().default("lead"),
    position: integer().notNull(),
    prospectName: text("prospect_name"),
    prospectPhone: text("prospect_phone"),
    prospectEmail: text("prospect_email"),
    source: text().notNull().default("other"),
    /** The client's construction project and building (CRM revision 2): optional picks. */
    projectStage: text("project_stage"),
    buildingStage: text("building_stage"),
    clientId: uuid("client_id"),
    buildingId: uuid("building_id"),
    ownerId: uuid("owner_id").notNull(),
    estimatedBani: bigint("estimated_bani", { mode: "bigint" }),
    notes: text(),
    lostReason: text("lost_reason"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("opportunity_number_ck", sql`${t.number} ~ '^OP-[0-9]{4,}$'`),
    check("opportunity_title_ck", sql`length(${t.title}) BETWEEN 1 AND 200`),
    check("opportunity_stage_ck", sql.raw(`stage IN (${list(OPPORTUNITY_STAGES)})`)),
    check("opportunity_source_ck", sql.raw(`source IN (${list(OPPORTUNITY_SOURCES)})`)),
    check("opportunity_position_ck", sql`${t.position} >= 0`),
    check(
      "opportunity_project_stage_ck",
      sql.raw(`project_stage IS NULL OR project_stage IN (${list(CLIENT_PROJECT_STAGES)})`),
    ),
    check(
      "opportunity_building_stage_ck",
      sql.raw(`building_stage IS NULL OR building_stage IN (${list(BUILDING_STAGES)})`),
    ),
    check(
      "opportunity_prospect_ck",
      sql`(${t.prospectName} IS NULL OR length(${t.prospectName}) BETWEEN 1 AND 200)
        AND (${t.prospectPhone} IS NULL OR length(${t.prospectPhone}) BETWEEN 3 AND 40)
        AND (${t.prospectEmail} IS NULL OR length(${t.prospectEmail}) BETWEEN 3 AND 254)`,
    ),
    check("opportunity_who_ck", sql`${t.clientId} IS NOT NULL OR ${t.prospectName} IS NOT NULL`),
    check(
      "opportunity_client_ck",
      sql`(${t.clientId} IS NULL) = (${t.buildingId} IS NULL)
        AND (${t.stage} IN ('lead', 'offer', 'lost') OR ${t.clientId} IS NOT NULL)`,
    ),
    check(
      "opportunity_lost_ck",
      sql`(${t.stage} = 'lost') = (${t.lostReason} IS NOT NULL)
        AND (${t.lostReason} IS NULL OR length(${t.lostReason}) BETWEEN 3 AND 500)`,
    ),
    check(
      "opportunity_closed_ck",
      sql`(${t.stage} IN ('won', 'lost')) = (${t.closedAt} IS NOT NULL)`,
    ),
    check("opportunity_estimated_ck", sql`${t.estimatedBani} IS NULL OR ${t.estimatedBani} >= 0`),
    check("opportunity_notes_ck", sql`${t.notes} IS NULL OR length(${t.notes}) <= 5000`),
    check("opportunity_version_ck", sql`${t.version} >= 1`),
    index("opportunity_board_idx").on(t.stage, t.position),
    index("opportunity_client_idx").on(t.clientId),
    index("opportunity_owner_idx").on(t.ownerId),
  ],
);

/**
 * The client's elevator specification (CRM revision 2, ADR-079): one block per
 * kind of elevator the client wants, filled in during the call or from their
 * documents. An offer needs at least one. Lengths are in millimetres.
 */
export const elevatorSpec = salesSchema.table(
  "elevator_spec",
  {
    id: uuid().primaryKey(),
    opportunityId: uuid("opportunity_id").notNull(),
    quantity: integer().notNull(),
    kind: text().notNull(),
    loadKg: integer("load_kg"),
    speed: numeric({ precision: 4, scale: 2 }),
    stops: integer(),
    travelHeightMm: integer("travel_height_mm"),
    shaftWidthMm: integer("shaft_width_mm"),
    shaftDepthMm: integer("shaft_depth_mm"),
    pitDepthMm: integer("pit_depth_mm"),
    headroomMm: integer("headroom_mm"),
    machineRoom: text("machine_room"),
    doorType: text("door_type"),
    doorWidthMm: integer("door_width_mm"),
    cabinFinish: text("cabin_finish"),
    notes: text(),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("elevator_spec_quantity_ck", sql`${t.quantity} BETWEEN 1 AND 50`),
    check("elevator_spec_kind_ck", sql.raw(`kind IN (${list(ELEVATOR_KINDS)})`)),
    check(
      "elevator_spec_machine_room_ck",
      sql.raw(`machine_room IS NULL OR machine_room IN (${list(MACHINE_ROOMS)})`),
    ),
    check(
      "elevator_spec_numbers_ck",
      sql`(${t.loadKg} IS NULL OR ${t.loadKg} > 0)
        AND (${t.speed} IS NULL OR ${t.speed} > 0)
        AND (${t.stops} IS NULL OR ${t.stops} >= 2)
        AND (${t.travelHeightMm} IS NULL OR ${t.travelHeightMm} > 0)
        AND (${t.shaftWidthMm} IS NULL OR ${t.shaftWidthMm} > 0)
        AND (${t.shaftDepthMm} IS NULL OR ${t.shaftDepthMm} > 0)
        AND (${t.pitDepthMm} IS NULL OR ${t.pitDepthMm} > 0)
        AND (${t.headroomMm} IS NULL OR ${t.headroomMm} > 0)
        AND (${t.doorWidthMm} IS NULL OR ${t.doorWidthMm} > 0)`,
    ),
    check(
      "elevator_spec_text_ck",
      sql`(${t.doorType} IS NULL OR length(${t.doorType}) BETWEEN 1 AND 100)
        AND (${t.cabinFinish} IS NULL OR length(${t.cabinFinish}) BETWEEN 1 AND 200)
        AND (${t.notes} IS NULL OR length(${t.notes}) BETWEEN 1 AND 2000)`,
    ),
    check("elevator_spec_version_ck", sql`${t.version} >= 1`),
    index("elevator_spec_opportunity_idx").on(t.opportunityId, t.createdAt),
  ],
);

/** A request to an elevator vendor for a technical specification (phase 2); since CRM revision 2 read only. */
export const vendorSpecRequest = salesSchema.table(
  "vendor_spec_request",
  {
    id: uuid().primaryKey(),
    opportunityId: uuid("opportunity_id").notNull(),
    vendorName: text("vendor_name").notNull(),
    requirements: text().notNull(),
    neededBy: date("needed_by", { mode: "string" }),
    status: text().notNull().default("requested"),
    requestedBy: uuid("requested_by").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    receivedBy: uuid("received_by"),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    check("spec_status_ck", sql.raw(`status IN (${list(SPEC_STATUSES)})`)),
    check("spec_vendor_ck", sql`length(${t.vendorName}) BETWEEN 1 AND 200`),
    check("spec_requirements_ck", sql`length(${t.requirements}) BETWEEN 1 AND 5000`),
    check(
      "spec_received_ck",
      sql`(${t.status} = 'received') = (${t.receivedAt} IS NOT NULL)
        AND (${t.receivedAt} IS NULL) = (${t.receivedBy} IS NULL)`,
    ),
    check(
      "spec_cancelled_ck",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)
        AND (${t.cancelledAt} IS NULL) = (${t.cancelledBy} IS NULL)
        AND (${t.cancelledAt} IS NULL) = (${t.cancelReason} IS NULL)
        AND (${t.cancelReason} IS NULL OR length(${t.cancelReason}) BETWEEN 3 AND 500)`,
    ),
    index("spec_opportunity_idx").on(t.opportunityId),
    // Target of sales_file's (spec_request_id, opportunity_id) FK: a file's
    // specification belongs to the same opportunity (hand-written in 0035).
    unique("spec_opportunity_uq").on(t.id, t.opportunityId),
  ],
);

/** A file given to an opportunity, optionally as a vendor specification (one owner per file). */
export const salesFile = salesSchema.table(
  "sales_file",
  {
    fileId: uuid("file_id").primaryKey(),
    opportunityId: uuid("opportunity_id").notNull(),
    specRequestId: uuid("spec_request_id"),
    purpose: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("sales_file_purpose_ck", sql.raw(`purpose IN (${list(SALES_FILE_PURPOSES)})`)),
    check("sales_file_spec_ck", sql`(${t.purpose} = 'spec') = (${t.specRequestId} IS NOT NULL)`),
    index("sales_file_opportunity_idx").on(t.opportunityId),
    index("sales_file_spec_idx")
      .on(t.specRequestId)
      .where(sql`${t.specRequestId} IS NOT NULL`),
  ],
);

/** The opportunity history (as projects.project_event, ADR-058): never changed. */
export const opportunityEvent = salesSchema.table(
  "opportunity_event",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    opportunityId: uuid("opportunity_id").notNull(),
    type: text().notNull(),
    data: jsonb().notNull().default({}),
    actorId: uuid("actor_id"),
    actorLabel: text("actor_label").notNull(),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("opportunity_event_type_ck", sql`${t.type} ~ '^[a-z][a-z_.]{2,60}$'`),
    index("opportunity_event_opportunity_idx").on(t.opportunityId, t.id),
  ],
);

/**
 * A commercial offer (phase 4). Versions of one offer share its number; a
 * returned version is superseded by the next draft. While a draft, its lines
 * are editable JSON; submitting prices them into `offer_line` and freezes the
 * row (guard trigger in 0036). One live (draft or submitted) per opportunity.
 */
export const offer = salesSchema.table(
  "offer",
  {
    id: uuid().primaryKey(),
    opportunityId: uuid("opportunity_id").notNull(),
    number: text().notNull(),
    version: integer().notNull(),
    status: text().notNull().default("draft"),
    buildingType: text("building_type").notNull(),
    documentLocale: text("document_locale").notNull(),
    validUntil: date("valid_until", { mode: "string" }),
    notes: text(),
    draftLines: jsonb("draft_lines").notNull().default([]),
    vatRuleId: uuid("vat_rule_id"),
    netBani: bigint("net_bani", { mode: "bigint" }),
    vatBani: bigint("vat_bani", { mode: "bigint" }),
    grossBani: bigint("gross_bani", { mode: "bigint" }),
    submittedBy: uuid("submitted_by"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    pdfFileId: uuid("pdf_file_id"),
    revision: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("offer_number_ck", sql`${t.number} ~ '^OF-[0-9]{4,}$'`),
    check("offer_version_ck", sql`${t.version} >= 1`),
    check("offer_revision_ck", sql`${t.revision} >= 1`),
    check("offer_status_ck", sql.raw(`status IN (${list(OFFER_STATUSES)})`)),
    check("offer_building_type_ck", sql`${t.buildingType} IN ('residential','commercial')`),
    check("offer_locale_ck", sql`${t.documentLocale} IN ('ro','ru')`),
    check("offer_notes_ck", sql`${t.notes} IS NULL OR length(${t.notes}) <= 5000`),
    check("offer_draft_lines_ck", sql`jsonb_typeof(${t.draftLines}) = 'array'`),
    check(
      "offer_priced_ck",
      sql`(${t.status} = 'draft') = (${t.submittedAt} IS NULL)
        AND (${t.submittedAt} IS NULL) = (${t.submittedBy} IS NULL)
        AND (${t.submittedAt} IS NULL) = (${t.grossBani} IS NULL)
        AND (${t.netBani} IS NULL) = (${t.grossBani} IS NULL)
        AND (${t.vatBani} IS NULL) = (${t.grossBani} IS NULL)
        AND (${t.vatRuleId} IS NULL) = (${t.grossBani} IS NULL)
        AND (${t.grossBani} IS NULL OR (${t.netBani} >= 0 AND ${t.vatBani} >= 0
             AND ${t.grossBani} = ${t.netBani} + ${t.vatBani}))`,
    ),
    check(
      "offer_decided_ck",
      sql`(${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)
        AND (${t.status} IN ('approved', 'returned', 'superseded')) = (${t.decidedAt} IS NOT NULL)
        AND (${t.status} <> 'returned' OR ${t.decisionNote} IS NOT NULL)
        AND (${t.decisionNote} IS NULL OR length(${t.decisionNote}) BETWEEN 3 AND 1000)`,
    ),
    unique("offer_version_uq").on(t.opportunityId, t.version),
    unique("offer_number_version_uq").on(t.number, t.version),
    uniqueIndex("offer_live_uq")
      .on(t.opportunityId)
      .where(sql`${t.status} IN ('draft', 'submitted')`),
    index("offer_queue_idx")
      .on(t.submittedAt)
      .where(sql`${t.status} = 'submitted'`),
  ],
);

/** A priced line of a submitted offer version: written once at submission, never changed. */
export const offerLine = salesSchema.table(
  "offer_line",
  {
    offerId: uuid("offer_id").notNull(),
    position: integer().notNull(),
    description: text().notNull(),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull(),
    unitPriceBani: bigint("unit_price_bani", { mode: "bigint" }).notNull(),
    netBani: bigint("net_bani", { mode: "bigint" }).notNull(),
    vatTreatment: text("vat_treatment").notNull(),
    vatRateBp: integer("vat_rate_bp").notNull(),
    vatBani: bigint("vat_bani", { mode: "bigint" }).notNull(),
  },
  (t) => [
    primaryKey({ name: "offer_line_pk", columns: [t.offerId, t.position] }),
    check("offer_line_position_ck", sql`${t.position} >= 0`),
    check("offer_line_description_ck", sql`length(${t.description}) BETWEEN 1 AND 500`),
    check("offer_line_quantity_ck", sql`${t.quantity} > 0`),
    check("offer_line_unit_ck", sql`length(${t.unit}) BETWEEN 1 AND 20`),
    check(
      "offer_line_amounts_ck",
      sql`${t.unitPriceBani} >= 0 AND ${t.netBani} >= 0 AND ${t.vatBani} >= 0`,
    ),
    check("offer_line_treatment_ck", sql.raw(`vat_treatment IN (${list(VAT_TREATMENTS)})`)),
    check("offer_line_rate_ck", sql`${t.vatRateBp} BETWEEN 0 AND 10000`),
  ],
);

/**
 * The sales contract an approved offer becomes (one per offer). Legal
 * registers it later as a register contract (phase 7).
 */
export const salesContract = salesSchema.table(
  "sales_contract",
  {
    id: uuid().primaryKey(),
    /** The approved offer; none for a contract made by hand (ADR-082). */
    offerId: uuid("offer_id").unique(),
    /** The opportunity it won; a contract made by hand may have none. */
    opportunityId: uuid("opportunity_id"),
    /** `offer` (from an approved offer) or `manual` (agreed outside an offer, ADR-082). */
    origin: text().notNull().default("offer"),
    /** A manual contract's subject (an offer's comes from its opportunity). */
    title: text(),
    clientId: uuid("client_id").notNull(),
    buildingId: uuid("building_id").notNull(),
    status: text().notNull().default("awaiting_registration"),
    totalGrossBani: bigint("total_gross_bani", { mode: "bigint" }).notNull(),
    registerContractId: uuid("register_contract_id"),
    projectId: uuid("project_id"),
    registeredBy: uuid("registered_by"),
    registeredAt: timestamp("registered_at", { withTimezone: true }),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("sales_contract_status_ck", sql.raw(`status IN (${list(CONTRACT_STATUSES)})`)),
    check("sales_contract_total_ck", sql`${t.totalGrossBani} >= 0`),
    check(
      "sales_contract_origin_ck",
      sql`(${t.origin} = 'offer' AND ${t.offerId} IS NOT NULL AND ${t.opportunityId} IS NOT NULL
          AND ${t.title} IS NULL)
        OR (${t.origin} = 'manual' AND ${t.offerId} IS NULL
          AND ${t.title} IS NOT NULL AND length(${t.title}) BETWEEN 1 AND 200)`,
    ),
    check(
      "sales_contract_registered_ck",
      sql`(${t.status} = 'registered') = (${t.registeredAt} IS NOT NULL)
        AND (${t.registeredAt} IS NULL) = (${t.registeredBy} IS NULL)
        AND (${t.registeredAt} IS NULL) = (${t.registerContractId} IS NULL)`,
    ),
    index("sales_contract_status_idx").on(t.status),
    index("sales_contract_client_idx").on(t.clientId),
    index("sales_contract_opportunity_idx").on(t.opportunityId),
    // One contract per project, from both sides (M6 phase 6).
    uniqueIndex("sales_contract_project_uq")
      .on(t.projectId)
      .where(sql`${t.projectId} IS NOT NULL`),
  ],
);

/** When the client pays for an installation: together the milestones come to the contract total. */
export const contractMilestone = salesSchema.table(
  "contract_milestone",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id").notNull(),
    position: integer().notNull(),
    label: text().notNull(),
    amountBani: bigint("amount_bani", { mode: "bigint" }).notNull(),
    dueKind: text("due_kind").notNull(),
    dueStage: text("due_stage"),
    dueOn: date("due_on", { mode: "string" }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    /** The billing statement of this milestone (M8; FK in the hand-written part of 0048). */
    statementId: uuid("statement_id").unique("milestone_statement_uq"),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("milestone_position_ck", sql`${t.position} >= 0`),
    check("milestone_label_ck", sql`length(${t.label}) BETWEEN 1 AND 200`),
    check("milestone_amount_ck", sql`${t.amountBani} > 0`),
    check("milestone_due_kind_ck", sql.raw(`due_kind IN (${list(DUE_KINDS)})`)),
    check(
      "milestone_due_ck",
      sql.raw(`(due_kind = 'signing' AND due_stage IS NULL AND due_on IS NULL)
        OR (due_kind = 'stage' AND due_stage IN (${list(DUE_STAGES)}) AND due_on IS NULL)
        OR (due_kind = 'date' AND due_on IS NOT NULL AND due_stage IS NULL)`),
    ),
    check("milestone_version_ck", sql`${t.version} >= 1`),
    unique("milestone_position_uq").on(t.contractId, t.position),
  ],
);
