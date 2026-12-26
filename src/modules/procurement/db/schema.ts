import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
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

import {
  CONDITIONS,
  CURRENCIES,
  ORIGINS,
  RATE_KINDS,
  SUPPLY_TYPES,
  VAT_MODES,
} from "../engine/landed-cost";
import { ORIGIN_TYPES, REQUEST_STATUSES } from "../engine/receipt";
import {
  MATCHES,
  SEARCH_FAILURES,
  SEARCH_STATUSES,
  type SearchSource,
} from "../engine/part-search";
import { SAFETY_KINDS } from "../engine/safety";
import { type AnswerDraft, MAX_ANSWER_STORED } from "../engine/supplier-answer";

/**
 * Postgres schema owned by the procurement module (docs/DATABASE.md section
 * 9, ADR-058): minimal suppliers and purchase requests with their lines.
 * Ordering is a status step on the request (no purchase-order table until
 * M8). Cross-schema FKs, grants and guard triggers are in the hand-written
 * part of migration 0034. Nothing here is ever deleted, except what a web
 * search found (`sourcing_candidate`), after 30 days; a
 * pasted answer's text is erased once read (`answer_reading`).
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
    /** How much was ordered, when a chosen quote sells more than was asked (ADR-106); null = `quantity`. */
    quantityOrdered: numeric("quantity_ordered", { precision: 12, scale: 3 }),
    /** What safety part it is, "none" when a person said it isn't one; null = nobody was asked (engine/safety). */
    safetyKind: text("safety_kind"),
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
      sql`${t.quantityReceived} >= 0 AND ${t.quantityReceived} <= coalesce(${t.quantityOrdered}, ${t.quantity})`,
    ),
    check(
      "purchase_request_line_ordered_ck",
      sql`${t.quantityOrdered} IS NULL OR ${t.quantityOrdered} >= ${t.quantity}`,
    ),
    check(
      "purchase_request_line_safety_ck",
      sql.raw(`safety_kind IS NULL OR safety_kind IN (${list(SAFETY_KINDS)})`),
    ),
  ],
);

/**
 * Declarations of conformity of safety parts (ADR-106 step 1b). Removal is
 * soft and only before ordering. FKs to documents and users, and the
 * triggers: migration 0114.
 */
