CREATE TABLE "billing"."manual_receivable" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"description" text NOT NULL,
	"amount_bani" bigint NOT NULL,
	"paid_bani" bigint DEFAULT 0 NOT NULL,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "manual_receivable_id_client_uq" UNIQUE("id","client_id"),
	CONSTRAINT "manual_receivable_amount_ck" CHECK ("billing"."manual_receivable"."amount_bani" > 0),
	CONSTRAINT "manual_receivable_paid_ck" CHECK ("billing"."manual_receivable"."paid_bani" >= 0),
	CONSTRAINT "manual_receivable_dates_ck" CHECK ("billing"."manual_receivable"."due_date" >= "billing"."manual_receivable"."issue_date"),
	CONSTRAINT "manual_receivable_description_ck" CHECK (length("billing"."manual_receivable"."description") BETWEEN 1 AND 500),
	CONSTRAINT "manual_receivable_void_ck" CHECK (("billing"."manual_receivable"."voided_at" IS NULL) = ("billing"."manual_receivable"."voided_by" IS NULL)
        AND ("billing"."manual_receivable"."voided_at" IS NULL) = ("billing"."manual_receivable"."void_reason" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "billing"."receivable_type" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	CONSTRAINT "receivable_type_code_uq" UNIQUE("code"),
	CONSTRAINT "receivable_type_name_ck" CHECK (length("billing"."receivable_type"."name") BETWEEN 1 AND 80),
	CONSTRAINT "receivable_type_code_ck" CHECK ("billing"."receivable_type"."code" IS NULL OR "billing"."receivable_type"."code" ~ '^[a-z_]{2,40}$')
);
--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ALTER COLUMN "statement_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."payment" ADD COLUMN "receivable_type_id" uuid;--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD COLUMN "receivable_id" uuid;--> statement-breakpoint
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_type_id_receivable_type_id_fk" FOREIGN KEY ("type_id") REFERENCES "billing"."receivable_type"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manual_receivable_client_idx" ON "billing"."manual_receivable" USING btree ("client_id","due_date");--> statement-breakpoint
CREATE INDEX "manual_receivable_issue_idx" ON "billing"."manual_receivable" USING btree ("issue_date");--> statement-breakpoint
CREATE UNIQUE INDEX "receivable_type_name_uq" ON "billing"."receivable_type" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "billing"."payment" ADD CONSTRAINT "payment_receivable_type_id_receivable_type_id_fk" FOREIGN KEY ("receivable_type_id") REFERENCES "billing"."receivable_type"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "allocation_receivable_idx" ON "billing"."payment_allocation" USING btree ("receivable_id") WHERE "billing"."payment_allocation"."receivable_id" IS NOT NULL AND "billing"."payment_allocation"."reversed_at" IS NULL;--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_target_ck" CHECK (("billing"."payment_allocation"."statement_id" IS NULL) <> ("billing"."payment_allocation"."receivable_id" IS NULL));--> statement-breakpoint
-- CRM revision 1, remarks 9 and 10 (ADR-074): hand-written below.
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_client_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."manual_receivable" ADD CONSTRAINT "manual_receivable_void_reason_ck" CHECK ("void_reason" IS NULL OR length("void_reason") BETWEEN 5 AND 500);--> statement-breakpoint
ALTER TABLE "billing"."receivable_type" ADD CONSTRAINT "receivable_type_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."receivable_type" ADD CONSTRAINT "receivable_type_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_receivable_fk" FOREIGN KEY ("receivable_id","client_id") REFERENCES "billing"."manual_receivable"("id","client_id");--> statement-breakpoint
-- The five types Max approved on 2026-12-14. Fixed ids: a re-run skips them.
INSERT INTO billing.receivable_type (id, code, name) VALUES
  ('0193f1c2-0000-7000-8000-00000000c001', 'maintenance', 'Maintenance'),
  ('0193f1c2-0000-7000-8000-00000000c002', 'installation', 'Installation'),
  ('0193f1c2-0000-7000-8000-00000000c003', 'project_contract', 'Project Contract'),
  ('0193f1c2-0000-7000-8000-00000000c004', 'office', 'Office'),
  ('0193f1c2-0000-7000-8000-00000000c005', 'other', 'Other')
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- An allocation now pays a statement or a receivable. statement_id is nullable, so compare with IS DISTINCT FROM.
CREATE OR REPLACE FUNCTION billing.guard_payment_allocation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.reversed_at IS NOT NULL THEN
      RAISE EXCEPTION 'an allocation starts active' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM billing.payment p WHERE p.id = NEW.payment_id AND p.voided_at IS NOT NULL) THEN
      RAISE EXCEPTION 'a voided payment can''t be allocated' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.statement_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM billing.statement s WHERE s.id = NEW.statement_id AND s.live_version_id IS NOT NULL) THEN
      RAISE EXCEPTION 'only an approved statement takes payments' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.receivable_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM billing.manual_receivable r WHERE r.id = NEW.receivable_id AND r.voided_at IS NULL) THEN
      RAISE EXCEPTION 'a voided receivable takes no payments' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.reversed_at IS NOT NULL
     OR NEW.id <> OLD.id OR NEW.payment_id <> OLD.payment_id
     OR NEW.statement_id IS DISTINCT FROM OLD.statement_id
     OR NEW.receivable_id IS DISTINCT FROM OLD.receivable_id
     OR NEW.client_id <> OLD.client_id OR NEW.amount_bani <> OLD.amount_bani
     OR NEW.allocated_by <> OLD.allocated_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an allocation only gets reversed, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION billing.refresh_paid_bani() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.statement_id IS NOT NULL THEN
    -- Its own statement: after waiting for the row, the sum below sees committed allocations.
    PERFORM 1 FROM billing.statement WHERE id = NEW.statement_id FOR UPDATE;
    UPDATE billing.statement s
       SET paid_bani = (SELECT coalesce(sum(a.amount_bani), 0)::bigint
                          FROM billing.payment_allocation a
                         WHERE a.statement_id = NEW.statement_id AND a.reversed_at IS NULL)
     WHERE s.id = NEW.statement_id;
  ELSE
    PERFORM 1 FROM billing.manual_receivable WHERE id = NEW.receivable_id FOR UPDATE;
    UPDATE billing.manual_receivable r
       SET paid_bani = (SELECT coalesce(sum(a.amount_bani), 0)::bigint
                          FROM billing.payment_allocation a
                         WHERE a.receivable_id = NEW.receivable_id AND a.reversed_at IS NULL)
     WHERE r.id = NEW.receivable_id;
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
-- A receivable keeps its client, amount and issue date. It is voided once,
-- and only with no active allocations (checked at commit).
CREATE FUNCTION billing.guard_manual_receivable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'receivables are voided, never removed' USING ERRCODE = 'check_violation';
  END IF;
  IF (OLD.voided_at IS NOT NULL AND (NEW.voided_at IS DISTINCT FROM OLD.voided_at
                                     OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
                                     OR NEW.void_reason IS DISTINCT FROM OLD.void_reason))
     OR NEW.id <> OLD.id OR NEW.client_id <> OLD.client_id OR NEW.type_id <> OLD.type_id
     OR NEW.amount_bani <> OLD.amount_bani OR NEW.issue_date <> OLD.issue_date
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a receivable keeps its client, type, amount and issue date, and is voided once'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER manual_receivable_guard BEFORE UPDATE OR DELETE ON "billing"."manual_receivable"
  FOR EACH ROW EXECUTE FUNCTION billing.guard_manual_receivable();--> statement-breakpoint
