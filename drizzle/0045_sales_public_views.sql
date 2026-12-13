-- M7 phase 1 (ADR-060): sales's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
CREATE OR REPLACE VIEW sales.v_public_opportunity AS
SELECT id, stage, source, estimated_bani, created_at, closed_at FROM sales.opportunity;
--> statement-breakpoint
CREATE OR REPLACE VIEW sales.v_public_offer_pending AS
SELECT count(*)::int AS n FROM sales.offer WHERE status = 'submitted';
--> statement-breakpoint
CREATE OR REPLACE VIEW sales.v_public_milestone AS
SELECT m.id, m.contract_id, c.status AS contract_status, m.amount_bani, m.due_kind, m.due_stage,
       m.due_on, m.due_at, m.statement_id
  FROM sales.contract_milestone m JOIN sales.sales_contract c ON c.id = m.contract_id;
--> statement-breakpoint
GRANT USAGE ON SCHEMA sales TO lift_readonly;
--> statement-breakpoint
REVOKE ALL ON sales.v_public_opportunity FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON sales.v_public_opportunity TO lift_app;
--> statement-breakpoint
REVOKE ALL ON sales.v_public_offer_pending FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON sales.v_public_offer_pending TO lift_app, lift_readonly;
--> statement-breakpoint
REVOKE ALL ON sales.v_public_milestone FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON sales.v_public_milestone TO lift_app;
