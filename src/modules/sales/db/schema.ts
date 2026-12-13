import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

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
      "opportunity_prospect_ck",
      sql`(${t.prospectName} IS NULL OR length(${t.prospectName}) BETWEEN 1 AND 200)
        AND (${t.prospectPhone} IS NULL OR length(${t.prospectPhone}) BETWEEN 3 AND 40)
        AND (${t.prospectEmail} IS NULL OR length(${t.prospectEmail}) BETWEEN 3 AND 254)`,
    ),
    check("opportunity_who_ck", sql`${t.clientId} IS NOT NULL OR ${t.prospectName} IS NOT NULL`),
    check(
      "opportunity_client_ck",
      sql`(${t.clientId} IS NULL) = (${t.buildingId} IS NULL)
        AND (${t.stage} IN ('lead', 'lost') OR ${t.clientId} IS NOT NULL)`,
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

/** A request to an elevator vendor for a technical specification (phase 2). */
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