CREATE TRIGGER manual_receivable_no_truncate BEFORE TRUNCATE ON "billing"."manual_receivable"
  FOR EACH STATEMENT EXECUTE FUNCTION billing.forbid_payment_delete();--> statement-breakpoint
CREATE FUNCTION billing.check_receivable_money() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  allocated bigint;
BEGIN
  SELECT coalesce(sum(amount_bani), 0)::bigint INTO allocated
    FROM billing.payment_allocation WHERE receivable_id = NEW.id AND reversed_at IS NULL;
  IF NEW.paid_bani <> allocated THEN
    RAISE EXCEPTION 'receivable % paid % but allocations sum to %', NEW.id, NEW.paid_bani, allocated
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.paid_bani > NEW.amount_bani THEN
    RAISE EXCEPTION 'receivable % paid % above its amount %', NEW.id, NEW.paid_bani, NEW.amount_bani
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.voided_at IS NOT NULL AND allocated > 0 THEN
    RAISE EXCEPTION 'voided receivable % still has payments', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER manual_receivable_money_consistent AFTER UPDATE ON billing.manual_receivable
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.paid_bani IS DISTINCT FROM OLD.paid_bani OR NEW.voided_at IS DISTINCT FROM OLD.voided_at)
  EXECUTE FUNCTION billing.check_receivable_money();--> statement-breakpoint
-- A receivable inserted by hand must also match its allocations (none yet, so paid 0).
CREATE CONSTRAINT TRIGGER manual_receivable_money_on_insert AFTER INSERT ON billing.manual_receivable
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION billing.check_receivable_money();
