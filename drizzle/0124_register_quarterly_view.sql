-- ADR-113: which contracts get one statement of works per calendar quarter, for
-- the overview's forecast (a column contract like the other v_public_* views).
CREATE OR REPLACE VIEW register.v_public_quarterly AS
SELECT contract_id, lower(effective) AS from_day, upper(effective) AS until_day
  FROM register.contract_quarterly
 WHERE cancelled_at IS NULL;
--> statement-breakpoint
REVOKE ALL ON register.v_public_quarterly FROM lift_app;
--> statement-breakpoint
GRANT SELECT ON register.v_public_quarterly TO lift_app;
