-- 0081 (CRM revision 2 PR E, ADR-082): an offer may be drafted for a prospect (Offer no
-- longer needs a client), and a sales contract may be made by hand without an offer.
ALTER TABLE "sales"."opportunity" DROP CONSTRAINT "opportunity_client_ck";--> statement-breakpoint
ALTER TABLE "sales"."sales_contract" ALTER COLUMN "offer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales"."sales_contract" ALTER COLUMN "opportunity_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "sales"."sales_contract" ADD COLUMN "origin" text DEFAULT 'offer' NOT NULL;--> statement-breakpoint
ALTER TABLE "sales"."sales_contract" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD CONSTRAINT "opportunity_client_ck" CHECK (("sales"."opportunity"."client_id" IS NULL) = ("sales"."opportunity"."building_id" IS NULL)
        AND ("sales"."opportunity"."stage" IN ('lead', 'offer', 'lost') OR "sales"."opportunity"."client_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "sales"."sales_contract" ADD CONSTRAINT "sales_contract_origin_ck" CHECK (("sales"."sales_contract"."origin" = 'offer' AND "sales"."sales_contract"."offer_id" IS NOT NULL AND "sales"."sales_contract"."opportunity_id" IS NOT NULL
          AND "sales"."sales_contract"."title" IS NULL)
        OR ("sales"."sales_contract"."origin" = 'manual' AND "sales"."sales_contract"."offer_id" IS NULL
          AND "sales"."sales_contract"."title" IS NOT NULL AND length("sales"."sales_contract"."title") BETWEEN 1 AND 200));
--> statement-breakpoint
-- Hand-written (ADR-082): a sales contract made by hand has no offer. It starts waiting for
-- registration like an offer's (the service registers it in the same transaction), on a
-- site of its own or of the open opportunity it wins. Origin, title, offer and opportunity
-- never change afterwards.
CREATE OR REPLACE FUNCTION sales.guard_sales_contract() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'awaiting_registration' OR NEW.registered_at IS NOT NULL
       OR NEW.register_contract_id IS NOT NULL OR NEW.project_id IS NOT NULL THEN
      RAISE EXCEPTION 'a sales contract comes from its approved offer' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.origin = 'offer' AND (
         NOT EXISTS (SELECT 1 FROM sales.offer o
                      WHERE o.id = NEW.offer_id AND o.status = 'approved'
                        AND o.opportunity_id = NEW.opportunity_id AND o.gross_bani = NEW.total_gross_bani)
         OR NOT EXISTS (SELECT 1 FROM sales.opportunity p
                         WHERE p.id = NEW.opportunity_id AND p.client_id = NEW.client_id
                           AND p.building_id = NEW.building_id)) THEN
      RAISE EXCEPTION 'a sales contract comes from its approved offer' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.origin = 'manual' AND NEW.opportunity_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM sales.opportunity p
          WHERE p.id = NEW.opportunity_id AND p.client_id = NEW.client_id
            AND p.building_id = NEW.building_id) THEN
      RAISE EXCEPTION 'a sales contract made by hand is on its opportunity''s site' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.offer_id IS DISTINCT FROM OLD.offer_id
     OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
     OR NEW.origin <> OLD.origin OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.client_id <> OLD.client_id OR NEW.building_id <> OLD.building_id
     OR NEW.total_gross_bani <> OLD.total_gross_bani OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at
     OR (OLD.register_contract_id IS NOT NULL AND (NEW.register_contract_id IS DISTINCT FROM OLD.register_contract_id
         OR NEW.registered_at IS DISTINCT FROM OLD.registered_at OR NEW.registered_by IS DISTINCT FROM OLD.registered_by))
     OR (OLD.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id)
     OR (OLD.project_id IS NULL AND NEW.project_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM projects.project p
                          WHERE p.id = NEW.project_id AND p.sales_contract_id = NEW.id))
     OR (OLD.status <> 'awaiting_registration' AND NEW.status <> OLD.status) THEN
    RAISE EXCEPTION 'a sales contract keeps its terms; registration and project are set once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
