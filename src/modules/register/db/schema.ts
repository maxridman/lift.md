import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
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

import { daterange } from "@/platform/db/columns";

/**
 * Postgres schema owned by the register module (docs/DATABASE.md section 3).
 * Built in M1 phase 8: clients, bank accounts, contacts, buildings, elevators,
 * contracts, contract units and fee versions. QR tags join in phase 11 and
 * the import tables in phase 10. The exclusion constraints (no overlapping
 * coverage or fee periods) and the cross-schema FKs are in the hand-written
 * migration 0011, since Drizzle can't express them.
 */
export const registerSchema = pgSchema("register");

const citext = customType<{ data: string }>({ dataType: () => "citext" });
export { daterange };

const audited = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid("created_by").notNull(),
  updatedBy: uuid("updated_by").notNull(),
};

export const buildingType = registerSchema.enum("building_type", ["residential", "commercial"]);
export const equipmentKind = registerSchema.enum("equipment_kind", [
  "passenger_elevator",
  "freight_elevator",
  "escalator",
  "lifting_platform",
  "other",
  "travelator",
]);
export const idleFeePolicy = registerSchema.enum("idle_fee_policy", [
  "pro_rata_calendar_days",
  "fixed_per_idle_day",
  "waive_if_idle_at_least",
  "no_adjustment",
]);

/**
 * Elevator IDs "L10001" (ADR-102): every elevator gets the next company-wide number
 * from this sequence, from 10001, so a number is never reused, whatever the letter.
 */
export const elevatorNoSeq = registerSchema.sequence("elevator_no_seq", { startWith: 10001 });

export const client = registerSchema.table(
  "client",
  {
    id: uuid().primaryKey(),
    legalName: text("legal_name").notNull(),
    shortName: text("short_name"),
    legalForm: text("legal_form"),
    idno: char({ length: 13 }).unique(),
    vatPayerCode: text("vat_payer_code"),
    legalAddress: text("legal_address").notNull(),
    email: citext(),
    phone: text(),
    documentLocale: text("document_locale").notNull().default("ro"),
    externalRef: text("external_ref").unique(),
    notes: text(),
    ...audited,
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    check("client_idno_ck", sql`${t.idno} ~ '^[0-9]{13}$'`),
    check("client_document_locale_ck", sql`${t.documentLocale} IN ('ro','ru')`),
    check("client_legal_name_ck", sql`length(trim(${t.legalName})) BETWEEN 1 AND 300`),
    index("client_name_trgm").using("gin", sql`${t.legalName} gin_trgm_ops`),
  ],
);

export const clientBankAccount = registerSchema.table(
  "client_bank_account",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => client.id),
    iban: text().notNull().unique(),
    bankBic: text("bank_bic"),
    isPrimary: boolean("is_primary").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    check("client_bank_account_iban_ck", sql`${t.iban} ~ '^MD[0-9]{2}[A-Z0-9]{20}$'`),
    uniqueIndex("one_primary_iban")
      .on(t.clientId)
      .where(sql`${t.isPrimary} AND ${t.archivedAt} IS NULL`),
    index("client_bank_account_client_idx").on(t.clientId),
  ],
);

export const clientContact = registerSchema.table(
  "client_contact",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => client.id),
    fullName: text("full_name").notNull(),
    position: text(),
    phone: text(),
    email: citext(),
    receivesDocuments: boolean("receives_documents").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [index("client_contact_client_idx").on(t.clientId)],
);

