import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M7 phase 1 (ADR-060): each module's v_public_* views are a column contract
 * that reporting builds on. A change here is a breaking change for reporting
 * and must follow expand/contract, so the exact columns and types are pinned.
 * Writes through the views are refused by grants (roles.test.ts).
 */
const CONTRACT: Record<string, string> = {
  "bank.v_public_transaction":
    "id uuid, booking_date date, direction text, amount_bani int8, status text, category_code text",
  "billing.v_public_client_credit": "client_id uuid, unallocated_bani int8",
  "billing.v_public_efactura_problem": "state text, n int4",
  "billing.v_public_period": "month date, status text, closed_at timestamptz, reopen_count int4",
  "billing.v_public_receivable":
    "statement_id uuid, client_id uuid, contract_id uuid, period_month date, due_date date, " +
    "total_bani int8, paid_bani int8, outstanding_bani int8, overpaid_bani int8, payment_status text, " +
    "receivable_id uuid, department text",
  "billing.v_public_statement_state":
    "statement_id uuid, period_month date, version_status text, inputs_stale bool, needs_regeneration bool",
  "billing.v_public_vat_rule":
    "building_type text, line_kind text, treatment text, rate_bp int4, valid_from date, valid_until date",
  "procurement.v_public_request":
    "id uuid, status text, supplier_id uuid, supplier_name text, expected_on date, " +
    "ordered_at timestamptz, origin_type text",
  "projects.v_public_open_task": "project_id uuid, stage text, due_on date",
  "projects.v_public_project": "id uuid, current_stage text, status text, created_at timestamptz",
  "register.v_public_client": "id uuid, name text, archived bool",
  "register.v_public_fee":
    "fee_version_id uuid, contract_id uuid, client_id uuid, building_type text, from_day date, " +
    "until_day date, monthly_fee_bani int8",
  "register.v_public_quarterly": "contract_id uuid, from_day date, until_day date",
  "sales.v_public_milestone":
    "id uuid, contract_id uuid, contract_status text, amount_bani int8, due_kind text, " +
    "due_stage text, due_on date, due_at timestamptz, statement_id uuid",
  "sales.v_public_offer_pending": "n int4",
  "sales.v_public_opportunity":
    "id uuid, stage text, source text, estimated_bani int8, created_at timestamptz, closed_at timestamptz",
  "servicing.v_public_idle_period":
    "id uuid, elevator_id uuid, from_day date, until_day date, status text, affects_fee bool",
  "servicing.v_public_open_item": "kind text, n int4",
};

/** Column names that would leak personal or bank data. */
const FORBIDDEN = /idno|iban|bic|phone|email|address|counterparty|purpose|prospect|contact/;

describeWithDb("published views (v_public_*)", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 2 });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("match their column contract exactly", async () => {
    const res = await db.execute<{ view: string; columns: string }>(sql`
      SELECT table_schema || '.' || table_name AS view,
             string_agg(column_name || ' ' || udt_name, ', ' ORDER BY ordinal_position) AS columns
        FROM information_schema.columns
       WHERE table_name LIKE 'v\\_public\\_%'
       GROUP BY 1 ORDER BY 1`);
    expect(Object.fromEntries(res.rows.map((r) => [r.view, r.columns]))).toEqual(CONTRACT);
  });

  it("can't be written by the app role, and the readonly role reads only views of counts", async () => {
    const res = await db.execute<{ object: string; app_write: boolean; readonly: boolean }>(sql`
      SELECT n.nspname || '.' || c.relname AS object,
             has_table_privilege('lift_app', c.oid, 'INSERT, UPDATE, DELETE') AS app_write,
             has_table_privilege('lift_readonly', c.oid, 'SELECT') AS readonly
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE (c.relkind = 'v' AND c.relname LIKE 'v\\_public\\_%')
          OR (c.relkind = 'm' AND n.nspname = 'reporting')
       ORDER BY 1`);
    expect(res.rows.filter((r) => r.app_write)).toEqual([]);
    expect(res.rows.filter((r) => r.readonly).map((r) => r.object)).toEqual([
      "billing.v_public_efactura_problem",
      "billing.v_public_period",
      "billing.v_public_vat_rule",
      "reporting.mv_bank_month_category",
      "reporting.mv_billing_month",
      "reporting.mv_idle_by_month",
      "reporting.mv_project_stage",
      "reporting.mv_sales_leads_by_day",
      "reporting.mv_sales_pipeline",
      "sales.v_public_offer_pending",
      "servicing.v_public_open_item",
    ]);
  });

  it("carry no personal or bank data", () => {
    const leaks = Object.entries(CONTRACT).flatMap(([view, columns]) =>
      columns
        .split(", ")
        .map((c) => c.split(" ")[0]!)
        .filter((name) => FORBIDDEN.test(name))
        .map((name) => `${view}.${name}`),
    );
    expect(leaks).toEqual([]);
  });
});
