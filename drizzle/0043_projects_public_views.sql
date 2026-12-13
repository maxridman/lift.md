-- M7 phase 1 (ADR-060): projects's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
CREATE OR REPLACE VIEW projects.v_public_project AS
SELECT id, current_stage, status, created_at FROM projects.project;
--> statement-breakpoint
CREATE OR REPLACE VIEW projects.v_public_open_task AS
SELECT t.project_id, t.stage, t.due_on
  FROM projects.task t JOIN projects.project p ON p.id = t.project_id
 WHERE t.status = 'open' AND p.status IN ('active', 'on_hold');
--> statement-breakpoint
REVOKE ALL ON projects.v_public_project FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON projects.v_public_project TO lift_app;
--> statement-breakpoint
REVOKE ALL ON projects.v_public_open_task FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON projects.v_public_open_task TO lift_app;