export const lineCertificate = procurementSchema.table(
  "line_certificate",
  {
    fileId: uuid("file_id").primaryKey(),
    requestLineId: uuid("request_line_id")
      .notNull()
      .references(() => purchaseRequestLine.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by"),
  },
  (t) => [
    index("line_certificate_line_idx")
      .on(t.requestLineId)
      .where(sql`${t.removedAt} IS NULL`),
    check("line_certificate_removed_ck", sql`(${t.removedAt} IS NULL) = (${t.removedBy} IS NULL)`),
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

/* Quotes and purchase prices (ADR-106). Guard triggers and user FKs: migration 0113. */

/**
 * A supplier's offer for a purchase request. Prices need
 * `procurement.quote.read`, so nothing here is returned with the request
 * itself. A cost that isn't known stays null: it is never taken as zero.
 */
export const quote = procurementSchema.table(
  "quote",
  {
    id: uuid().primaryKey(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => purchaseRequest.id),
    supplierId: uuid("supplier_id").references(() => supplier.id),
    /** A seller who isn't in Suppliers (a shop on a marketplace). */
    sellerName: text("seller_name"),
    supply: text().notNull(),
    vatMode: text("vat_mode").notNull(),
    currency: text().notNull(),
    /** Lei for one unit of the currency on `fxDate`. */
    fxRate: numeric("fx_rate", { precision: 14, scale: 6 }).notNull(),
    fxDate: date("fx_date", { mode: "string" }).notNull(),
    /** False when the rate is the National Bank's (module `currency`), not typed by a person. */
    fxTyped: boolean("fx_typed").notNull().default(true),
    link: text(),
    /** In hundredths of the quote's currency. */
    toBorderMinor: bigint("to_border_minor", { mode: "bigint" }),
    insuranceMinor: bigint("insurance_minor", { mode: "bigint" }),
    inlandBani: bigint("inland_bani", { mode: "bigint" }),
    brokerBani: bigint("broker_bani", { mode: "bigint" }),
    bankBani: bigint("bank_bani", { mode: "bigint" }),
    deliveryDays: integer("delivery_days"),
    validUntil: date("valid_until", { mode: "string" }),
    note: text(),
    /** The rates used, written when the request is ordered; before that they follow the settings. */
    vatBp: integer("vat_bp"),
    procedureFeeBp: integer("procedure_fee_bp"),
    frozenAt: timestamp("frozen_at", { withTimezone: true }),
    chosenAt: timestamp("chosen_at", { withTimezone: true }),
    chosenBy: uuid("chosen_by"),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "quote_seller_ck",
      sql`(${t.supplierId} IS NULL) <> (${t.sellerName} IS NULL) AND (${t.sellerName} IS NULL OR length(${t.sellerName}) BETWEEN 1 AND 200)`,
    ),
    check("quote_supply_ck", sql.raw(`supply IN (${list(SUPPLY_TYPES)})`)),
    check("quote_vat_mode_ck", sql.raw(`vat_mode IN (${list(VAT_MODES)})`)),
    check("quote_currency_ck", sql.raw(`currency IN (${list(CURRENCIES)})`)),
    check("quote_fx_ck", sql`${t.fxRate} > 0 AND (${t.currency} <> 'MDL' OR ${t.fxRate} = 1)`),
    check(
      "quote_link_ck",
      sql`${t.link} IS NULL OR (${t.link} ~* '^https?://[^[:space:]]+$' AND length(${t.link}) <= 500)`,
    ),
    check(
      "quote_costs_ck",
      sql`${t.toBorderMinor} >= 0 AND ${t.insuranceMinor} >= 0 AND ${t.inlandBani} >= 0 AND ${t.brokerBani} >= 0 AND ${t.bankBani} >= 0`,
    ),
    check("quote_days_ck", sql`${t.deliveryDays} BETWEEN 0 AND 730`),
    check("quote_note_ck", sql`${t.note} IS NULL OR length(${t.note}) BETWEEN 1 AND 2000`),
    check(
      "quote_rates_ck",
      sql`${t.vatBp} BETWEEN 0 AND 10000 AND ${t.procedureFeeBp} BETWEEN 0 AND 10000`,
    ),
    check("quote_frozen_ck", sql`(${t.frozenAt} IS NULL) = (${t.vatBp} IS NULL)`),
    check(
      "quote_chosen_ck",
      sql`(${t.chosenAt} IS NULL) = (${t.chosenBy} IS NULL) AND (${t.chosenAt} IS NULL OR ${t.withdrawnAt} IS NULL)`,
    ),
    check("quote_version_ck", sql`${t.version} >= 1`),
    uniqueIndex("quote_chosen_uq")
      .on(t.requestId)
      .where(sql`${t.chosenAt} IS NOT NULL`),
    index("quote_request_idx").on(t.requestId, t.createdAt),
    index("quote_supplier_idx")
      .on(t.supplierId)
      .where(sql`${t.supplierId} IS NOT NULL`),
  ],
);

/** One row for every item of the request; without a price the seller doesn't offer it. */
export const quoteLine = procurementSchema.table(
  "quote_line",
  {
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quote.id),
    requestLineId: uuid("request_line_id")
      .notNull()
      .references(() => purchaseRequestLine.id),
    unitPriceMinor: bigint("unit_price_minor", { mode: "bigint" }),
    /** Pieces to buy: at least what is needed (a seller's minimum may be more). */
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    condition: text().notNull().default("unknown"),
    tariffCode: text("tariff_code"),
    origin: text(),
    /** The duty rate typed for this item, or (once ordered) the one that applied. */
    dutyBp: integer("duty_bp"),
    /** True when a person typed the duty; otherwise it comes from the rates. */
    dutyTyped: boolean("duty_typed").notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.quoteId, t.requestLineId] }),
    index("quote_line_request_line_idx").on(t.requestLineId),
    check("quote_line_price_ck", sql`${t.unitPriceMinor} IS NULL OR ${t.unitPriceMinor} > 0`),
    check("quote_line_quantity_ck", sql`${t.quantity} > 0`),
    check("quote_line_condition_ck", sql.raw(`condition IN (${list(CONDITIONS)})`)),
    check("quote_line_tariff_ck", sql`${t.tariffCode} IS NULL OR ${t.tariffCode} ~ '^[0-9]{4,9}$'`),
    check("quote_line_origin_ck", sql.raw(`origin IS NULL OR origin IN (${list(ORIGINS)})`)),
    check("quote_line_duty_ck", sql`${t.dutyBp} BETWEEN 0 AND 10000`),
    check("quote_line_duty_typed_ck", sql`NOT ${t.dutyTyped} OR ${t.dutyBp} IS NOT NULL`),
  ],
);

