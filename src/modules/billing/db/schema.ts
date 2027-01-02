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

/** Postgres schema owned by the billing module (docs/DATABASE.md section 5). Tables join in their phase. */
export const billingSchema = pgSchema("billing");

/**
 * VAT by building type and line kind, as dated data (ADR-004). One rule per
 * (building type, line kind) on any day: the exclusion constraint is in the
 * hand-written part of the migration. `created_by` is null only for the two
 * rows seeded by the migration (ADR-037); `efactura_vat_code` stays null
 * until the e-Factura spike settles the codes (OQ-04).
 */
export const vatRule = billingSchema.table(
  "vat_rule",
  {
    id: uuid().primaryKey(),
    buildingType: text("building_type").notNull(),
    lineKind: text("line_kind").notNull(),
    treatment: text().notNull(),
    rateBp: integer("rate_bp").notNull(),
    efacturaVatCode: text("efactura_vat_code"),
    legalBasis: text("legal_basis").notNull(),
    effective: daterange().notNull(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("vat_rule_building_type_ck", sql`${t.buildingType} IN ('residential','commercial')`),
    check(
      "vat_rule_line_kind_ck",
      sql`${t.lineKind} IN ('service_fee','spare_part','manual','project_work')`,
    ),
    check("vat_rule_treatment_ck", sql`${t.treatment} IN ('standard','reduced','zero','exempt')`),
    check("vat_rule_rate_ck", sql`${t.rateBp} BETWEEN 0 AND 10000`),
    check("vat_rule_zero_rate_ck", sql`(${t.treatment} IN ('zero','exempt')) = (${t.rateBp} = 0)`),
    check("vat_rule_basis_ck", sql`length(${t.legalBasis}) BETWEEN 3 AND 300`),
    check(
      "vat_rule_code_ck",
      sql`${t.efacturaVatCode} IS NULL OR length(${t.efacturaVatCode}) BETWEEN 1 AND 20`,
    ),
    check(
      "vat_rule_effective_ck",
      sql`NOT isempty(${t.effective}) AND NOT lower_inf(${t.effective})`,
    ),
  ],
);

/** A billing month; closing it locks what it billed (ADR-025). */
export const billingPeriod = billingSchema.table(
  "billing_period",
  {
    month: date({ mode: "string" }).primaryKey(),
    status: text().notNull().default("open"),
    generatedAt: timestamp("generated_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by"),
    reopenCount: integer("reopen_count").notNull().default(0),
  },
  (t) => [
    check("billing_period_month_ck", sql`extract(day FROM ${t.month}) = 1`),
    check("billing_period_status_ck", sql`${t.status} IN ('open','review','closed')`),
    check("billing_period_reopen_ck", sql`${t.reopenCount} >= 0`),
    check(
      "billing_period_closed_ck",
      sql`(${t.status} = 'closed') = (${t.closedAt} IS NOT NULL AND ${t.closedBy} IS NOT NULL)`,
    ),
  ],
);

/**
 * The supplier's details printed on statements and invoices (one row, M2
 * phase 8, ADR-052). Kept in the database, not in code or env: the
 * accountant edits them under billing settings, and approval copies them
 * into each version's snapshot so a printed document never changes.
 */
export const companyProfile = billingSchema.table(
  "company_profile",
  {
    id: smallint().primaryKey().default(1),
    legalName: text("legal_name").notNull(),
    idno: char({ length: 13 }).notNull(),
    vatCode: text("vat_code"),
    officeAddress: text("office_address").notNull(),
    legalAddress: text("legal_address").notNull(),
    phone: text(),
    email: text(),
    website: text(),
    iban: text(),
    bankName: text("bank_name"),
    /** Printed under "ANTREPRENOR" on the statement of works. */
    signerName: text("signer_name").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").notNull(),
  },
  (t) => [
    check("company_profile_single_ck", sql`${t.id} = 1`),
    check("company_profile_idno_ck", sql`${t.idno} ~ '^[0-9]{13}$'`),
  ],
);

/** Gapless numbering per name and year of the issue date (statements: `SW-YYYY-NNNNN`, ADR-049). */
export const docSequence = billingSchema.table(
  "doc_sequence",
  {
    name: text().notNull(),
    year: integer().notNull(),
    nextValue: integer("next_value").notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.name, t.year] }),
    check("doc_sequence_next_ck", sql`${t.nextValue} >= 1`),
  ],
);

const audited = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid("created_by").notNull(),
  updatedBy: uuid("updated_by").notNull(),
};
const bani = (name: string) => bigint(name, { mode: "bigint" });

/** Version states (ARCHITECTURE 5.6); `exported` = sent to e-Factura by hand. */
export const VERSION_STATUSES = [
  "draft",
  "approved",
  "uploaded",
  "exported",
  "signed",
  "delivered",
  "rejected",
  "superseded",
  "cancelled",
] as const;
const LIVE = `('approved','uploaded','exported','signed','delivered')`;
const statusList = VERSION_STATUSES.map((s) => `'${s}'`).join(",");

