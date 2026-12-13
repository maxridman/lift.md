-- M7 phase 1 (ADR-060): procurement's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE); lift_readonly may read them.
CREATE OR REPLACE VIEW procurement.v_public_request AS
SELECT r.id, r.status, r.supplier_id, s.name AS supplier_name, r.expected_on, r.ordered_at, r.origin_type
  FROM procurement.purchase_request r
  LEFT JOIN procurement.supplier s ON s.id = r.supplier_id;
--> statement-breakpoint
GRANT USAGE ON SCHEMA procurement TO lift_readonly;
--> statement-breakpoint
REVOKE ALL ON procurement.v_public_request FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON procurement.v_public_request TO lift_app, lift_readonly;
