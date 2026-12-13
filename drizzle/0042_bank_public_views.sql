-- M7 phase 1 (ADR-060): bank's published read-only views for reporting.
-- Each view is a column contract owned by this module: other modules (only
-- `reporting`) read these and never the tables behind them. No personal or
-- bank data (IDNO, IBAN, contacts, counterparties). Changes follow
-- expand/contract. lift_app gets SELECT only (the schema's default
-- privileges would also give INSERT and UPDATE) and reads them only behind a
-- permission check in reporting. lift_readonly (no permission model) may read
-- only the views that hold counts, never per-client or per-line rows.
-- category_code: the line's live category, if any (no counterparty or purpose).
CREATE OR REPLACE VIEW bank.v_public_transaction AS
SELECT t.id, t.booking_date, t.direction, t.amount_bani, t.status, c.code AS category_code
  FROM bank.bank_transaction t
  LEFT JOIN bank.transaction_match m
    ON m.bank_transaction_id = t.id AND m.kind = 'category' AND m.reversed_at IS NULL
  LEFT JOIN bank.expense_category c ON c.id = m.expense_category_id;
--> statement-breakpoint
REVOKE ALL ON bank.v_public_transaction FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON bank.v_public_transaction TO lift_app;
