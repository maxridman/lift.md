import { sql } from "drizzle-orm";
import {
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

/**
 * Postgres schema owned by the company directory (docs/DATABASE.md section
 * 6, ADR-046, ADR-062): a read-only copy of the ASP state register, replaced by each
 * weekly file. Rows are never deleted: a company missing from a file is
 * marked removed, and a role that disappears is closed. Grants and the
 * cross-schema FK to identity.user are in the migration.
 */
export const companydirSchema = pgSchema("companydir");

export const companyStatus = companydirSchema.enum("company_status", [
  "active",
  "in_liquidation",
  "insolvent",
  "liquidated",
  "removed",
]);
export const roleKind = companydirSchema.enum("role_kind", [
  "administrator",
  "liquidator",
  "insolvency_administrator",
  "provisional_administrator",
  "other",
  "founder",
]);
export const changeKind = companydirSchema.enum("change_kind", [
  "new",
  "name",
  "address",
  "status",
  "leaders",
  "founders",
  "removed",
]);

export const snapshot = companydirSchema.table(
  "snapshot",
  {
    id: uuid().primaryKey(),
    snapshotDate: date("snapshot_date", { mode: "string" }),
    fileSha256: text("file_sha256").notNull().unique(),
    /** Where the file came from: {url, etag, lastModified, contentLength}; null for an upload. */
    source: jsonb(),
    fileId: uuid("file_id"),
    outcome: text().notNull().default("running"),
    rowsTotal: integer("rows_total"),
    rowsNew: integer("rows_new"),
    rowsChanged: integer("rows_changed"),
    rowsRemoved: integer("rows_removed"),
    /** Counts by warning code, e.g. {"leaders_unparsed": 3}. */
    warnings: jsonb()
      .notNull()
      .default(sql`'{}'::jsonb`),
    rejectReason: text("reject_reason"),
    /** Null for the scheduled run. */
    startedBy: uuid("started_by"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "snapshot_outcome_ck",
      sql`${t.outcome} IN ('running','applied','unchanged','rejected','failed')`,
    ),
    check("snapshot_sha_ck", sql`${t.fileSha256} ~ '^[0-9a-f]{64}$'`),
    index("snapshot_date_idx").on(t.snapshotDate),
  ],
);

export const company = companydirSchema.table(
  "company",
  {
    id: uuid().primaryKey(),
    /** The IDNO; else "legacy:<code>"; else "hash:<sha256>"; duplicates get a suffix. */
    sourceKey: text("source_key").notNull().unique(),
    /** text, not char(13): prefix search needs text_pattern_ops. */
    idno: text(),
    idnoCheckOk: boolean("idno_check_ok"),
    legacyCode: text("legacy_code"),
    name: text().notNull(),
    nameNorm: text("name_norm").notNull(),
    legalForm: text("legal_form"),
    address: text(),
    cuatm: text(),
    registeredOn: date("registered_on", { mode: "string" }),
    liquidatedOn: date("liquidated_on", { mode: "string" }),
    status: companyStatus().notNull(),
    leadersRaw: text("leaders_raw"),
    foundersRaw: text("founders_raw"),
    /** Parse warning codes for this row, e.g. {"founders_unparsed"}. */
    warnings: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    duplicateCode: boolean("duplicate_code").notNull().default(false),
    rowHash: text("row_hash").notNull(),
    firstSeenSnapshot: uuid("first_seen_snapshot")
      .notNull()
      .references(() => snapshot.id),
    lastSeenSnapshot: uuid("last_seen_snapshot")
      .notNull()
      .references(() => snapshot.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("company_idno_ck", sql`${t.idno} ~ '^[0-9]{13}$'`),
    check("company_row_hash_ck", sql`${t.rowHash} ~ '^[0-9a-f]{64}$'`),
    // GiST, not GIN: `ORDER BY q <<-> name_norm LIMIT n` is then a KNN index scan
    // that stops after n rows, however common the words (plan step 5).
    index("company_name_trgm").using("gist", sql`${t.nameNorm} gist_trgm_ops(siglen = 1024)`),
    // Name prefixes, ordered by the index (ORDER BY name_norm USING ~<~).
    index("company_name_prefix_idx").on(t.nameNorm.op("text_pattern_ops")),
    // text_pattern_ops serves equality and LIKE 'prefix%' in any collation.
    index("company_idno_idx").on(t.idno.op("text_pattern_ops")),
    index("company_legacy_code_idx").on(t.legacyCode.op("text_pattern_ops")),
    index("company_cuatm_idx").on(t.cuatm),
  ],
);

export const companyRole = companydirSchema.table(
  "company_role",
  {
    id: uuid().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id),
    kind: roleKind().notNull(),
    personName: text("person_name").notNull(),
    /** The role as the register writes it; null for founders. */
    roleText: text("role_text"),
    /** Founder share in basis points (5000 = 50 %). */
    shareBp: smallint("share_bp"),
    validFromSnapshot: uuid("valid_from_snapshot")
      .notNull()
      .references(() => snapshot.id),
    validToSnapshot: uuid("valid_to_snapshot").references(() => snapshot.id),
  },
  (t) => [
    check("company_role_share_ck", sql`${t.shareBp} BETWEEN 0 AND 10000`),
    // One open row per person and role; it also serves "current roles of a company".
    uniqueIndex("company_role_open_uq")
      .on(t.companyId, t.kind, t.personName, sql`coalesce(${t.roleText}, '')`)
      .where(sql`${t.validToSnapshot} IS NULL`),
  ],
);

export const companyActivity = companydirSchema.table(
  "company_activity",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id),
    code: text().notNull(),
    licensed: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.licensed, t.code] })],
);

/** Lookup sheets: unlicensed activities (CAEM, versions 1 and 2) and licensed ones. */
export const activityCode = companydirSchema.table(
  "activity_code",
  {
    licensed: boolean().notNull(),
    code: text().notNull(),
    /** CAEM version (1 or 2); 0 for licensed activities. */
    version: smallint().notNull().default(0),
    name: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.licensed, t.version, t.code] })],
);

export const companyChange = companydirSchema.table(
  "company_change",
  {
    id: uuid().primaryKey(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => company.id),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => snapshot.id),
    kind: changeKind().notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
  },
  (t) => [
    index("company_change_snapshot_idx").on(t.snapshotId),
    index("company_change_company_idx").on(t.companyId),
  ],
);
