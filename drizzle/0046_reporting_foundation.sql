CREATE SCHEMA "reporting";
--> statement-breakpoint
CREATE TABLE "reporting"."refresh_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"trigger" text NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"duration_ms" integer NOT NULL,
	"error_code" text,
	CONSTRAINT "refresh_run_trigger_ck" CHECK ("trigger" IN ('nightly','period_closed','period_reopened','manual')),
	CONSTRAINT "refresh_run_status_ck" CHECK (status IN ('ok','failed')),
	CONSTRAINT "refresh_run_error_ck" CHECK (("reporting"."refresh_run"."status" = 'failed') = ("reporting"."refresh_run"."error_code" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "refresh_run_started_idx" ON "reporting"."refresh_run" USING btree ("started_at");--> statement-breakpoint
-- M7 phase 2 (ADR-060), hand-written below. Materialized views read only other
-- modules' published v_public_* views (pnpm sql:check). They are created
-- WITH NO DATA and filled by the first refresh. Each has a UNIQUE index over
-- all its rows, which REFRESH ... CONCURRENTLY needs. Months are Chisinau
-- calendar months; "today" is the Chisinau date at refresh time.
CREATE MATERIALIZED VIEW reporting.mv_receivable_by_client_due AS
SELECT client_id, due_date, count(*)::int AS statements,
       sum(outstanding_bani)::bigint AS outstanding_bani,
       sum(overpaid_bani)::bigint AS overpaid_bani
  FROM billing.v_public_receivable
 WHERE due_date IS NOT NULL
 GROUP BY client_id, due_date
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_receivable_by_client_due_uq ON reporting.mv_receivable_by_client_due (client_id, due_date);
--> statement-breakpoint
-- What we owe clients: overpaid statements plus payments not allocated.
CREATE MATERIALIZED VIEW reporting.mv_client_credit AS
SELECT x.client_id, sum(x.credit_bani)::bigint AS credit_bani
  FROM (SELECT client_id, overpaid_bani AS credit_bani FROM billing.v_public_receivable
         UNION ALL
        SELECT client_id, unallocated_bani FROM billing.v_public_client_credit) x
 GROUP BY x.client_id
HAVING sum(x.credit_bani) > 0
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_client_credit_uq ON reporting.mv_client_credit (client_id);
--> statement-breakpoint
-- Per service month: statements by their latest version's status (the buckets
-- add up to statements; a correction draft on an approved statement counts as
-- draft), and billed and paid from the live (approved) versions.
CREATE MATERIALIZED VIEW reporting.mv_billing_month AS
SELECT s.period_month,
       count(*)::int AS statements,
       count(*) FILTER (WHERE s.version_status = 'draft')::int AS draft_n,
       count(*) FILTER (WHERE s.version_status = 'approved')::int AS approved_n,
       count(*) FILTER (WHERE s.version_status IN ('uploaded', 'exported'))::int AS uploaded_n,
       count(*) FILTER (WHERE s.version_status IN ('signed', 'delivered'))::int AS signed_n,
       count(*) FILTER (WHERE s.version_status IN ('rejected', 'superseded', 'cancelled'))::int AS other_n,
       count(*) FILTER (WHERE s.inputs_stale OR s.needs_regeneration)::int AS stale_n,
       coalesce(sum(r.total_bani), 0)::bigint AS billed_bani,
       coalesce(sum(least(r.paid_bani, r.total_bani)), 0)::bigint AS collected_bani
  FROM billing.v_public_statement_state s
  LEFT JOIN billing.v_public_receivable r ON r.statement_id = s.statement_id
 WHERE s.period_month >= (date_trunc('month', (now() AT TIME ZONE 'Europe/Chisinau')) - interval '23 months')::date
 GROUP BY s.period_month
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_billing_month_uq ON reporting.mv_billing_month (period_month);
--> statement-breakpoint
-- Confirmed stop days per calendar month over the last 12 months, counted up
-- to today (open stops and stops recorded ahead never count future days).
CREATE MATERIALIZED VIEW reporting.mv_idle_by_month AS
WITH today AS (SELECT (now() AT TIME ZONE 'Europe/Chisinau')::date AS d),
months AS (
  SELECT generate_series(date_trunc('month', t.d::timestamp) - interval '11 months',
                         date_trunc('month', t.d::timestamp), interval '1 month')::date AS month
    FROM today t
), overlap AS (
  SELECT m.month, i.elevator_id,
         greatest(0, least(coalesce(i.until_day, t.d + 1), t.d + 1, (m.month + interval '1 month')::date)
                     - greatest(i.from_day, m.month)) AS days
    FROM months m CROSS JOIN today t
    JOIN servicing.v_public_idle_period i
      ON i.status = 'confirmed' AND i.from_day < (m.month + interval '1 month')::date
     AND coalesce(i.until_day, t.d + 1) > m.month
)
SELECT m.month, coalesce(sum(o.days), 0)::int AS idle_days,
       count(DISTINCT o.elevator_id) FILTER (WHERE o.days > 0)::int AS elevators
  FROM months m LEFT JOIN overlap o ON o.month = m.month
 GROUP BY m.month
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_idle_by_month_uq ON reporting.mv_idle_by_month (month);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_project_stage AS
SELECT current_stage AS stage, status, count(*)::int AS n
  FROM projects.v_public_project
 WHERE status IN ('active', 'on_hold')
 GROUP BY current_stage, status
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_project_stage_uq ON reporting.mv_project_stage (stage, status);
--> statement-breakpoint
-- Supplier orders placed and not fully received (no amounts exist before M8).
CREATE MATERIALIZED VIEW reporting.mv_open_supplier_order AS
SELECT id AS request_id, supplier_id, supplier_name, expected_on, ordered_at
  FROM procurement.v_public_request
 WHERE status IN ('ordered', 'partially_received')
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_open_supplier_order_uq ON reporting.mv_open_supplier_order (request_id);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_bank_month_category AS
-- category_key: the category code, or '~client_payment' for a line matched to
-- a client's payment, or '~none' (the '~' keys can't clash with codes).
SELECT date_trunc('month', booking_date::timestamp)::date AS month, direction,
       coalesce(category_code, CASE WHEN status = 'matched' THEN '~client_payment' ELSE '~none' END) AS category_key,
       count(*)::int AS n, sum(amount_bani)::bigint AS amount_bani
  FROM bank.v_public_transaction
 WHERE booking_date >= (date_trunc('month', (now() AT TIME ZONE 'Europe/Chisinau')) - interval '23 months')::date
 GROUP BY 1, 2, 3
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_bank_month_category_uq ON reporting.mv_bank_month_category (month, direction, category_key);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_sales_leads_by_day AS
SELECT (created_at AT TIME ZONE 'Europe/Chisinau')::date AS day, source, count(*)::int AS n
  FROM sales.v_public_opportunity
 WHERE created_at >= ((((now() AT TIME ZONE 'Europe/Chisinau')::date - 120)::timestamp) AT TIME ZONE 'Europe/Chisinau')
 GROUP BY 1, 2
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_sales_leads_by_day_uq ON reporting.mv_sales_leads_by_day (day, source);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_sales_pipeline AS
SELECT stage, count(*)::int AS n, coalesce(sum(estimated_bani), 0)::bigint AS estimated_bani
  FROM sales.v_public_opportunity
 WHERE stage IN ('lead', 'qualified', 'specification', 'offer')
 GROUP BY stage
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_sales_pipeline_uq ON reporting.mv_sales_pipeline (stage);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_milestone AS
SELECT id AS milestone_id, contract_id, contract_status, amount_bani, due_kind, due_stage, due_on, due_at
  FROM sales.v_public_milestone
 WHERE contract_status <> 'cancelled' AND statement_id IS NULL
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_milestone_uq ON reporting.mv_milestone (milestone_id);
--> statement-breakpoint
CREATE MATERIALIZED VIEW reporting.mv_fee_version AS
SELECT fee_version_id, contract_id, client_id, building_type, from_day, until_day, monthly_fee_bani
  FROM register.v_public_fee
