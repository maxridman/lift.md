-- M2 phase 9 (ADR-053): manual statement lines as engine inputs. A charge is
-- written once; only its removal (who, when, why) is set later, once.
CREATE TABLE "billing"."manual_charge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contract_id" uuid NOT NULL,
	"period_month" date NOT NULL,
	"elevator_id" uuid NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"unit" text NOT NULL,
	"unit_price_bani" bigint NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	"remove_reason" text,
	CONSTRAINT "manual_charge_month_ck" CHECK (extract(day FROM "billing"."manual_charge"."period_month") = 1),
	CONSTRAINT "manual_charge_text_ck" CHECK (length("billing"."manual_charge"."description") BETWEEN 3 AND 300 AND length("billing"."manual_charge"."unit") BETWEEN 1 AND 20
        AND length("billing"."manual_charge"."reason") BETWEEN 5 AND 500),
	CONSTRAINT "manual_charge_amount_ck" CHECK ("billing"."manual_charge"."quantity" > 0 AND "billing"."manual_charge"."unit_price_bani" >= 0),
	CONSTRAINT "manual_charge_removed_ck" CHECK (("billing"."manual_charge"."removed_at" IS NULL) = ("billing"."manual_charge"."removed_by" IS NULL)
        AND ("billing"."manual_charge"."removed_at" IS NULL) = ("billing"."manual_charge"."remove_reason" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "billing"."statement_line" DROP CONSTRAINT "statement_line_source_ck";--> statement-breakpoint
CREATE INDEX "manual_charge_contract_month_idx" ON "billing"."manual_charge" USING btree ("contract_id","period_month") WHERE "billing"."manual_charge"."removed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "billing"."statement_line" ADD CONSTRAINT "statement_line_manual_ck" CHECK ("billing"."statement_line"."kind" <> 'manual' OR ("billing"."statement_line"."elevator_id" IS NOT NULL AND "billing"."statement_line"."source_type" = 'manual_charge'));--> statement-breakpoint
ALTER TABLE "billing"."statement_line" ADD CONSTRAINT "statement_line_source_ck" CHECK (("billing"."statement_line"."source_type" IN ('contract_unit','spare_part_charge','manual_charge') AND "billing"."statement_line"."source_id" IS NOT NULL)
        OR ("billing"."statement_line"."source_type" IS NULL AND "billing"."statement_line"."source_id" IS NULL));--> statement-breakpoint
ALTER TABLE "billing"."manual_charge" ADD CONSTRAINT "manual_charge_contract_fk" FOREIGN KEY ("contract_id") REFERENCES "register"."contract"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_charge" ADD CONSTRAINT "manual_charge_elevator_fk" FOREIGN KEY ("elevator_id") REFERENCES "register"."elevator"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_charge" ADD CONSTRAINT "manual_charge_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_charge" ADD CONSTRAINT "manual_charge_removed_by_fk" FOREIGN KEY ("removed_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
CREATE FUNCTION billing.guard_manual_charge() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.removed_at IS NOT NULL
     OR NEW.id <> OLD.id OR NEW.contract_id <> OLD.contract_id OR NEW.period_month <> OLD.period_month
     OR NEW.elevator_id <> OLD.elevator_id OR NEW.description <> OLD.description
     OR NEW.quantity <> OLD.quantity OR NEW.unit <> OLD.unit
     OR NEW.unit_price_bani <> OLD.unit_price_bani OR NEW.reason <> OLD.reason
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a manual charge only gets removed, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER manual_charge_guard BEFORE UPDATE ON "billing"."manual_charge"
  FOR EACH ROW EXECUTE FUNCTION billing.guard_manual_charge();
