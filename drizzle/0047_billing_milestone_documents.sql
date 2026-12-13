ALTER TABLE "billing"."invoice" DROP CONSTRAINT "invoice_client_month_version_uq";--> statement-breakpoint
ALTER TABLE "billing"."statement" DROP CONSTRAINT "statement_contract_month_uq";--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" DROP CONSTRAINT "invoice_line_kind_ck";--> statement-breakpoint
ALTER TABLE "billing"."statement_line" DROP CONSTRAINT "statement_line_kind_ck";--> statement-breakpoint
ALTER TABLE "billing"."statement_line" DROP CONSTRAINT "statement_line_source_ck";--> statement-breakpoint
DROP INDEX "billing"."one_draft_invoice_per_client_month";--> statement-breakpoint
DROP INDEX "billing"."one_live_invoice_per_client_month";--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD COLUMN "source" text DEFAULT 'period' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD COLUMN "milestone_id" uuid;--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD COLUMN "source" text DEFAULT 'period' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD COLUMN "milestone_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_client_month_version_uq" ON "billing"."invoice" USING btree ("client_id","period_month","version_no") WHERE "billing"."invoice"."source" = 'period';--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_milestone_version_uq" ON "billing"."invoice" USING btree ("milestone_id","version_no") WHERE "billing"."invoice"."source" = 'milestone';--> statement-breakpoint
CREATE UNIQUE INDEX "one_draft_invoice_per_milestone" ON "billing"."invoice" USING btree ("milestone_id") WHERE "billing"."invoice"."source" = 'milestone' AND "billing"."invoice"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_invoice_per_milestone" ON "billing"."invoice" USING btree ("milestone_id") WHERE source = 'milestone' AND status IN ('approved','uploaded','exported','signed','delivered');--> statement-breakpoint
CREATE UNIQUE INDEX "statement_contract_month_uq" ON "billing"."statement" USING btree ("contract_id","period_month") WHERE "billing"."statement"."source" = 'period';--> statement-breakpoint
CREATE UNIQUE INDEX "one_draft_invoice_per_client_month" ON "billing"."invoice" USING btree ("client_id","period_month") WHERE "billing"."invoice"."source" = 'period' AND "billing"."invoice"."status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_invoice_per_client_month" ON "billing"."invoice" USING btree ("client_id","period_month") WHERE source = 'period' AND status IN ('approved','uploaded','exported','signed','delivered');--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD CONSTRAINT "statement_milestone_uq" UNIQUE("milestone_id");--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_source_ck" CHECK ("billing"."invoice"."source" IN ('period','milestone'));--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_milestone_ck" CHECK (("billing"."invoice"."source" = 'milestone') = ("billing"."invoice"."milestone_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "billing"."invoice_line" ADD CONSTRAINT "invoice_line_kind_ck" CHECK ("billing"."invoice_line"."kind" IN ('service_fee','spare_part','manual','project_work'));--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD CONSTRAINT "statement_source_ck" CHECK ("billing"."statement"."source" IN ('period','milestone'));--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD CONSTRAINT "statement_milestone_ck" CHECK (("billing"."statement"."source" = 'milestone') = ("billing"."statement"."milestone_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "billing"."statement_line" ADD CONSTRAINT "statement_line_project_work_ck" CHECK ("billing"."statement_line"."kind" <> 'project_work' OR "billing"."statement_line"."source_type" = 'contract_milestone');--> statement-breakpoint
ALTER TABLE "billing"."statement_line" ADD CONSTRAINT "statement_line_kind_ck" CHECK ("billing"."statement_line"."kind" IN ('service_fee','spare_part','manual','project_work'));--> statement-breakpoint
ALTER TABLE "billing"."statement_line" ADD CONSTRAINT "statement_line_source_ck" CHECK (("billing"."statement_line"."source_type" IN ('contract_unit','spare_part_charge','manual_charge','contract_milestone') AND "billing"."statement_line"."source_id" IS NOT NULL)
        OR ("billing"."statement_line"."source_type" IS NULL AND "billing"."statement_line"."source_id" IS NULL));--> statement-breakpoint
-- M8 (ADR-061): a statement or invoice never changes its source or milestone.
CREATE FUNCTION billing.guard_document_source() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.source <> OLD.source OR NEW.milestone_id IS DISTINCT FROM OLD.milestone_id THEN
    RAISE EXCEPTION '% source is immutable', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER statement_source_kept BEFORE UPDATE OF source, milestone_id ON billing.statement
  FOR EACH ROW EXECUTE FUNCTION billing.guard_document_source();
--> statement-breakpoint
CREATE TRIGGER invoice_source_kept BEFORE UPDATE OF source, milestone_id ON billing.invoice
  FOR EACH ROW EXECUTE FUNCTION billing.guard_document_source();
--> statement-breakpoint
-- A monthly invoice covers only monthly statements; a milestone invoice only its milestone's statement.
CREATE OR REPLACE FUNCTION billing.guard_invoice_statement() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  inv record;
BEGIN
  SELECT status, client_id, period_month, source, milestone_id INTO inv FROM billing.invoice
   WHERE id = COALESCE(NEW.invoice_id, OLD.invoice_id) FOR SHARE;
  IF inv.status <> 'draft' THEN
    RAISE EXCEPTION 'statements of a non-draft invoice are fixed' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' AND NOT EXISTS (
       SELECT 1 FROM billing.statement_version v JOIN billing.statement s ON s.id = v.statement_id
        WHERE v.id = NEW.statement_version_id AND s.client_id = inv.client_id
          AND s.period_month = inv.period_month AND s.source = inv.source
          AND s.milestone_id IS NOT DISTINCT FROM inv.milestone_id
          AND v.status IN ('approved','uploaded','exported','signed','delivered')) THEN
    RAISE EXCEPTION 'an invoice covers live versions of its own client, month and source'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