WITH NO DATA;
--> statement-breakpoint
CREATE UNIQUE INDEX mv_fee_version_uq ON reporting.mv_fee_version (fee_version_id);
--> statement-breakpoint
-- The only way to refresh: the views are the migrating role's, and lift_app
-- may not REFRESH them itself. One refresh at a time (a second caller gets
-- skipped). The first fill is plain; later ones CONCURRENTLY, so readers are
-- never blocked. The caller sets the statement timeout (a function-level one
-- would not re-arm the running statement's timer). The worker writes
-- reporting.refresh_run from the result.
CREATE FUNCTION reporting.refresh_all() RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = ''
  SET lock_timeout = '5s'
AS $$
DECLARE
  v record;
  started timestamptz := clock_timestamp();
BEGIN
  IF NOT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('reporting.refresh_all')) THEN
    RETURN pg_catalog.jsonb_build_object('skipped', true);
  END IF;
  FOR v IN SELECT matviewname, ispopulated FROM pg_catalog.pg_matviews
            WHERE schemaname = 'reporting' ORDER BY matviewname LOOP
    IF v.ispopulated THEN
      EXECUTE pg_catalog.format('REFRESH MATERIALIZED VIEW CONCURRENTLY reporting.%I', v.matviewname);
    ELSE
      EXECUTE pg_catalog.format('REFRESH MATERIALIZED VIEW reporting.%I', v.matviewname);
    END IF;
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('skipped', false,
    'ms', (extract(epoch FROM clock_timestamp() - started) * 1000)::int);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION reporting.refresh_all() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION reporting.refresh_all() TO lift_app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA reporting TO lift_app, lift_readonly;
--> statement-breakpoint
-- The refresh log is append-only.
GRANT SELECT, INSERT ON reporting.refresh_run TO lift_app;
--> statement-breakpoint
-- lift_app reads every view, only behind a permission check in reporting;
-- lift_readonly (no permission model) only the ones that hold no per-client rows.
DO $$
DECLARE v record;
BEGIN
  FOR v IN SELECT matviewname FROM pg_catalog.pg_matviews WHERE schemaname = 'reporting' LOOP
    EXECUTE format('GRANT SELECT ON reporting.%I TO lift_app', v.matviewname);
  END LOOP;
END
$$;
--> statement-breakpoint
GRANT SELECT ON reporting.mv_billing_month, reporting.mv_idle_by_month, reporting.mv_project_stage,
  reporting.mv_bank_month_category, reporting.mv_sales_leads_by_day, reporting.mv_sales_pipeline
  TO lift_readonly;
--> statement-breakpoint
-- The first fill, so readers never meet an unpopulated view (the data is small).
SELECT reporting.refresh_all();