/**
 * The receivable: one statement per contract, address and month (ADR-115). Its
 * versions hold the money; the statement keeps the live version's totals
 * and dates for the receivables screens. FKs to the register and the
 * deferred live-version FK are in the hand-written part of 0023.
 */
export const statement = billingSchema.table(
  "statement",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id").notNull(),
    clientId: uuid("client_id").notNull(),
    /**
     * The address a period statement bills (ADR-115; FK in the hand-written part
     * of 0126). Null: a milestone, or the whole contract, as acts were before.
     */
    buildingId: uuid("building_id"),
    periodMonth: date("period_month", { mode: "string" })
      .notNull()
      .references(() => billingPeriod.month),
    number: text().unique(),
    issueDate: date("issue_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    liveVersionId: uuid("live_version_id"),
    totalBani: bani("total_bani")
      .notNull()
      .default(sql`0`),
    paidBani: bani("paid_bani")
      .notNull()
      .default(sql`0`),
    /** Derived from the totals (M2 phase 11); overdue is computed against the business date. */
    paymentStatus: text("payment_status")
      .notNull()
      .generatedAlwaysAs(
        sql`CASE WHEN live_version_id IS NULL THEN 'unpaid' WHEN paid_bani >= total_bani THEN 'paid' WHEN paid_bani > 0 THEN 'partial' ELSE 'unpaid' END`,
      ),
    /** An approved act over several addresses, replaced by one per address: no debt any more (0137). */
    splitAt: timestamp("split_at", { withTimezone: true }),
    /** Inputs changed after approval: accounting decides on a correction. */
    inputsStale: boolean("inputs_stale").notNull().default(false),
    /** Inputs changed while a draft: the next generation recomputes it. */
    needsRegeneration: boolean("needs_regeneration").notNull().default(false),
    /**
     * `period`: the monthly servicing statement of a contract; `milestone`:
     * a sales-contract payment milestone (M8, ADR-061), outside month generation.
     */
    source: text().notNull().default("period"),
    /** The sales milestone this statement bills (FK in the hand-written part of 0048). */
    milestoneId: uuid("milestone_id").unique("statement_milestone_uq"),
    ...audited,
  },
  (t) => [
    // Two rows without an address must collide too, so the null is spelled out.
    uniqueIndex("statement_contract_month_uq")
      .on(
        t.contractId,
        t.periodMonth,
        sql`coalesce(${t.buildingId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      )
      .where(sql`${t.source} = 'period'`),
    check("statement_source_ck", sql`${t.source} IN ('period','milestone')`),
    check(
      "statement_milestone_ck",
      sql`(${t.source} = 'milestone') = (${t.milestoneId} IS NOT NULL)`,
    ),
    unique("statement_id_client_uq").on(t.id, t.clientId),
    check("statement_number_ck", sql`${t.number} ~ '^SW-[0-9]{4}-[0-9]{5,}$'`),
    check(
      "statement_dates_ck",
      sql`(${t.number} IS NULL) = (${t.issueDate} IS NULL) AND (${t.issueDate} IS NULL) = (${t.dueDate} IS NULL)`,
    ),
    check("statement_due_ck", sql`${t.dueDate} IS NULL OR ${t.dueDate} >= ${t.issueDate}`),
    check("statement_money_ck", sql`${t.totalBani} >= 0 AND ${t.paidBani} >= 0`),
    check("statement_building_source_ck", sql`${t.source} = 'period' OR ${t.buildingId} IS NULL`),
    check(
      "statement_split_ck",
      sql`${t.splitAt} IS NULL OR (${t.source} = 'period' AND ${t.buildingId} IS NULL AND ${t.number} IS NOT NULL AND ${t.liveVersionId} IS NULL AND ${t.paidBani} = 0)`,
    ),
    index("statement_building_idx")
      .on(t.buildingId)
      .where(sql`${t.buildingId} IS NOT NULL`),
    index("statement_period_idx").on(t.periodMonth),
    index("statement_client_idx").on(t.clientId, t.periodMonth.desc()),
    index("statement_live_version_idx")
      .on(t.liveVersionId)
      .where(sql`${t.liveVersionId} IS NOT NULL`),
    index("statement_receivable_idx")
      .on(t.clientId, t.dueDate)
      .where(sql`${t.paymentStatus} <> 'paid' AND ${t.liveVersionId} IS NOT NULL`),
  ],
);

export const statementVersion = billingSchema.table(
  "statement_version",
  {
    id: uuid().primaryKey(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => statement.id),
    versionNo: integer("version_no").notNull(),
    status: text().notNull().default("draft"),
    correctsVersionId: uuid("corrects_version_id"),
    correctionReason: text("correction_reason"),
    netBani: bani("net_bani").notNull(),
    vatBani: bani("vat_bani").notNull(),
    totalBani: bani("total_bani").notNull(),
    inputsHash: char("inputs_hash", { length: 64 }).notNull(),
    engineVersion: text("engine_version").notNull(),
    /** The engine's warnings; NO_VAT_RULE blocks approval. */
    warnings: jsonb().notNull().default([]),
    issueDate: date("issue_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    /** The engine input as computed (amounts as strings): reproduces the lines. */
    snapshot: jsonb().notNull(),
    pdfFileId: uuid("pdf_file_id"),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    ...audited,
  },
  (t) => [
    unique("statement_version_no_uq").on(t.statementId, t.versionNo),
    unique("statement_version_id_statement_uq").on(t.id, t.statementId),
    check("statement_version_no_ck", sql`${t.versionNo} >= 1`),
    check("statement_version_status_ck", sql.raw(`status IN (${statusList})`)),
    check(
      "statement_version_money_ck",
      sql`${t.netBani} >= 0 AND ${t.vatBani} >= 0 AND ${t.totalBani} = ${t.netBani} + ${t.vatBani}`,
    ),
    check(
      "statement_version_dates_ck",
      sql`${t.status} IN ('draft','cancelled') OR (${t.issueDate} IS NOT NULL AND ${t.dueDate} >= ${t.issueDate})`,
    ),
    check(
      "statement_version_correction_ck",
      sql`${t.correctsVersionId} IS NULL OR ${t.correctionReason} IS NOT NULL`,
    ),
    check(
      "statement_version_approved_ck",
      sql`${t.status} IN ('draft','cancelled') OR (${t.approvedBy} IS NOT NULL AND ${t.approvedAt} IS NOT NULL)`,
    ),
    check("statement_version_not_self_ck", sql`${t.correctsVersionId} <> ${t.id}`),
    index("statement_version_corrects_idx")
      .on(t.correctsVersionId)
      .where(sql`${t.correctsVersionId} IS NOT NULL`),
    index("statement_version_pdf_idx")
      .on(t.pdfFileId)
      .where(sql`${t.pdfFileId} IS NOT NULL`),
    uniqueIndex("one_draft_per_statement")
      .on(t.statementId)
      .where(sql`${t.status} = 'draft'`),
    uniqueIndex("one_live_per_statement")
      .on(t.statementId)
      .where(sql.raw(`status IN ${LIVE}`)),
  ],
);

export const statementLine = billingSchema.table(
  "statement_line",
  {
    id: uuid().primaryKey(),
    statementVersionId: uuid("statement_version_id")
      .notNull()
      .references(() => statementVersion.id),
    lineNo: smallint("line_no").notNull(),
    kind: text().notNull(),
    elevatorId: uuid("elevator_id"),
    buildingId: uuid("building_id"),
    sourceType: text("source_type"),
    sourceId: uuid("source_id"),
    description: text().notNull(),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull(),
    unitPriceBani: bani("unit_price_bani").notNull(),
    netBani: bani("net_bani").notNull(),
    /** Null only on a draft whose rule is missing (NO_VAT_RULE blocks approval). */
    vatRuleId: uuid("vat_rule_id").references(() => vatRule.id),
    vatTreatment: text("vat_treatment"),
    vatRateBp: integer("vat_rate_bp").notNull(),
    vatBani: bani("vat_bani").notNull(),
    totalBani: bani("total_bani").notNull(),
    calculation: jsonb().notNull(),
  },
  (t) => [
    unique("statement_line_no_uq").on(t.statementVersionId, t.lineNo),
    check(
      "statement_line_kind_ck",
      sql`${t.kind} IN ('service_fee','spare_part','manual','project_work')`,
    ),
    check(
      "statement_line_source_ck",
      sql`(${t.sourceType} IN ('contract_unit','spare_part_charge','manual_charge','contract_milestone') AND ${t.sourceId} IS NOT NULL)
        OR (${t.sourceType} IS NULL AND ${t.sourceId} IS NULL)`,
    ),
    check(
      "statement_line_manual_ck",
      sql`${t.kind} <> 'manual' OR (${t.elevatorId} IS NOT NULL AND ${t.sourceType} = 'manual_charge')`,
    ),
    check(
      "statement_line_part_ck",
      sql`${t.kind} <> 'spare_part' OR ${t.sourceType} = 'spare_part_charge'`,
    ),
    check(
      "statement_line_project_work_ck",
      sql`${t.kind} <> 'project_work' OR ${t.sourceType} = 'contract_milestone'`,
    ),
    check(
      "statement_line_fee_ck",
      sql`${t.kind} <> 'service_fee' OR (${t.elevatorId} IS NOT NULL AND ${t.sourceType} = 'contract_unit')`,
    ),
    check(
      "statement_line_amounts_ck",
      sql`${t.lineNo} >= 1 AND ${t.quantity} > 0 AND ${t.unitPriceBani} >= 0 AND ${t.netBani} >= 0
        AND ${t.vatBani} >= 0 AND ${t.totalBani} = ${t.netBani} + ${t.vatBani}`,
    ),
    check(
      "statement_line_vat_ck",
      sql`(${t.vatRuleId} IS NULL) = (${t.vatTreatment} IS NULL)
        AND (${t.vatTreatment} IS NULL OR ${t.vatTreatment} IN ('standard','reduced','zero','exempt'))
        AND ${t.vatRateBp} BETWEEN 0 AND 10000`,
    ),
    index("statement_line_source_idx").on(t.sourceType, t.sourceId),
    index("statement_line_elevator_idx")
      .on(t.elevatorId)
      .where(sql`${t.elevatorId} IS NOT NULL`),
    index("statement_line_vat_rule_idx").on(t.vatRuleId),
    index("statement_line_building_idx")
      .on(t.buildingId)
      .where(sql`${t.buildingId} IS NOT NULL`),
  ],
);

/**
 * One e-Factura invoice per client and month (ADR-049), versioned like
 * statements: it covers live statement versions (invoice_statement) and
 * holds its grouped lines. Built at approval (M2 phase 8).
 */
export const invoice = billingSchema.table(
  "invoice",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id").notNull(),
    periodMonth: date("period_month", { mode: "string" })
      .notNull()
      .references(() => billingPeriod.month),
    versionNo: integer("version_no").notNull(),
    status: text().notNull().default("draft"),
    supersedesId: uuid("supersedes_id"),
    supplierReference: text("supplier_reference"),
    netBani: bani("net_bani").notNull(),
    vatBani: bani("vat_bani").notNull(),
    totalBani: bani("total_bani").notNull(),
    /** As on statement (M8): a milestone invoice stands alone, outside the client's month invoice. */
    source: text().notNull().default("period"),
    milestoneId: uuid("milestone_id"),
    ...audited,
  },
  (t) => [
    uniqueIndex("invoice_client_month_version_uq")
      .on(t.clientId, t.periodMonth, t.versionNo)
      .where(sql`${t.source} = 'period'`),
    uniqueIndex("invoice_milestone_version_uq")
      .on(t.milestoneId, t.versionNo)
      .where(sql`${t.source} = 'milestone'`),
    check("invoice_source_ck", sql`${t.source} IN ('period','milestone')`),
    check(
      "invoice_milestone_ck",
      sql`(${t.source} = 'milestone') = (${t.milestoneId} IS NOT NULL)`,
    ),
    uniqueIndex("one_draft_invoice_per_milestone")
      .on(t.milestoneId)
      .where(sql`${t.source} = 'milestone' AND ${t.status} = 'draft'`),
    uniqueIndex("one_live_invoice_per_milestone")
      .on(t.milestoneId)
      .where(sql.raw(`source = 'milestone' AND status IN ${LIVE}`)),
    check("invoice_version_no_ck", sql`${t.versionNo} >= 1`),
    check("invoice_status_ck", sql.raw(`status IN (${statusList})`)),
    check(
      "invoice_money_ck",
      sql`${t.netBani} >= 0 AND ${t.vatBani} >= 0 AND ${t.totalBani} = ${t.netBani} + ${t.vatBani}`,
    ),
    uniqueIndex("one_draft_invoice_per_client_month")
      .on(t.clientId, t.periodMonth)
      .where(sql`${t.source} = 'period' AND ${t.status} = 'draft'`),
    index("invoice_supersedes_idx")
      .on(t.supersedesId)
      .where(sql`${t.supersedesId} IS NOT NULL`),
    uniqueIndex("one_live_invoice_per_client_month")
      .on(t.clientId, t.periodMonth)
      .where(sql.raw(`source = 'period' AND status IN ${LIVE}`)),
    index("invoice_period_idx").on(t.periodMonth),
  ],
);

export const invoiceStatement = billingSchema.table(
  "invoice_statement",
  {
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoice.id),
    statementVersionId: uuid("statement_version_id")
      .notNull()
      .references(() => statementVersion.id),
  },
  (t) => [
    primaryKey({ columns: [t.invoiceId, t.statementVersionId] }),
    index("invoice_statement_version_idx").on(t.statementVersionId),
  ],
);

export const invoiceLine = billingSchema.table(
  "invoice_line",
  {
    id: uuid().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoice.id),
    lineNo: smallint("line_no").notNull(),
    kind: text().notNull(),
    description: text().notNull(),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull(),
    unitPriceBani: bani("unit_price_bani").notNull(),
    netBani: bani("net_bani").notNull(),
    vatRuleId: uuid("vat_rule_id")
      .notNull()
      .references(() => vatRule.id),
    vatTreatment: text("vat_treatment").notNull(),
    vatRateBp: integer("vat_rate_bp").notNull(),
    vatBani: bani("vat_bani").notNull(),
    totalBani: bani("total_bani").notNull(),
  },
  (t) => [
    unique("invoice_line_no_uq").on(t.invoiceId, t.lineNo),
    check(
      "invoice_line_kind_ck",
      sql`${t.kind} IN ('service_fee','spare_part','manual','project_work')`,
    ),
    check(
      "invoice_line_vat_ck",
      sql`${t.vatTreatment} IN ('standard','reduced','zero','exempt') AND ${t.vatRateBp} BETWEEN 0 AND 10000`,
    ),
    check(
      "invoice_line_amounts_ck",
      sql`${t.lineNo} >= 1 AND ${t.quantity} > 0 AND ${t.netBani} > 0 AND ${t.vatBani} >= 0
        AND ${t.totalBani} = ${t.netBani} + ${t.vatBani}`,
    ),
    index("invoice_line_vat_rule_idx").on(t.vatRuleId),
  ],
);

/**
 * A line the accountant adds by hand to one contract's month, with a reason
 * (M2 phase 9, `billing.statement.manual_line`). An input of the engine like
 * a part, so regeneration keeps it and the inputs hash covers it. Removed
 * charges stay, with who removed them and why.
 */
export const manualCharge = billingSchema.table(
  "manual_charge",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id").notNull(),
    periodMonth: date("period_month", { mode: "string" }).notNull(),
    elevatorId: uuid("elevator_id").notNull(),
    description: text().notNull(),
    quantity: numeric({ precision: 12, scale: 3 }).notNull(),
    unit: text().notNull(),
    unitPriceBani: bani("unit_price_bani").notNull(),
    reason: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by"),
    removeReason: text("remove_reason"),
  },
  (t) => [
    check("manual_charge_month_ck", sql`extract(day FROM ${t.periodMonth}) = 1`),
    check(
      "manual_charge_text_ck",
      sql`length(${t.description}) BETWEEN 3 AND 300 AND length(${t.unit}) BETWEEN 1 AND 20
        AND length(${t.reason}) BETWEEN 5 AND 500`,
    ),
    check("manual_charge_amount_ck", sql`${t.quantity} > 0 AND ${t.unitPriceBani} >= 0`),
    check(
      "manual_charge_removed_ck",
      sql`(${t.removedAt} IS NULL) = (${t.removedBy} IS NULL)
        AND (${t.removedAt} IS NULL) = (${t.removeReason} IS NULL)`,
    ),
    index("manual_charge_contract_month_idx")
      .on(t.contractId, t.periodMonth)
      .where(sql`${t.removedAt} IS NULL`),
  ],
);

/**
 * The net amount set by hand for one elevator's fee line in one month
 * (ADR-104): an engine input like `manual_charge`, so generation keeps it.
 * Written once; changing it removes the row and adds a new one.
 */
export const feeOverride = billingSchema.table(
  "fee_override",
  {
    id: uuid().primaryKey(),
    contractId: uuid("contract_id").notNull(),
    contractUnitId: uuid("contract_unit_id").notNull(),
    periodMonth: date("period_month", { mode: "string" }).notNull(),
    amountBani: bani("amount_bani").notNull(),
    reason: text().notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by"),
    removeReason: text("remove_reason"),
  },
  (t) => [
    check("fee_override_month_ck", sql`extract(day FROM ${t.periodMonth}) = 1`),
    check("fee_override_amount_ck", sql`${t.amountBani} >= 0`),
    check("fee_override_reason_ck", sql`length(${t.reason}) BETWEEN 5 AND 500`),
    check(
      "fee_override_removed_ck",
      sql`(${t.removedAt} IS NULL) = (${t.removedBy} IS NULL)
        AND (${t.removedAt} IS NULL) = (${t.removeReason} IS NULL)`,
    ),
    uniqueIndex("fee_override_active_uq")
      .on(t.contractUnitId, t.periodMonth)
      .where(sql`${t.removedAt} IS NULL`),
    index("fee_override_contract_month_idx")
      .on(t.contractId, t.periodMonth)
      .where(sql`${t.removedAt} IS NULL`),
  ],
);

/** Where a set of proposed edits of one act stands (ADR-114). */
export const ACT_EDIT_STATUSES = ["draft", "sent", "applied", "returned", "withdrawn"] as const;
export type ActEditStatus = (typeof ACT_EDIT_STATUSES)[number];

/**
 * Edits of one draft act that wait for the Head of Servicing (ADR-114). The
 * register, servicing and the act stay as they are until the set is applied.
 * `edits` is an array parsed by `actEditsSchema` (act-edits.ts) on every read
 * and write; money inside is text. A decided set never changes (trigger).
 */
export const actEditSet = billingSchema.table(
  "act_edit_set",
  {
    id: uuid().primaryKey(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => statement.id),
    status: text().$type<ActEditStatus>().notNull().default("draft"),
    edits: jsonb().notNull(),
    comment: text(),
    /** The act before the edits and with them, as last computed. */
    beforeNetBani: bani("before_net_bani").notNull(),
    beforeTotalBani: bani("before_total_bani").notNull(),
    netBani: bani("net_bani").notNull(),
    totalBani: bani("total_bani").notNull(),
    version: integer().notNull().default(1),
    createdBy: uuid("created_by").notNull(),
    /** Everyone who changed the edits: none of them approves them. */
    editors: uuid().array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    sentBy: uuid("sent_by"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
  },
  (t) => [
    check(
      "act_edit_set_status_ck",
      sql`${t.status} IN ('draft','sent','applied','returned','withdrawn')`,
    ),
    check(
      "act_edit_set_edits_ck",
      sql`jsonb_typeof(${t.edits}) = 'array' AND jsonb_array_length(${t.edits}) BETWEEN 1 AND 500`,
    ),
    check("act_edit_set_sent_ck", sql`(${t.sentAt} IS NULL) = (${t.sentBy} IS NULL)`),
    check(
      "act_edit_set_sent_status_ck",
      sql`(${t.status} = 'draft' AND ${t.sentAt} IS NULL)
        OR (${t.status} IN ('sent','applied','returned') AND ${t.sentAt} IS NOT NULL)
        OR ${t.status} = 'withdrawn'`,
    ),
    check(
      "act_edit_set_decided_ck",
      sql`(${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)
        AND (${t.decidedAt} IS NOT NULL) = (${t.status} IN ('applied','returned','withdrawn'))`,
    ),
    check(
      "act_edit_set_note_ck",
      sql`${t.status} <> 'returned' OR coalesce(length(${t.decisionNote}), 0) BETWEEN 3 AND 500`,
    ),
    uniqueIndex("act_edit_set_open_uq")
      .on(t.statementId)
      .where(sql`${t.status} IN ('draft','sent')`),
    index("act_edit_set_statement_idx").on(t.statementId, t.createdAt),
    index("act_edit_set_sent_idx")
      .on(t.sentAt)
      .where(sql`${t.status} = 'sent'`),
  ],
);

/** Accounting's "checked" tick on a draft; it counts while the draft keeps these inputs (ADR-114). */
export const actCheck = billingSchema.table("act_check", {
  statementId: uuid("statement_id")
    .primaryKey()
    .references(() => statement.id),
  inputsHash: text("inputs_hash").notNull(),
  checkedBy: uuid("checked_by").notNull(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
});

export const EFACTURA_STATES = [
  "queued",
  "in_flight",
  "unknown",
  "draft_created",
  "signed",
  "rejected",
  "failed",
] as const;
export type EFacturaState = (typeof EFACTURA_STATES)[number];

/**
 * One e-Factura upload per invoice version (M2 phase 10, ADR-054). The
 * worker claims due rows (`in_flight`), and a row whose attempt ended
 * without an answer is `unknown`: before it is posted again the worker
 * searches e-Factura for our invoice id, so a timeout never makes a second
 * draft. `draft_created` rows are polled until signed or rejected. Series and
 * number are set once; nothing is deleted.
 */
export const efacturaSubmission = billingSchema.table(
  "efactura_submission",
  {
    id: uuid().primaryKey(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoice.id),
    gateway: text().notNull(),
    state: text().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    /** When a post last left for e-Factura; none is sent again within the grace period. */
    lastPostAt: timestamp("last_post_at", { withTimezone: true }),
    /** A post went out without a definite answer: a draft may exist, so no manual export. */
    postedUnconfirmed: boolean("posted_unconfirmed").notNull().default(false),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    seria: text(),
    number: text(),
    efacturaStatus: smallint("efactura_status"),
    lastError: text("last_error"),
    requestedBy: uuid("requested_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("efactura_submission_invoice_uq").on(t.invoiceId),
    check("efactura_submission_gateway_ck", sql`${t.gateway} IN ('soap','fake')`),
    check(
      "efactura_submission_state_ck",
      sql.raw(`state IN (${EFACTURA_STATES.map((s) => `'${s}'`).join(",")})`),
    ),
    check("efactura_submission_attempts_ck", sql`${t.attempts} >= 0`),
    check(
      "efactura_submission_ref_ck",
      sql`(${t.seria} IS NULL) = (${t.number} IS NULL)
        AND (${t.seria} IS NULL OR (length(${t.seria}) BETWEEN 1 AND 20 AND length(${t.number}) BETWEEN 1 AND 30))`,
    ),
    check(
      "efactura_submission_found_ck",
      sql`${t.state} NOT IN ('draft_created','signed','rejected') OR ${t.seria} IS NOT NULL`,
    ),
    check(
      "efactura_submission_error_ck",
      sql`${t.lastError} IS NULL OR length(${t.lastError}) BETWEEN 1 AND 500`,
    ),
    index("efactura_submission_due_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.state} IN ('queued','in_flight','unknown','draft_created')`),
  ],
);

export const PAYMENT_METHODS = ["bank_transfer", "cash", "offset", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Money received from a client (M2 phase 11, ADR-055). Never deleted or
 * edited: a mistake is voided with a reason, which reverses its allocations.
 * `client_id` null and `bank_transaction_id` are for bank import (M3).
 */
/**
 * What a receivable or a payment is for (CRM revision 1, remarks 9 and 10,
 * ADR-074): one list the Accountant and Admin manage. The five seeded types
 * keep a `code` (their names are translated); types added later have none.
 * Never deleted, only archived.
 */
export const receivableType = billingSchema.table(
  "receivable_type",
  {
    id: uuid().primaryKey(),
    code: text().unique("receivable_type_code_uq"),
    name: text().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null on the five types the migration seeds. */
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    check("receivable_type_name_ck", sql`length(${t.name}) BETWEEN 1 AND 80`),
    check("receivable_type_code_ck", sql`${t.code} IS NULL OR ${t.code} ~ '^[a-z_]{2,40}$'`),
    uniqueIndex("receivable_type_name_uq").on(sql`lower(${t.name})`),
  ],
);

/**
 * Money a client owes that no statement bills (CRM revision 1, remark 9): an
 * office rent, an installation instalment agreed outside the platform.
 * Payments are applied to it as to a statement; `paid_bani` is the sum of
 * its active allocations (trigger, 0076). Voided, never deleted.
 */
export const manualReceivable = billingSchema.table(
  "manual_receivable",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id").notNull(),
    typeId: uuid("type_id")
      .notNull()
      .references(() => receivableType.id),
    description: text().notNull(),
    amountBani: bani("amount_bani").notNull(),
    paidBani: bani("paid_bani")
      .notNull()
      .default(sql`0`),
    issueDate: date("issue_date", { mode: "string" }).notNull(),
    dueDate: date("due_date", { mode: "string" }).notNull(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    ...audited,
  },
  (t) => [
    unique("manual_receivable_id_client_uq").on(t.id, t.clientId),
    check("manual_receivable_amount_ck", sql`${t.amountBani} > 0`),
    check("manual_receivable_paid_ck", sql`${t.paidBani} >= 0`),
    check("manual_receivable_dates_ck", sql`${t.dueDate} >= ${t.issueDate}`),
    check("manual_receivable_description_ck", sql`length(${t.description}) BETWEEN 1 AND 500`),
    check(
      "manual_receivable_void_ck",
      sql`(${t.voidedAt} IS NULL) = (${t.voidedBy} IS NULL)
        AND (${t.voidedAt} IS NULL) = (${t.voidReason} IS NULL)`,
    ),
    index("manual_receivable_client_idx").on(t.clientId, t.dueDate),
    index("manual_receivable_issue_idx").on(t.issueDate),
  ],
);

/**
 * A renegotiated due date (CRM revision 2 PR H, ADR-085): asked for on an
 * unpaid statement or receivable, approved or rejected once. The aging and
 * every "overdue" use the newest approved one; the item keeps its own date.
 */
export const DEFERRAL_STATUSES = ["requested", "approved", "rejected"] as const;
export type DeferralStatus = (typeof DEFERRAL_STATUSES)[number];

/** Who an amount is owed for, from its type (billing.v_item, ADR-085). */
export const DEPARTMENTS = ["servicing", "projects", "installation", "other"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const dueDeferral = billingSchema.table(
  "due_deferral",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id").notNull(),
    statementId: uuid("statement_id").references(() => statement.id),
    receivableId: uuid("receivable_id").references(() => manualReceivable.id),
    fromDue: date("from_due", { mode: "string" }).notNull(),
    toDue: date("to_due", { mode: "string" }).notNull(),
    reason: text().notNull(),
    /** The client's request (a letter or a scan), a billing file. */
    fileId: uuid("file_id"),
    status: text().$type<DeferralStatus>().notNull().default("requested"),
    requestedBy: uuid("requested_by").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    version: integer().notNull().default(1),
  },
  (t) => [
    check("due_deferral_item_ck", sql`(${t.statementId} IS NULL) <> (${t.receivableId} IS NULL)`),
    check("due_deferral_dates_ck", sql`${t.toDue} > ${t.fromDue}`),
    check("due_deferral_reason_ck", sql`length(${t.reason}) BETWEEN 1 AND 1000`),
    check(
      "due_deferral_note_ck",
      sql`${t.decisionNote} IS NULL OR length(${t.decisionNote}) <= 1000`,
    ),
    check("due_deferral_status_ck", sql`${t.status} IN ('requested','approved','rejected')`),
    check(
      "due_deferral_decided_ck",
      sql`(${t.status} = 'requested') = (${t.decidedAt} IS NULL)
        AND (${t.decidedAt} IS NULL) = (${t.decidedBy} IS NULL)`,
    ),
    // One open request per item at a time.
    uniqueIndex("due_deferral_statement_open_uq")
      .on(t.statementId)
      .where(sql`${t.status} = 'requested' AND ${t.statementId} IS NOT NULL`),
    uniqueIndex("due_deferral_receivable_open_uq")
      .on(t.receivableId)
      .where(sql`${t.status} = 'requested' AND ${t.receivableId} IS NOT NULL`),
    index("due_deferral_statement_idx").on(t.statementId, t.status),
    index("due_deferral_receivable_idx").on(t.receivableId, t.status),
    index("due_deferral_client_idx").on(t.clientId, t.requestedAt),
  ],
);

export const payment = billingSchema.table(
  "payment",
  {
    id: uuid().primaryKey(),
    clientId: uuid("client_id"),
    receivedOn: date("received_on", { mode: "string" }).notNull(),
    amountBani: bani("amount_bani").notNull(),
    currency: char({ length: 3 }).notNull().default("MDL"),
    method: text().notNull(),
    reference: text(),
    source: text().notNull().default("manual"),
    bankTransactionId: uuid("bank_transaction_id"),
    recordedBy: uuid("recorded_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    /** What the payment is against (CRM revision 1, remark 10); null when not said. */
    receivableTypeId: uuid("receivable_type_id").references(() => receivableType.id),
  },
  (t) => [
    unique("payment_id_client_uq").on(t.id, t.clientId),
    check("payment_amount_ck", sql`${t.amountBani} > 0`),
    check("payment_currency_ck", sql`${t.currency} = 'MDL'`),
    check(
      "payment_method_ck",
      sql.raw(`method IN (${PAYMENT_METHODS.map((m) => `'${m}'`).join(",")})`),
    ),
    check("payment_source_ck", sql`${t.source} IN ('manual','bank_feed')`),
    check("payment_bank_ck", sql`${t.source} <> 'bank_feed' OR ${t.bankTransactionId} IS NOT NULL`),
    check(
      "payment_reference_ck",
      sql`${t.reference} IS NULL OR length(${t.reference}) BETWEEN 1 AND 300`,
    ),
    check(
      "payment_void_ck",
      sql`(${t.voidedAt} IS NULL) = (${t.voidedBy} IS NULL)
        AND (${t.voidedAt} IS NULL) = (${t.voidReason} IS NULL)
        AND (${t.voidReason} IS NULL OR length(${t.voidReason}) BETWEEN 5 AND 500)`,
    ),
    index("payment_client_idx").on(t.clientId, t.receivedOn.desc()),
    index("payment_received_idx").on(t.receivedOn.desc()),
    // One live payment per bank line; a voided wrong match frees the line (0032, ADR-057).
    uniqueIndex("payment_bank_tx_active_uq")
      .on(t.bankTransactionId)
      .where(sql`${t.voidedAt} IS NULL`),
    index("payment_unidentified_idx")
      .on(t.receivedOn)
      .where(sql`${t.clientId} IS NULL AND ${t.voidedAt} IS NULL`),
  ],
);

/**
 * Part of a payment applied to a statement of the same client (composite
 * FKs in the hand-written part of 0028). Reversed, never deleted; the
 * statement's `paid_bani` is kept by a trigger.
 */
export const paymentAllocation = billingSchema.table(
  "payment_allocation",
  {
    id: uuid().primaryKey(),
    paymentId: uuid("payment_id").notNull(),
    /** An approved statement, or (CRM revision 1) a receivable added by hand: exactly one. */
    statementId: uuid("statement_id"),
    receivableId: uuid("receivable_id"),
    clientId: uuid("client_id").notNull(),
    amountBani: bani("amount_bani").notNull(),
    allocatedBy: uuid("allocated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversedBy: uuid("reversed_by"),
  },
  (t) => [
    check("payment_allocation_amount_ck", sql`${t.amountBani} > 0`),
    check(
      "payment_allocation_target_ck",
      sql`(${t.statementId} IS NULL) <> (${t.receivableId} IS NULL)`,
    ),
    index("allocation_receivable_idx")
      .on(t.receivableId)
      .where(sql`${t.receivableId} IS NOT NULL AND ${t.reversedAt} IS NULL`),
    check(
      "payment_allocation_reversed_ck",
      sql`(${t.reversedAt} IS NULL) = (${t.reversedBy} IS NULL)`,
    ),
    index("allocation_statement_idx")
      .on(t.statementId)
      .where(sql`${t.reversedAt} IS NULL`),
    index("allocation_payment_idx").on(t.paymentId),
  ],
);
