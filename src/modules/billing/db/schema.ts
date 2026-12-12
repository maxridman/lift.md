import { sql } from "drizzle-orm";
import {
  check,
  date,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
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
    check("vat_rule_line_kind_ck", sql`${t.lineKind} IN ('service_fee','spare_part','manual')`),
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
