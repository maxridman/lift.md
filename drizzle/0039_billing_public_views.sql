-- M7 phase 1 (ADR-060): billing's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
CREATE OR REPLACE VIEW billing.v_public_receivable AS
SELECT s.id AS statement_id, s.client_id, s.contract_id, s.period_month, s.due_date,
       s.total_bani, s.paid_bani,
       greatest(s.total_bani - s.paid_bani, 0)::bigint AS outstanding_bani,
       greatest(s.paid_bani - s.total_bani, 0)::bigint AS overpaid_bani,
       s.payment_status
  FROM billing.statement s
 WHERE s.live_version_id IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW billing.v_public_client_credit AS
SELECT p.client_id, sum(p.amount_bani - coalesce(a.allocated, 0))::bigint AS unallocated_bani
  FROM billing.payment p
  LEFT JOIN (SELECT payment_id, sum(amount_bani) AS allocated
               FROM billing.payment_allocation WHERE reversed_at IS NULL
              GROUP BY payment_id) a ON a.payment_id = p.id
 WHERE p.voided_at IS NULL AND p.client_id IS NOT NULL
 GROUP BY p.client_id;
--> statement-breakpoint
CREATE OR REPLACE VIEW billing.v_public_period AS
SELECT month, status, closed_at, reopen_count FROM billing.billing_period;
--> statement-breakpoint
-- One row per statement with its latest version's status (drafts included).
CREATE OR REPLACE VIEW billing.v_public_statement_state AS
SELECT s.id AS statement_id, s.period_month, v.status AS version_status,
       s.inputs_stale, s.needs_regeneration
  FROM billing.statement s
  JOIN LATERAL (SELECT sv.status FROM billing.statement_version sv
                 WHERE sv.statement_id = s.id ORDER BY sv.version_no DESC LIMIT 1) v ON true;
--> statement-breakpoint
CREATE OR REPLACE VIEW billing.v_public_efactura_problem AS
SELECT state, count(*)::int AS n
  FROM billing.efactura_submission
 WHERE state IN ('failed', 'rejected', 'unknown')
 GROUP BY state;
--> statement-breakpoint
CREATE OR REPLACE VIEW billing.v_public_vat_rule AS
SELECT building_type, line_kind, treatment, rate_bp,
       lower(effective) AS valid_from, upper(effective) AS valid_until
  FROM billing.vat_rule;
--> statement-breakpoint
GRANT USAGE ON SCHEMA billing TO lift_readonly;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_receivable FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_receivable TO lift_app;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_client_credit FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_client_credit TO lift_app;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_period FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_period TO lift_app, lift_readonly;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_statement_state FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_statement_state TO lift_app;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_efactura_problem FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_efactura_problem TO lift_app, lift_readonly;
--> statement-breakpoint
REVOKE ALL ON billing.v_public_vat_rule FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON billing.v_public_vat_rule TO lift_app, lift_readonly;
