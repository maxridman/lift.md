-- M7 phase 1 (ADR-060): servicing's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
-- until_day is exclusive; null while the stop is open.
CREATE OR REPLACE VIEW servicing.v_public_idle_period AS
SELECT id, elevator_id, lower(period) AS from_day, upper(period) AS until_day, status, affects_fee
  FROM servicing.idle_period
 WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW servicing.v_public_open_item AS
SELECT 'idle_reported'::text AS kind, count(*)::int AS n
  FROM servicing.idle_period WHERE status = 'reported' AND deleted_at IS NULL
UNION ALL
SELECT 'part_requested'::text, count(*)::int
  FROM servicing.spare_part_charge WHERE status = 'requested' AND deleted_at IS NULL;
--> statement-breakpoint
GRANT USAGE ON SCHEMA servicing TO lift_readonly;
--> statement-breakpoint
REVOKE ALL ON servicing.v_public_idle_period FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON servicing.v_public_idle_period TO lift_app;
--> statement-breakpoint
REVOKE ALL ON servicing.v_public_open_item FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON servicing.v_public_open_item TO lift_app, lift_readonly;
