-- M2 phase 10 (ADR-054): one e-Factura upload per invoice version. Identity,
-- invoice and requester are frozen; series and number are set once; signed and
-- rejected are final, a failed upload may only be queued again (its attempts
-- restart; last_post_at stays after an unconfirmed post, so the next try searches
-- first, and is cleared after a definite refusal); rows are never
-- deleted (lift_app has no DELETE here).
CREATE TABLE "billing"."efactura_submission" (
	"id" uuid PRIMARY KEY NOT NULL,
	"invoice_id" uuid NOT NULL,
	"gateway" text NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"last_post_at" timestamp with time zone,
	"posted_unconfirmed" boolean DEFAULT false NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seria" text,
	"number" text,
	"efactura_status" smallint,
	"last_error" text,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "efactura_submission_invoice_uq" UNIQUE("invoice_id"),
	CONSTRAINT "efactura_submission_gateway_ck" CHECK ("billing"."efactura_submission"."gateway" IN ('soap','fake')),
	CONSTRAINT "efactura_submission_state_ck" CHECK (state IN ('queued','in_flight','unknown','draft_created','signed','rejected','failed')),
	CONSTRAINT "efactura_submission_attempts_ck" CHECK ("billing"."efactura_submission"."attempts" >= 0),
	CONSTRAINT "efactura_submission_ref_ck" CHECK (("billing"."efactura_submission"."seria" IS NULL) = ("billing"."efactura_submission"."number" IS NULL)
        AND ("billing"."efactura_submission"."seria" IS NULL OR (length("billing"."efactura_submission"."seria") BETWEEN 1 AND 20 AND length("billing"."efactura_submission"."number") BETWEEN 1 AND 30))),
	CONSTRAINT "efactura_submission_found_ck" CHECK ("billing"."efactura_submission"."state" NOT IN ('draft_created','signed','rejected') OR "billing"."efactura_submission"."seria" IS NOT NULL),
	CONSTRAINT "efactura_submission_error_ck" CHECK ("billing"."efactura_submission"."last_error" IS NULL OR length("billing"."efactura_submission"."last_error") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "billing"."efactura_submission" ADD CONSTRAINT "efactura_submission_invoice_id_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "billing"."invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "efactura_submission_due_idx" ON "billing"."efactura_submission" USING btree ("next_attempt_at") WHERE "billing"."efactura_submission"."state" IN ('queued','in_flight','unknown','draft_created');--> statement-breakpoint
ALTER TABLE "billing"."efactura_submission" ADD CONSTRAINT "efactura_submission_requested_by_fk" FOREIGN KEY ("requested_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
CREATE FUNCTION billing.guard_efactura_submission() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.invoice_id <> OLD.invoice_id OR NEW.gateway <> OLD.gateway
     OR NEW.requested_by <> OLD.requested_by OR NEW.created_at <> OLD.created_at
     OR (NEW.attempts < OLD.attempts AND NOT (OLD.state = 'failed' AND NEW.state = 'queued'))
     OR (OLD.seria IS NOT NULL AND (NEW.seria IS DISTINCT FROM OLD.seria
         OR NEW.number IS DISTINCT FROM OLD.number)) THEN
    RAISE EXCEPTION 'an e-Factura submission keeps its invoice, attempts, series and number'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state <> OLD.state AND (OLD.state IN ('signed','rejected')
     OR (OLD.state = 'failed' AND NEW.state <> 'queued')) THEN
    RAISE EXCEPTION 'an e-Factura submission cannot go from % to %', OLD.state, NEW.state
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER efactura_submission_guard BEFORE UPDATE ON "billing"."efactura_submission"
  FOR EACH ROW EXECUTE FUNCTION billing.guard_efactura_submission();
