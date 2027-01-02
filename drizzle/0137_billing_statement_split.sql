ALTER TABLE "billing"."statement" ADD COLUMN "split_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD CONSTRAINT "statement_split_ck" CHECK ("billing"."statement"."split_at" IS NULL OR ("billing"."statement"."source" = 'period' AND "billing"."statement"."building_id" IS NULL AND "billing"."statement"."number" IS NOT NULL AND "billing"."statement"."live_version_id" IS NULL AND "billing"."statement"."paid_bani" = 0));--> statement-breakpoint
-- An approved act keeps a live version, unless it was split by address; a split is final.
CREATE OR REPLACE FUNCTION billing.guard_statement_live() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.live_version_id IS NOT NULL AND NEW.live_version_id IS NULL AND NEW.split_at IS NULL THEN
    RAISE EXCEPTION 'an approved statement keeps a live version' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.split_at IS NOT NULL AND NEW.split_at IS DISTINCT FROM OLD.split_at THEN
    RAISE EXCEPTION 'a split statement stays split' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
DROP TRIGGER statement_live_kept ON billing.statement;--> statement-breakpoint
CREATE TRIGGER statement_live_kept BEFORE UPDATE OF live_version_id, split_at ON billing.statement
  FOR EACH ROW EXECUTE FUNCTION billing.guard_statement_live();--> statement-breakpoint
-- A split act is no statement of the month any more: the acts that replaced it are.
CREATE OR REPLACE VIEW billing.v_public_statement_state AS
SELECT s.id AS statement_id, s.period_month, v.status AS version_status,
       s.inputs_stale, s.needs_regeneration
  FROM billing.statement s
  JOIN LATERAL (SELECT sv.status FROM billing.statement_version sv
                 WHERE sv.statement_id = s.id AND sv.status <> 'cancelled'
                 ORDER BY sv.version_no DESC LIMIT 1) v ON true
 WHERE s.split_at IS NULL;
