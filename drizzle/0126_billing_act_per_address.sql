DROP INDEX "billing"."statement_contract_month_uq";--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD COLUMN "building_id" uuid;--> statement-breakpoint
-- Acts so far cover a whole contract. One whose version in force (else its draft, else the
-- newest) bills a single address is that address's act; the others keep no address.
UPDATE billing.statement s SET building_id = one.building_id
  FROM (SELECT v.statement_id, (array_agg(DISTINCT l.building_id))[1] AS building_id
          FROM (SELECT DISTINCT ON (sv.statement_id) sv.id, sv.statement_id
                  FROM billing.statement_version sv JOIN billing.statement st ON st.id = sv.statement_id
                 ORDER BY sv.statement_id,
                          -- also when e-Factura rejected it: its number and debt cover all its addresses
                          (sv.id IS NOT DISTINCT FROM st.live_version_id) DESC,
                          (sv.status = 'draft') DESC, sv.version_no DESC) v
          JOIN billing.statement_line l ON l.statement_version_id = v.id
         GROUP BY v.statement_id
        HAVING count(DISTINCT l.building_id) = 1 AND count(*) = count(l.building_id)) one
 WHERE one.statement_id = s.id AND s.source = 'period';--> statement-breakpoint
-- Drafts of several addresses, never issued: generating the month again splits them.
UPDATE billing.statement s SET needs_regeneration = true
  FROM billing.billing_period p
 WHERE p.month = s.period_month AND p.status <> 'closed'
   AND s.source = 'period' AND s.building_id IS NULL AND s.live_version_id IS NULL
   AND EXISTS (SELECT 1 FROM billing.statement_version v
                WHERE v.statement_id = s.id AND v.status = 'draft');--> statement-breakpoint
CREATE UNIQUE INDEX "statement_contract_month_uq" ON "billing"."statement" USING btree ("contract_id","period_month",coalesce("building_id", '00000000-0000-0000-0000-000000000000'::uuid)) WHERE "billing"."statement"."source" = 'period';--> statement-breakpoint
ALTER TABLE billing.statement
  ADD CONSTRAINT statement_building_fk FOREIGN KEY (building_id) REFERENCES register.building(id),
  ADD CONSTRAINT statement_building_source_ck CHECK (source = 'period' OR building_id IS NULL);--> statement-breakpoint
CREATE INDEX statement_building_idx ON billing.statement (building_id) WHERE building_id IS NOT NULL;--> statement-breakpoint
-- The address is part of what a statement is, like its contract and month.
CREATE OR REPLACE FUNCTION billing.guard_statement() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.contract_id <> OLD.contract_id OR NEW.client_id <> OLD.client_id
     OR NEW.building_id IS DISTINCT FROM OLD.building_id
     OR NEW.period_month <> OLD.period_month OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'statement identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD.number IS NOT NULL AND NEW.number IS DISTINCT FROM OLD.number) THEN
    RAISE EXCEPTION 'a statement number is assigned once' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.live_version_id IS NOT NULL AND NEW.live_version_id IS DISTINCT FROM OLD.live_version_id
     AND NOT EXISTS (SELECT 1 FROM billing.statement_version v WHERE v.id = NEW.live_version_id
                      AND v.status IN ('approved','uploaded','exported','signed','delivered')) THEN
    RAISE EXCEPTION 'the live version must be approved or later' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
