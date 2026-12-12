-- M2 phase 11 (ADR-055): payments and their allocations to statements. A payment
-- is never edited or deleted, only voided once with a reason; an allocation is only
-- reversed, once. statement.paid_bani is kept by a trigger, a payment can't be
-- allocated beyond its amount (checked at commit), and a voided payment keeps no
-- active allocation; rows are never deleted (no grant, and a trigger). Writers lock the
-- payment, then its statements in id order. An unidentified payment (M3) gets its
-- client once.
CREATE TABLE "billing"."payment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid,
	"received_on" date NOT NULL,
	"amount_bani" bigint NOT NULL,
	"currency" char(3) DEFAULT 'MDL' NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"source" text DEFAULT 'manual' NOT NULL,
	"bank_transaction_id" uuid,
	"recorded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	CONSTRAINT "payment_bank_transaction_id_unique" UNIQUE("bank_transaction_id"),
	CONSTRAINT "payment_id_client_uq" UNIQUE("id","client_id"),
	CONSTRAINT "payment_amount_ck" CHECK ("billing"."payment"."amount_bani" > 0),
	CONSTRAINT "payment_currency_ck" CHECK ("billing"."payment"."currency" = 'MDL'),
	CONSTRAINT "payment_method_ck" CHECK (method IN ('bank_transfer','cash','offset','other')),
	CONSTRAINT "payment_source_ck" CHECK ("billing"."payment"."source" IN ('manual','bank_feed')),
	CONSTRAINT "payment_bank_ck" CHECK ("billing"."payment"."source" <> 'bank_feed' OR "billing"."payment"."bank_transaction_id" IS NOT NULL),
	CONSTRAINT "payment_reference_ck" CHECK ("billing"."payment"."reference" IS NULL OR length("billing"."payment"."reference") BETWEEN 1 AND 300),
	CONSTRAINT "payment_void_ck" CHECK (("billing"."payment"."voided_at" IS NULL) = ("billing"."payment"."voided_by" IS NULL)
        AND ("billing"."payment"."voided_at" IS NULL) = ("billing"."payment"."void_reason" IS NULL)
        AND ("billing"."payment"."void_reason" IS NULL OR length("billing"."payment"."void_reason") BETWEEN 5 AND 500))
);
--> statement-breakpoint
CREATE TABLE "billing"."payment_allocation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"statement_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"amount_bani" bigint NOT NULL,
	"allocated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_at" timestamp with time zone,
	"reversed_by" uuid,
	CONSTRAINT "payment_allocation_amount_ck" CHECK ("billing"."payment_allocation"."amount_bani" > 0),
	CONSTRAINT "payment_allocation_reversed_ck" CHECK (("billing"."payment_allocation"."reversed_at" IS NULL) = ("billing"."payment_allocation"."reversed_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD COLUMN "payment_status" text GENERATED ALWAYS AS (CASE WHEN live_version_id IS NULL THEN 'unpaid' WHEN paid_bani >= total_bani THEN 'paid' WHEN paid_bani > 0 THEN 'partial' ELSE 'unpaid' END) STORED NOT NULL;--> statement-breakpoint
CREATE INDEX "payment_client_idx" ON "billing"."payment" USING btree ("client_id","received_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payment_received_idx" ON "billing"."payment" USING btree ("received_on" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "payment_unidentified_idx" ON "billing"."payment" USING btree ("received_on") WHERE "billing"."payment"."client_id" IS NULL AND "billing"."payment"."voided_at" IS NULL;--> statement-breakpoint
CREATE INDEX "allocation_statement_idx" ON "billing"."payment_allocation" USING btree ("statement_id") WHERE "billing"."payment_allocation"."reversed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "allocation_payment_idx" ON "billing"."payment_allocation" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "statement_receivable_idx" ON "billing"."statement" USING btree ("client_id","due_date") WHERE "billing"."statement"."payment_status" <> 'paid' AND "billing"."statement"."live_version_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "billing"."payment" ADD CONSTRAINT "payment_client_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id");--> statement-breakpoint
ALTER TABLE "billing"."payment" ADD CONSTRAINT "payment_recorded_by_fk" FOREIGN KEY ("recorded_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."payment" ADD CONSTRAINT "payment_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_payment_fk" FOREIGN KEY ("payment_id","client_id") REFERENCES "billing"."payment"("id","client_id");--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_statement_fk" FOREIGN KEY ("statement_id","client_id") REFERENCES "billing"."statement"("id","client_id");--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_allocated_by_fk" FOREIGN KEY ("allocated_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "billing"."payment_allocation" ADD CONSTRAINT "payment_allocation_reversed_by_fk" FOREIGN KEY ("reversed_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
CREATE FUNCTION billing.guard_payment() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.voided_at IS NOT NULL
     OR NEW.id <> OLD.id
     OR (NEW.client_id IS DISTINCT FROM OLD.client_id AND OLD.client_id IS NOT NULL)
     OR NEW.received_on <> OLD.received_on OR NEW.amount_bani <> OLD.amount_bani
     OR NEW.currency <> OLD.currency OR NEW.method <> OLD.method
     OR NEW.reference IS DISTINCT FROM OLD.reference OR NEW.source <> OLD.source
     OR NEW.bank_transaction_id IS DISTINCT FROM OLD.bank_transaction_id
     OR NEW.recorded_by <> OLD.recorded_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a payment only gets voided, or its client identified, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER payment_guard BEFORE UPDATE ON "billing"."payment"
  FOR EACH ROW EXECUTE FUNCTION billing.guard_payment();--> statement-breakpoint
CREATE FUNCTION billing.guard_payment_allocation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.reversed_at IS NOT NULL THEN
      RAISE EXCEPTION 'an allocation starts active' USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM billing.payment p WHERE p.id = NEW.payment_id AND p.voided_at IS NOT NULL) THEN
      RAISE EXCEPTION 'a voided payment can''t be allocated' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM billing.statement s WHERE s.id = NEW.statement_id AND s.live_version_id IS NOT NULL) THEN
      RAISE EXCEPTION 'only an approved statement takes payments' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.reversed_at IS NOT NULL
     OR NEW.id <> OLD.id OR NEW.payment_id <> OLD.payment_id OR NEW.statement_id <> OLD.statement_id
     OR NEW.client_id <> OLD.client_id OR NEW.amount_bani <> OLD.amount_bani
     OR NEW.allocated_by <> OLD.allocated_by OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'an allocation only gets reversed, once' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER payment_allocation_guard BEFORE INSERT OR UPDATE ON "billing"."payment_allocation"
  FOR EACH ROW EXECUTE FUNCTION billing.guard_payment_allocation();--> statement-breakpoint
CREATE FUNCTION billing.refresh_paid_bani() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Its own statement: after waiting for the row, the sum below sees committed allocations.
  PERFORM 1 FROM billing.statement WHERE id = NEW.statement_id FOR UPDATE;
  UPDATE billing.statement s
     SET paid_bani = (SELECT coalesce(sum(a.amount_bani), 0)::bigint
                        FROM billing.payment_allocation a
                       WHERE a.statement_id = NEW.statement_id AND a.reversed_at IS NULL)
   WHERE s.id = NEW.statement_id;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER payment_allocation_paid AFTER INSERT OR UPDATE ON "billing"."payment_allocation"
  FOR EACH ROW EXECUTE FUNCTION billing.refresh_paid_bani();--> statement-breakpoint
CREATE FUNCTION billing.check_payment_allocations() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  -- TG_ARGV[0] names the column holding the payment id: 'id' on payment, 'payment_id' on allocations.
  pid uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  p billing.payment%ROWTYPE;
  active bigint;
BEGIN
  -- Locked: a second committer waits here and then sees the first one's allocations.
  SELECT * INTO p FROM billing.payment WHERE id = pid FOR UPDATE;
  SELECT coalesce(sum(amount_bani), 0)::bigint INTO active
    FROM billing.payment_allocation WHERE payment_id = pid AND reversed_at IS NULL;
  IF active > p.amount_bani THEN
    RAISE EXCEPTION 'payment % is allocated beyond its amount', pid USING ERRCODE = 'check_violation';
  END IF;
  IF p.voided_at IS NOT NULL AND active > 0 THEN
    RAISE EXCEPTION 'voided payment % still has allocations', pid USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payment_allocation_within_payment AFTER INSERT OR UPDATE ON "billing"."payment_allocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION billing.check_payment_allocations('payment_id');--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payment_void_clears_allocations AFTER UPDATE ON "billing"."payment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION billing.check_payment_allocations('id');--> statement-breakpoint
CREATE FUNCTION billing.forbid_payment_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'payments and allocations are voided or reversed, never deleted' USING ERRCODE = 'check_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER payment_no_delete BEFORE DELETE ON "billing"."payment"
  FOR EACH ROW EXECUTE FUNCTION billing.forbid_payment_delete();--> statement-breakpoint
CREATE TRIGGER payment_no_truncate BEFORE TRUNCATE ON "billing"."payment"
  FOR EACH STATEMENT EXECUTE FUNCTION billing.forbid_payment_delete();--> statement-breakpoint
CREATE TRIGGER payment_allocation_no_delete BEFORE DELETE ON "billing"."payment_allocation"
  FOR EACH ROW EXECUTE FUNCTION billing.forbid_payment_delete();--> statement-breakpoint
CREATE TRIGGER payment_allocation_no_truncate BEFORE TRUNCATE ON "billing"."payment_allocation"
  FOR EACH STATEMENT EXECUTE FUNCTION billing.forbid_payment_delete();