/**
 * Dated import rates: duty by tariff code (and origin, for trade
 * agreements), the customs procedure fee and import VAT. Only VAT starts
 * filled in; duty and the fee stay "not set" until accounting enters them.
 */
export const importRate = procurementSchema.table(
  "import_rate",
  {
    id: uuid().primaryKey(),
    kind: text().notNull(),
    tariffCode: text("tariff_code"),
    origin: text(),
    rateBp: integer("rate_bp").notNull(),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    /** null: came with the migration. */
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("import_rate_kind_ck", sql.raw(`kind IN (${list(RATE_KINDS)})`)),
    check(
      "import_rate_tariff_ck",
      sql`(${t.kind} = 'duty') = (${t.tariffCode} IS NOT NULL) AND (${t.tariffCode} IS NULL OR ${t.tariffCode} ~ '^[0-9]{4,9}$')`,
    ),
    check(
      "import_rate_origin_ck",
      sql.raw(`origin IS NULL OR (kind = 'duty' AND origin IN (${list(ORIGINS)}))`),
    ),
    check("import_rate_bp_ck", sql`${t.rateBp} BETWEEN 0 AND 10000`),
    unique("import_rate_uq").on(t.kind, t.tariffCode, t.origin, t.effectiveFrom).nullsNotDistinct(),
  ],
);

/** What was really paid for an ordered request; apart from it because prices need their own right. */
export const purchaseCost = procurementSchema.table(
  "purchase_cost",
  {
    requestId: uuid("request_id")
      .primaryKey()
      .references(() => purchaseRequest.id),
    paidBani: bigint("paid_bani", { mode: "bigint" }).notNull(),
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("purchase_cost_paid_ck", sql`${t.paidBani} > 0`)],
);

/* Searching the web for a part (ADR-108). User FKs and the DELETE grant: migration 0116. */

/**
 * One search for one item. The text columns are exactly what was sent out:
 * the part's name, number, make, model and a note, never a client or an
 * address (checked in service/part-search).
 */
export const sourcingSearch = procurementSchema.table(
  "sourcing_search",
  {
    id: uuid().primaryKey(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => purchaseRequest.id),
    requestLineId: uuid("request_line_id")
      .notNull()
      .references(() => purchaseRequestLine.id),
    partName: text("part_name").notNull(),
    partNumber: text("part_number"),
    make: text(),
    model: text(),
    note: text(),
    /** The number without its signs, or the item when there is no number: one running search for each. */
    searchKey: text("search_key").notNull(),
    status: text({ enum: SEARCH_STATUSES }).notNull().default("waiting"),
    failure: text({ enum: SEARCH_FAILURES }),
    attempts: smallint().notNull().default(0),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    /** Pages the paid search returned, kept only until they are sorted, so a retry doesn't pay again. */
    found: jsonb().$type<SearchSource[]>(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "sourcing_search_text_ck",
      sql`length(${t.partName}) BETWEEN 1 AND 200 AND length(${t.partNumber}) BETWEEN 1 AND 100 AND length(${t.make}) BETWEEN 1 AND 100 AND length(${t.model}) BETWEEN 1 AND 100 AND length(${t.note}) BETWEEN 1 AND 300`,
    ),
    check(
      "sourcing_search_what_ck",
      sql`${t.partNumber} IS NOT NULL OR (${t.make} IS NOT NULL AND ${t.model} IS NOT NULL)`,
    ),
    check("sourcing_search_status_ck", sql.raw(`status IN (${list(SEARCH_STATUSES)})`)),
    check(
      "sourcing_search_failure_ck",
      sql.raw(
        `(status = 'failed') = (failure IS NOT NULL) AND (failure IS NULL OR failure IN (${list(SEARCH_FAILURES)}))`,
      ),
    ),
    check(
      "sourcing_search_finished_ck",
      sql.raw("(status IN ('done','failed')) = (finished_at IS NOT NULL)"),
    ),
    uniqueIndex("sourcing_search_open_uq")
      .on(t.searchKey)
      .where(sql.raw("status IN ('waiting','working')")),
    index("sourcing_search_key_idx").on(t.searchKey, t.createdAt),
    index("sourcing_search_line_idx").on(t.requestLineId, t.createdAt),
    index("sourcing_search_request_idx").on(t.requestId),
    index("sourcing_search_author_idx").on(t.createdBy, t.createdAt),
  ],
);

