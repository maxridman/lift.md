-- M7 phase 1 (ADR-060): register's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
CREATE OR REPLACE VIEW register.v_public_client AS
SELECT id, coalesce(short_name, legal_name) AS name, archived_at IS NOT NULL AS archived
  FROM register.client;
--> statement-breakpoint
-- Monthly fees of units on active servicing contracts, for the days the fee,
-- the unit's coverage and the contract all hold (until_day exclusive, null = open).
CREATE OR REPLACE VIEW register.v_public_fee AS
SELECT f.id AS fee_version_id, c.id AS contract_id, c.client_id, b.type::text AS building_type,
       lower(f.effective * u.coverage * c.validity) AS from_day,
       upper(f.effective * u.coverage * c.validity) AS until_day,
       f.monthly_fee_bani
  FROM register.fee_version f
  JOIN register.contract_unit u ON u.id = f.contract_unit_id
  JOIN register.contract c ON c.id = u.contract_id
  JOIN register.elevator e ON e.id = u.elevator_id
  JOIN register.building b ON b.id = e.building_id
 WHERE c.kind = 'servicing' AND c.status = 'active' AND u.cancelled_at IS NULL
   AND NOT isempty(f.effective * u.coverage * c.validity);
--> statement-breakpoint
REVOKE ALL ON register.v_public_client FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON register.v_public_client TO lift_app;
--> statement-breakpoint
REVOKE ALL ON register.v_public_fee FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON register.v_public_fee TO lift_app;
