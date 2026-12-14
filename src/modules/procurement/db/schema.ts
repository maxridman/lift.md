import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  numeric,
  pgSchema,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { ORIGIN_TYPES, REQUEST_STATUSES } from "../engine/receipt";

/**
 * Postgres schema owned by the procurement module (docs/DATABASE.md section
 * 9, ADR-058): minimal suppliers and purchase requests with their lines.
 * Ordering is a status step on the request (no purchase-order table until
 * M8). Cross-schema FKs, grants and guard triggers are in the hand-written
 * part of migration 0034. Nothing here is ever deleted.
 */
export const procurementSchema = pgSchema("procurement");

export { ORIGIN_TYPES, REQUEST_STATUSES };

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

export const supplier = procurementSchema.table(
  "supplier",
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    idno: text(),
    phone: text(),
    email: text(),
    note: text(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("supplier_name_ck", sql`length(${t.name}) BETWEEN 1 AND 200`),
    check("supplier_idno_ck", sql`${t.idno} IS NULL OR ${t.idno} ~ '^[0-9]{13}$'`),
    check("supplier_phone_ck", sql`${t.phone} IS NULL OR length(${t.phone}) <= 40`),
    check("supplier_email_ck", sql`${t.email} IS NULL OR length(${t.email}) <= 254`),
    check("supplier_note_ck", sql`${t.note} IS NULL OR length(${t.note}) <= 2000`),
    check("supplier_version_ck", sql`${t.version} >= 1`),
    uniqueIndex("supplier_idno_uq")
      .on(t.idno)
      .where(sql`${t.idno} IS NOT NULL`),
  ],
);

export const purchaseRequest = procurementSchema.table(
  "purchase_request",
  {
    id: uuid().primaryKey(),
    number: text().notNull().unique(),
    originType: text("origin_type").notNull(),
    originId: uuid("origin_id"),
    projectId: uuid("project_id"),
    elevatorId: uuid("elevator_id"),
    note: text(),
    neededBy: date("needed_by", { mode: "string" }),
    status: text().notNull().default("new"),
    supplierId: uuid("supplier_id"),
    orderReference: text("order_reference"),
    orderedBy: uuid("ordered_by"),
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    expectedOn: date("expected_on", { mode: "string" }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    cancelledBy: uuid("cancelled_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    requestedBy: uuid("requested_by").notNull(),
    /** Who buys it (CRM revision 1, remark 2): a holder of procurement.manage, or nobody yet. */
    assigneeId: uuid("assignee_id"),
    /** A link to the item (a shop page, a catalogue), optional. */
    referenceUrl: text("reference_url"),
    version: integer().notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("purchase_request_number_ck", sql`${t.number} ~ '^CA-[0-9]{4,}$'`),
    check("purchase_request_origin_ck", sql.raw(`origin_type IN (${list(ORIGIN_TYPES)})`)),
    check(
      "purchase_request_origin_id_ck",
      sql`(${t.originType} = 'manual') = (${t.originId} IS NULL)`,
    ),
    check(
      "purchase_request_project_ck",
      sql`${t.originType} <> 'project_stage' OR ${t.projectId} IS NOT NULL`,
    ),
    check(
      "purchase_request_part_ck",
      sql`${t.originType} <> 'spare_part' OR ${t.elevatorId} IS NOT NULL`,
    ),
    check("purchase_request_status_ck", sql.raw(`status IN (${list(REQUEST_STATUSES)})`)),
    check(
      "purchase_request_ordered_ck",
      sql`(${t.status} IN ('new', 'cancelled')) OR (${t.orderedAt} IS NOT NULL AND ${t.orderedBy} IS NOT NULL)`,
    ),
    check(
      "purchase_request_received_ck",
      sql`(${t.status} = 'received') = (${t.receivedAt} IS NOT NULL)`,
    ),
    check(
      "purchase_request_cancelled_ck",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL AND ${t.cancelledBy} IS NOT NULL AND ${t.cancelReason} IS NOT NULL)`,
    ),
    check(
      "purchase_request_note_ck",
      sql`${t.note} IS NULL OR length(${t.note}) BETWEEN 1 AND 2000`,
    ),
    check(
      "purchase_request_reference_ck",
      sql`${t.orderReference} IS NULL OR length(${t.orderReference}) BETWEEN 1 AND 100`,
    ),
    check(
      "purchase_request_reason_ck",
      sql`${t.cancelReason} IS NULL OR length(${t.cancelReason}) BETWEEN 1 AND 500`,
    ),
    check("purchase_request_version_ck", sql`${t.version} >= 1`),
    check(
      "purchase_request_url_ck",
      sql`${t.referenceUrl} IS NULL OR (${t.referenceUrl} ~* '^https?://[^[:space:]]+$' AND length(${t.referenceUrl}) <= 500)`,
    ),
    index("purchase_request_assignee_idx")
      .on(t.assigneeId)
      .where(sql`${t.assigneeId} IS NOT NULL`),
    // One live request per spare part, so approving twice orders once.
    uniqueIndex("purchase_request_spare_part_uq")
      .on(t.originId)
      .where(sql`${t.originType} = 'spare_part' AND ${t.status} <> 'cancelled'`),
    index("purchase_request_status_idx").on(t.status, t.createdAt),
    index("purchase_request_project_idx").on(t.projectId),
    index("purchase_request_supplier_idx").on(t.supplierId),
    index("purchase_request_requested_by_idx").on(t.requestedBy),
    index("purchase_request_elevator_idx")
      .on(t.elevatorId)
      .where(sql`${t.elevatorId} IS NOT NULL`),
  ],
);

export const purchaseRequestLine = procurementSchema.table(
  "purchase_request_line",
  {
    id: uuid().primaryKey(),
    requestId: uuid("request_id").notNull(),
    position: integer().notNull(),
    name: text().notNull(),
    code: text(),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull(),
    quantityReceived: numeric("quantity_received", { precision: 12, scale: 3 })
      .notNull()
      .default("0"),
  },
  (t) => [
    unique("purchase_request_line_position_uq").on(t.requestId, t.position),
    check("purchase_request_line_position_ck", sql`${t.position} >= 1`),
    check("purchase_request_line_name_ck", sql`length(${t.name}) BETWEEN 1 AND 200`),
    check("purchase_request_line_code_ck", sql`${t.code} IS NULL OR length(${t.code}) <= 100`),
    check("purchase_request_line_unit_ck", sql`length(${t.unit}) BETWEEN 1 AND 20`),
    check("purchase_request_line_quantity_ck", sql`${t.quantity} > 0`),
    check(
      "purchase_request_line_received_ck",
      sql`${t.quantityReceived} >= 0 AND ${t.quantityReceived} <= ${t.quantity}`,
    ),
  ],
);

/**
 * Photos and files that show what to buy (CRM revision 1, remark 2): a spare
 * part's media, handed over from servicing. FK to documents in the
 * hand-written part of migration 0075.
 */
export const purchaseRequestFile = procurementSchema.table(
  "purchase_request_file",
  {
    requestId: uuid("request_id")
      .notNull()
      .references(() => purchaseRequest.id),
    fileId: uuid("file_id").notNull(),
    position: smallint().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.requestId, t.fileId] }),
    uniqueIndex("purchase_request_file_file_idx").on(t.fileId),
  ],
);