export const building = registerSchema.table(
  "building",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => client.id),
    type: buildingType().notNull(),
    name: text(),
    addressLine: text("address_line").notNull(),
    locality: text().notNull().default("Chișinău"),
    district: text(),
    // The building's map pin, shared by its lifts (ADR-071). Set from the address lookup
    // (not checked, grey), by hand in the office, from a phone on site, or by an import.
    lat: numeric({ precision: 9, scale: 6 }),
    lon: numeric({ precision: 9, scale: 6 }),
    locationSource: text("location_source"),
    locationPrecision: text("location_precision"),
    locationAccuracyM: integer("location_accuracy_m"),
    locationSetAt: timestamp("location_set_at", { withTimezone: true }),
    locationSetBy: uuid("location_set_by"),
    locationCheckedAt: timestamp("location_checked_at", { withTimezone: true }),
    locationCheckedBy: uuid("location_checked_by"),
    externalRef: text("external_ref").unique(),
    ...audited,
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    index("building_client_idx").on(t.clientId),
    index("building_address_trgm").using("gin", sql`${t.addressLine} gin_trgm_ops`),
    check(
      "building_location_pair_ck",
      sql`(${t.lat} IS NULL) = (${t.lon} IS NULL)
        AND (${t.lat} IS NULL OR (${t.lat} BETWEEN -90 AND 90 AND ${t.lon} BETWEEN -180 AND 180))`,
    ),
    check(
      "building_location_meta_ck",
      sql`(${t.lat} IS NULL AND ${t.locationSource} IS NULL AND ${t.locationPrecision} IS NULL
          AND ${t.locationAccuracyM} IS NULL AND ${t.locationSetAt} IS NULL
          AND ${t.locationSetBy} IS NULL AND ${t.locationCheckedAt} IS NULL)
        OR (${t.lat} IS NOT NULL AND ${t.locationSource} IS NOT NULL AND ${t.locationSetAt} IS NOT NULL)`,
    ),
    check(
      "building_location_source_ck",
      sql`${t.locationSource} IS NULL OR ${t.locationSource} IN ('geocoded','manual','field','import')`,
    ),
    check(
      "building_location_precision_ck",
      sql`${t.locationPrecision} IS NULL OR ${t.locationPrecision} IN ('exact','house','street','locality')`,
    ),
    check(
      "building_location_accuracy_ck",
      sql`${t.locationAccuracyM} IS NULL OR ${t.locationAccuracyM} BETWEEN 0 AND 100000`,
    ),
    check(
      "building_location_checked_ck",
      sql`(${t.locationCheckedAt} IS NULL) = (${t.locationCheckedBy} IS NULL)`,
    ),
  ],
);

export const elevator = registerSchema.table(
  "elevator",
  {
    id: uuid().primaryKey(),
    buildingId: uuid("building_id")
      .notNull()
      .references(() => building.id),
    kind: equipmentKind().notNull().default("passenger_elevator"),
    internalCode: text("internal_code").notNull().unique(),
    /** The ID's number, whatever the letter: "L10001" sorts as 10001. */
    codeSort: bigint("code_sort", { mode: "number" }).generatedAlwaysAs(
      sql`substring(internal_code from 2)::bigint`,
    ),
    entrance: text(),
    registrationNo: text("registration_no"),
    manufacturer: text(),
    model: text(),
    serialNo: text("serial_no"),
    /** Emergency link to the dispatcher (ADR-118); null while nobody has said. */
    dispatcherLink: boolean("dispatcher_link"),
    /** "gsm" or "phone_cable"; null without a link or while not known. */
    dispatcherLinkType: text("dispatcher_link_type"),
    ups: boolean(),
    /** The day the UPS was marked: its first full discharge is counted from it. */
    upsSince: date("ups_since", { mode: "string" }),
    capacityKg: integer("capacity_kg"),
    stops: smallint(),
    commissionedOn: date("commissioned_on", { mode: "string" }),
    status: text().notNull().default("active"),
    externalRef: text("external_ref").unique(),
    /** The lift's own photo (documents.file, owner `liftphoto`; FK by hand in migration 0072). */
    photoFileId: uuid("photo_file_id"),
    ...audited,
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    check("elevator_capacity_ck", sql`${t.capacityKg} > 0`),
    check("elevator_stops_ck", sql`${t.stops} > 0`),
    check("elevator_status_ck", sql`${t.status} IN ('active','decommissioned')`),
    check("elevator_code_ck", sql`${t.internalCode} ~ '^[LEPTX][1-9][0-9]{4}$'`),
    check(
      "elevator_dispatcher_link_ck",
      sql`${t.dispatcherLinkType} IS NULL OR (${t.dispatcherLink} IS TRUE AND ${t.dispatcherLinkType} IN ('gsm','phone_cable'))`,
    ),
    check("elevator_ups_ck", sql`(${t.ups} IS TRUE) = (${t.upsSince} IS NOT NULL)`),
    index("elevator_building_idx").on(t.buildingId),
  ],
);

/**
 * QR sticker per elevator (docs/ARCHITECTURE.md section 6). The token is an
 * opaque identifier, not a credential; a rotated tag is revoked and its old
 * sticker shows "sticker replaced". One live tag per elevator.
 */
