import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Postgres schema owned by the bank module (docs/DATABASE.md section 8,
 * ADR-057). Bank lines are never edited or deleted; only their matching
 * status moves. Cross-schema FKs, guard triggers and the seeded expense
 * categories are in the hand-written part of migration 0030.
 */
export const bankSchema = pgSchema("bank");

const bani = (name: string) => bigint(name, { mode: "bigint" });

export const IMPORT_STATUSES = [
  "queued",
  "parsing",
  "parsed",
  "committing",
  "committed",
  "failed",
] as const;
export const TRANSACTION_STATUSES = ["unmatched", "suggested", "matched", "categorized"] as const;
export const DIRECTIONS = ["credit", "debit"] as const;
export const STATEMENT_FORMATS = ["fincombank_xml", "1c_exchange", "mt940"] as const;
export const MATCH_KINDS = ["client_payment", "category"] as const;
export const CATEGORY_APPLIES_TO = ["debit", "credit", "both"] as const;
export const SUGGESTION_STATUSES = ["open", "accepted", "rejected", "superseded"] as const;

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");

/** lift.md's own accounts; a statement for any other IBAN is refused. */
export const bankAccount = bankSchema.table(
  "bank_account",
  {
    id: uuid().primaryKey(),
    iban: text().notNull().unique(),
    currency: char({ length: 3 }).notNull().default("MDL"),
    label: text().notNull(),
    bankBic: text("bank_bic"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by"),
  },
  (t) => [
    check("bank_account_iban_ck", sql`${t.iban} ~ '^MD[0-9]{2}[A-Z0-9]{20}$'`),
    check("bank_account_currency_ck", sql`${t.currency} = 'MDL'`),
    check("bank_account_label_ck", sql`length(${t.label}) BETWEEN 1 AND 100`),
    check("bank_account_bic_ck", sql`${t.bankBic} IS NULL OR ${t.bankBic} ~ '^[A-Z0-9]{8,11}$'`),
    check("bank_account_archived_ck", sql`(${t.archivedAt} IS NULL) = (${t.archivedBy} IS NULL)`),
  ],
);

/**
 * One uploaded statement file: parsed by the worker into a preview, then
 * committed on the uploader's behalf (ADR-047). Status only moves forward.
 */
export const bankImport = bankSchema.table(
  "bank_import",
  {
    id: uuid().primaryKey(),
    fileId: uuid("file_id").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull(),
    format: text(),
    bankAccountId: uuid("bank_account_id"),
    statementFrom: date("statement_from", { mode: "string" }),
    statementTo: date("statement_to", { mode: "string" }),
    openingBani: bani("opening_bani"),
    closingBani: bani("closing_bani"),
    creditTotalBani: bani("credit_total_bani"),
    debitTotalBani: bani("debit_total_bani"),
    creditCount: integer("credit_count"),
    debitCount: integer("debit_count"),
    newCount: integer("new_count"),
    duplicateCount: integer("duplicate_count"),
    status: text().notNull().default("queued"),
    preview: jsonb(),
    errorCode: text("error_code"),
    errorDetail: jsonb("error_detail"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    committedBy: uuid("committed_by"),
    committedAt: timestamp("committed_at", { withTimezone: true }),
  },
  (t) => [
    check("bank_import_status_ck", sql.raw(`status IN (${list(IMPORT_STATUSES)})`)),
    check(
      "bank_import_format_ck",
      sql.raw(`format IS NULL OR format IN (${list(STATEMENT_FORMATS)})`),
    ),
    check(
      "bank_import_committed_ck",
      sql`(${t.committedAt} IS NULL) = (${t.committedBy} IS NULL)
        AND (${t.status} <> 'committed' OR ${t.committedAt} IS NOT NULL)`,
    ),
    check("bank_import_failed_ck", sql`(${t.status} = 'failed') = (${t.errorCode} IS NOT NULL)`),
    check(
      "bank_import_period_ck",
      sql`${t.statementFrom} IS NULL OR ${t.statementTo} IS NULL OR ${t.statementFrom} <= ${t.statementTo}`,
    ),
    index("bank_import_created_idx").on(t.createdAt.desc()),
    // The same bytes are imported once (a failed import may be uploaded again), M3 phase 4.
    uniqueIndex("bank_import_sha_live_uq")
      .on(t.fileSha256)
      .where(sql`${t.status} <> 'failed'`),
    index("bank_import_account_idx").on(t.bankAccountId),
    index("bank_import_file_idx").on(t.fileId),
  ],
);

/**
 * One booked line of one of our accounts. Its facts never change: only
 * `status` moves as people (or rule 1) match or categorize it. `dedup_hash`
 * makes re-imports and overlapping statements add nothing (ADR-057).
 */
export const bankTransaction = bankSchema.table(
  "bank_transaction",
  {
    id: uuid().primaryKey(),
    bankAccountId: uuid("bank_account_id").notNull(),
    importId: uuid("import_id"),
    source: text().notNull().default("file"),
    externalId: text("external_id"),
    documentNumber: text("document_number"),
    bookingDate: date("booking_date", { mode: "string" }).notNull(),
    bookedAt: timestamp("booked_at", { withTimezone: true }),
    valueDate: date("value_date", { mode: "string" }),
    direction: text().notNull(),
    amountBani: bani("amount_bani").notNull(),
    currency: char({ length: 3 }).notNull().default("MDL"),
    counterpartyName: text("counterparty_name"),
    counterpartyIban: text("counterparty_iban"),
    counterpartyBic: text("counterparty_bic"),
    counterpartyIdno: text("counterparty_idno"),
    purpose: text(),
    raw: jsonb().notNull().default({}),
    dedupHash: char("dedup_hash", { length: 64 }).notNull().unique(),
    status: text().notNull().default("unmatched"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("bank_transaction_external_uq").on(t.bankAccountId, t.externalId),
    check("bank_transaction_source_ck", sql`${t.source} IN ('file','api')`),
    check("bank_transaction_direction_ck", sql.raw(`direction IN (${list(DIRECTIONS)})`)),
    check("bank_transaction_amount_ck", sql`${t.amountBani} > 0`),
    check("bank_transaction_currency_ck", sql`${t.currency} = 'MDL'`),
    check("bank_transaction_status_ck", sql.raw(`status IN (${list(TRANSACTION_STATUSES)})`)),
    check("bank_transaction_api_ck", sql`${t.source} <> 'api' OR ${t.externalId} IS NOT NULL`),
    check(
      "bank_transaction_idno_ck",
      sql`${t.counterpartyIdno} IS NULL OR ${t.counterpartyIdno} ~ '^[0-9]{13}$'`,
    ),
    check("bank_transaction_purpose_ck", sql`${t.purpose} IS NULL OR length(${t.purpose}) <= 1000`),
    index("bank_transaction_queue_idx").on(t.status, t.bookingDate.desc()),
    index("bank_transaction_account_idx").on(t.bankAccountId, t.bookingDate.desc()),
    index("bank_transaction_import_idx").on(t.importId),
    index("bank_transaction_iban_idx").on(t.counterpartyIban),
    index("bank_transaction_idno_idx").on(t.counterpartyIdno),
  ],
);

/** Kinds of money going out (and the odd non-client credit), seeded in 0030. */
export const expenseCategory = bankSchema.table(
  "expense_category",
  {
    id: uuid().primaryKey(),
    code: text().notNull().unique(),
    nameRo: text("name_ro").notNull(),
    nameRu: text("name_ru").notNull(),
    nameEn: text("name_en").notNull(),
    appliesTo: text("applies_to").notNull().default("debit"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    check("expense_category_code_ck", sql`${t.code} ~ '^[a-z][a-z0-9_]{1,39}$'`),
    check("expense_category_applies_ck", sql.raw(`applies_to IN (${list(CATEGORY_APPLIES_TO)})`)),
  ],
);

/** "Debits from this IBAN / IDNO / with this text are category X": a suggestion, never automatic. */
export const expenseRule = bankSchema.table(
  "expense_rule",
  {
    id: uuid().primaryKey(),
    categoryId: uuid("category_id").notNull(),
    counterpartyIban: text("counterparty_iban"),
    counterpartyIdno: text("counterparty_idno"),
    purposeContains: text("purpose_contains"),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    archivedBy: uuid("archived_by"),
  },
  (t) => [
    check(
      "expense_rule_matcher_ck",
      sql`num_nonnulls(${t.counterpartyIban}, ${t.counterpartyIdno}, ${t.purposeContains}) >= 1`,
    ),
    check(
      "expense_rule_purpose_ck",
      sql`${t.purposeContains} IS NULL OR length(${t.purposeContains}) BETWEEN 3 AND 100`,
    ),
    check("expense_rule_archived_ck", sql`(${t.archivedAt} IS NULL) = (${t.archivedBy} IS NULL)`),
    index("expense_rule_category_idx").on(t.categoryId),
  ],
);

/**
 * What the engine proposed for a line: a client with an allocation plan, or
 * a category. Replaced (superseded) on re-match, never deleted.
 */
export const matchSuggestion = bankSchema.table(
  "match_suggestion",
  {
    id: uuid().primaryKey(),
    bankTransactionId: uuid("bank_transaction_id").notNull(),
    rank: smallint().notNull(),
    rule: text().notNull(),
    clientId: uuid("client_id"),
    plan: jsonb().notNull().default([]),
    expenseCategoryId: uuid("expense_category_id"),
    engineVersion: text("engine_version").notNull(),
    status: text().notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedBy: uuid("decided_by"),
  },
  (t) => [
    check(
      "match_suggestion_target_ck",
      sql`(${t.clientId} IS NULL) <> (${t.expenseCategoryId} IS NULL)`,
    ),
    check("match_suggestion_status_ck", sql.raw(`status IN (${list(SUGGESTION_STATUSES)})`)),
    check("match_suggestion_rank_ck", sql`${t.rank} >= 1`),
    check(
      "match_suggestion_decided_ck",
      sql`(${t.status} IN ('accepted','rejected')) = (${t.decidedBy} IS NOT NULL)
        AND (${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)`,
    ),
    index("match_suggestion_tx_idx")
      .on(t.bankTransactionId, t.rank)
      .where(sql`${t.status} = 'open'`),
    index("match_suggestion_tx_all_idx").on(t.bankTransactionId),
    index("match_suggestion_client_idx").on(t.clientId),
    index("match_suggestion_category_idx").on(t.expenseCategoryId),
  ],
);

/**
 * A decision on a line: paid by a client (with the billing payment it
 * created) or given a category. At most one active decision per line; a
 * wrong one is reversed with a reason, never edited or deleted.
 */
export const transactionMatch = bankSchema.table(
  "transaction_match",
  {
    id: uuid().primaryKey(),
    bankTransactionId: uuid("bank_transaction_id").notNull(),
    kind: text().notNull(),
    clientId: uuid("client_id"),
    paymentId: uuid("payment_id"),
    expenseCategoryId: uuid("expense_category_id"),
    rule: text(),
    auto: boolean().notNull().default(false),
    decidedBy: uuid("decided_by").notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversedBy: uuid("reversed_by"),
    reverseReason: text("reverse_reason"),
  },
  (t) => [
    check("transaction_match_kind_ck", sql.raw(`kind IN (${list(MATCH_KINDS)})`)),
    check(
      "transaction_match_target_ck",
      sql`(${t.kind} = 'client_payment' AND ${t.clientId} IS NOT NULL AND ${t.paymentId} IS NOT NULL AND ${t.expenseCategoryId} IS NULL)
        OR (${t.kind} = 'category' AND ${t.expenseCategoryId} IS NOT NULL AND ${t.clientId} IS NULL AND ${t.paymentId} IS NULL)`,
    ),
    check(
      "transaction_match_reversed_ck",
      sql`(${t.reversedAt} IS NULL) = (${t.reversedBy} IS NULL)
        AND (${t.reversedAt} IS NULL) = (${t.reverseReason} IS NULL)
        AND (${t.reverseReason} IS NULL OR length(${t.reverseReason}) BETWEEN 5 AND 500)`,
    ),
    uniqueIndex("transaction_match_active_uq")
      .on(t.bankTransactionId)
      .where(sql`${t.reversedAt} IS NULL`),
    index("transaction_match_tx_idx").on(t.bankTransactionId),
    index("transaction_match_client_idx").on(t.clientId),
    index("transaction_match_payment_idx").on(t.paymentId),
    index("transaction_match_category_idx").on(t.expenseCategoryId),
  ],
);