/** An offer found on the web, as its page writes it: not a quote until a person adds it. */
export const sourcingCandidate = procurementSchema.table(
  "sourcing_candidate",
  {
    searchId: uuid("search_id")
      .notNull()
      .references(() => sourcingSearch.id),
    position: smallint().notNull(),
    match: text({ enum: MATCHES }).notNull(),
    url: text().notNull(),
    site: text().notNull(),
    title: text().notNull(),
    seller: text(),
    country: text(),
    priceText: text("price_text"),
    minQuantity: text("min_quantity"),
    condition: text({ enum: CONDITIONS }).notNull(),
    quote: text(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.searchId, t.position] }),
    check("sourcing_candidate_match_ck", sql.raw(`match IN (${list(MATCHES)})`)),
    check("sourcing_candidate_condition_ck", sql.raw(`condition IN (${list(CONDITIONS)})`)),
    check(
      "sourcing_candidate_url_ck",
      sql`${t.url} ~ '^https://[^[:space:]]+$' AND length(${t.url}) <= 500`,
    ),
    check(
      "sourcing_candidate_text_ck",
      sql`length(${t.title}) BETWEEN 1 AND 200 AND length(${t.site}) <= 253 AND length(${t.seller}) <= 200 AND length(${t.country}) <= 200 AND length(${t.priceText}) <= 200 AND length(${t.minQuantity}) <= 200 AND length(${t.quote}) <= 600`,
    ),
    index("sourcing_candidate_created_idx").on(t.createdAt),
  ],
);

/**
 * A supplier's answer a person pasted, read into a draft of a quote (ADR-109).
 * The text is erased as soon as it is read, the draft after 30 days.
 */
export const answerReading = procurementSchema.table(
  "answer_reading",
  {
    id: uuid().primaryKey(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => purchaseRequest.id),
    /** Without contacts and bank details. */
    answer: text(),
    status: text({ enum: SEARCH_STATUSES }).notNull().default("waiting"),
    failure: text({ enum: SEARCH_FAILURES }),
    attempts: smallint().notNull().default(0),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    draft: jsonb().$type<AnswerDraft>(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check("answer_reading_status_ck", sql.raw(`status IN (${list(SEARCH_STATUSES)})`)),
    check(
      "answer_reading_failure_ck",
      sql.raw(
        `(status = 'failed') = (failure IS NOT NULL) AND (failure IS NULL OR failure IN (${list(SEARCH_FAILURES)}))`,
      ),
    ),
    check(
      "answer_reading_finished_ck",
      sql.raw("(status IN ('done','failed')) = (finished_at IS NOT NULL)"),
    ),
    // Waiting or in work it has its text; ended, the text is gone.
    check(
      "answer_reading_text_ck",
      sql.raw(
        `(status IN ('waiting','working')) = (answer IS NOT NULL) AND (answer IS NULL OR length(answer) BETWEEN 1 AND ${MAX_ANSWER_STORED})`,
      ),
    ),
    check("answer_reading_draft_ck", sql.raw("draft IS NULL OR status = 'done'")),
    uniqueIndex("answer_reading_open_uq")
      .on(t.createdBy)
      .where(sql.raw("status IN ('waiting','working')")),
    index("answer_reading_author_idx").on(t.createdBy, t.createdAt),
    index("answer_reading_request_idx").on(t.requestId),
    index("answer_reading_draft_idx").on(t.finishedAt).where(sql.raw("draft IS NOT NULL")),
  ],
);