export const elevatorQrTag = registerSchema.table(
  "elevator_qr_tag",
  {
    id: uuid().primaryKey(),
    elevatorId: uuid("elevator_id")
      .notNull()
      .references(() => elevator.id),
    token: text().notNull().unique(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    issuedBy: uuid("issued_by").notNull(),
    printedAt: timestamp("printed_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedReason: text("revoked_reason"),
    revokedBy: uuid("revoked_by"),
  },
  (t) => [
    check("elevator_qr_tag_token_ck", sql`${t.token} ~ '^[a-z2-7]{16}$'`),
    check(
      "elevator_qr_tag_revoked_ck",
      sql`(${t.revokedAt} IS NULL) = (${t.revokedReason} IS NULL) AND (${t.revokedAt} IS NULL) = (${t.revokedBy} IS NULL)`,
    ),
    check(
      "elevator_qr_tag_reason_ck",
      sql`${t.revokedReason} IS NULL OR length(${t.revokedReason}) BETWEEN 1 AND 500`,
    ),
    uniqueIndex("elevator_qr_tag_active_uq")
      .on(t.elevatorId)
      .where(sql`${t.revokedAt} IS NULL`),
    index("elevator_qr_tag_elevator_idx").on(t.elevatorId),
    index("elevator_qr_tag_issued_by_idx").on(t.issuedBy),
    index("elevator_qr_tag_revoked_by_idx").on(t.revokedBy),
  ],
);

export const contract = registerSchema.table(
  "contract",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => client.id),
    kind: text().notNull().default("servicing"),
    number: text().notNull().unique(),
    signedOn: date("signed_on", { mode: "string" }).notNull(),
    validity: daterange().notNull(),
    paymentTermsDays: smallint("payment_terms_days").notNull().default(15),
    idleFeePolicy: idleFeePolicy("idle_fee_policy").notNull().default("pro_rata_calendar_days"),
    idleFeeParams: jsonb("idle_fee_params").notNull().default({}),
    status: text().notNull().default("active"),
    /** Never written; superseded by contract_file (ADR-101). Dropped in a later release (delete-zone). */
    scanFileId: uuid("scan_file_id"),
    ...audited,
  },
  (t) => [
    unique("contract_id_client_uq").on(t.id, t.clientId),
    check("contract_kind_ck", sql`${t.kind} IN ('servicing','installation','supply')`),
    check("contract_validity_ck", sql`NOT isempty(${t.validity}) AND NOT lower_inf(${t.validity})`),
    check("contract_payment_terms_ck", sql`${t.paymentTermsDays} BETWEEN 0 AND 180`),
    check("contract_status_ck", sql`${t.status} IN ('draft','active','terminated')`),
    check(
      "contract_idle_params_ck",
      sql`(${t.idleFeePolicy} = 'fixed_per_idle_day' AND ${t.idleFeeParams} ? 'perDayBani')
        OR (${t.idleFeePolicy} = 'waive_if_idle_at_least' AND ${t.idleFeeParams} ? 'thresholdDays')
        OR ${t.idleFeePolicy} IN ('pro_rata_calendar_days','no_adjustment')`,
    ),
    index("contract_client_idx").on(t.clientId),
  ],
);

/**
 * A document of a contract (contract-files plan, ADR-101): the signed copy and
 * other versions. `file_id` is a documents.file owned by `contracts`; the FK
 * is hand-written in the migration (cross-schema). Removal is soft so the
 * audit and old links keep the file. At most one live signed copy.
 */
export const contractFile = registerSchema.table(
  "contract_file",
  {
    fileId: uuid("file_id").primaryKey(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id),
    isSignedCopy: boolean("is_signed_copy").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").notNull(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by"),
  },
  (t) => [
    index("contract_file_contract_idx")
      .on(t.contractId)
      .where(sql`${t.removedAt} IS NULL`),
    index("contract_file_created_by_idx").on(t.createdBy),
    index("contract_file_removed_by_idx")
      .on(t.removedBy)
      .where(sql`${t.removedBy} IS NOT NULL`),
    uniqueIndex("contract_file_one_signed_uq")
      .on(t.contractId)
      .where(sql`${t.isSignedCopy} AND ${t.removedAt} IS NULL`),
    check("contract_file_removed_ck", sql`(${t.removedAt} IS NULL) = (${t.removedBy} IS NULL)`),
  ],
);

export const contractUnit = registerSchema.table(
  "contract_unit",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id),
    elevatorId: uuid("elevator_id")
      .notNull()
      .references(() => elevator.id),
    coverage: daterange().notNull(),
    lineDescriptionRo: text("line_description_ro")
      .notNull()
      .default("Deservirea tehnică a ascensorului"),
    lineDescriptionRu: text("line_description_ru")
      .notNull()
      .default("Техническое обслуживание лифта"),
    /** Entered by mistake and never in force: ignored everywhere, kept for the record. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "contract_unit_coverage_ck",
      sql`NOT isempty(${t.coverage}) AND NOT lower_inf(${t.coverage})`,
    ),
    index("contract_unit_contract_idx").on(t.contractId),
    index("contract_unit_elevator_idx").on(t.elevatorId),
  ],
);

export const feeVersion = registerSchema.table(
  "fee_version",
  {
    id: uuid().primaryKey(),
    contractUnitId: uuid("contract_unit_id")
      .notNull()
      .references(() => contractUnit.id),
    effective: daterange().notNull(),
    monthlyFeeBani: bigint("monthly_fee_bani", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").notNull(),
  },
  (t) => [
    check("fee_version_amount_ck", sql`${t.monthlyFeeBani} >= 0`),
    check(
      "fee_version_effective_ck",
      sql`NOT isempty(${t.effective}) AND NOT lower_inf(${t.effective})
        AND extract(day FROM lower(${t.effective})) = 1
        AND (upper_inf(${t.effective}) OR extract(day FROM upper(${t.effective})) = 1)`,
    ),
    index("fee_version_unit_idx").on(t.contractUnitId),
  ],
);

/**
 * When a contract gets one statement of works a quarter instead of one a month
 * (ADR-113). Whole calendar quarters; no row means monthly. A period given up
 * before it was billed is cancelled, not deleted. The no-overlap constraint
 * and the user FKs are hand-written in the migration.
 */
export const contractQuarterly = registerSchema.table(
  "contract_quarterly",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contract.id),
    effective: daterange().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by"),
  },
  (t) => [
    check(
      "contract_quarterly_effective_ck",
      sql`NOT isempty(${t.effective}) AND NOT lower_inf(${t.effective})
        AND extract(day FROM lower(${t.effective})) = 1
        AND extract(month FROM lower(${t.effective})) IN (1,4,7,10)
        AND (upper_inf(${t.effective}) OR (extract(day FROM upper(${t.effective})) = 1
          AND extract(month FROM upper(${t.effective})) IN (1,4,7,10)))`,
    ),
    check(
      "contract_quarterly_cancelled_ck",
      sql`(${t.cancelledAt} IS NULL) = (${t.cancelledBy} IS NULL)`,
    ),
    index("contract_quarterly_contract_idx").on(t.contractId),
  ],
);

/**
 * XLSX imports (M1 phase 10, docs/DATABASE.md section 6 "Register import").
 * A batch is validated by the worker (dry run, nothing written to the
 * register), then committed on request; each row keeps its outcome.
 */
export const importBatch = registerSchema.table(
  "import_batch",
  {
    id: uuid().primaryKey(),
    fileId: uuid("file_id").notNull(),
    kind: text().notNull().default("register_full"),
    status: text().notNull().default("queued"),
    rowCount: integer("row_count"),
    okCount: integer("ok_count"),
    errorCount: integer("error_count"),
    /** Counts per sheet and outcome, e.g. {"clients": {"create": 3}}. */
    summary: jsonb().notNull().default({}),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    committedBy: uuid("committed_by"),
  },
  (t) => [
    check("import_batch_kind_ck", sql`${t.kind} IN ('register_full')`),
    check(
      "import_batch_status_ck",
      sql`${t.status} IN ('queued','parsing','validated','committing','committed','failed')`,
    ),
    check(
      "import_batch_counts_ck",
      sql`coalesce(${t.rowCount}, 0) >= 0 AND coalesce(${t.okCount}, 0) >= 0 AND coalesce(${t.errorCount}, 0) >= 0`,
    ),
    check(
      "import_batch_committed_ck",
      sql`${t.status} <> 'committed' OR (${t.committedAt} IS NOT NULL AND ${t.committedBy} IS NOT NULL)`,
    ),
    index("import_batch_created_idx").on(t.createdAt),
    index("import_batch_file_idx").on(t.fileId),
    index("import_batch_created_by_idx").on(t.createdBy),
    index("import_batch_committed_by_idx").on(t.committedBy),
  ],
);

export const importRow = registerSchema.table(
  "import_row",
  {
    batchId: uuid("batch_id")
      .notNull()
      .references(() => importBatch.id),
    sheet: text().notNull(),
    rowNo: integer("row_no").notNull(),
    raw: jsonb().notNull(),
    externalRef: text("external_ref"),
    outcome: text().notNull(),
    /** [{field, code}] */
    errors: jsonb().notNull().default([]),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.sheet, t.rowNo] }),
    check("import_row_no_ck", sql`${t.rowNo} >= 1`),
    check(
      "import_row_outcome_ck",
      sql`${t.outcome} IN ('create','update','unchanged','error','warning')`,
    ),
    index("import_row_errors_idx")
      .on(t.batchId)
      .where(sql`${t.outcome} = 'error'`),
  ],
);
