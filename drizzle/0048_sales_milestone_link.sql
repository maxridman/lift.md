ALTER TABLE "sales"."contract_milestone" ADD CONSTRAINT "milestone_statement_uq" UNIQUE("statement_id");--> statement-breakpoint
-- M8 (ADR-061): a sales milestone and the billing statement that bills it
-- point at each other; both links are set once, in the issuing transaction.
ALTER TABLE "sales"."contract_milestone" ADD CONSTRAINT "milestone_statement_fk"
  FOREIGN KEY ("statement_id") REFERENCES "billing"."statement"("id");--> statement-breakpoint
ALTER TABLE "billing"."statement" ADD CONSTRAINT "statement_milestone_fk"
  FOREIGN KEY ("milestone_id") REFERENCES "sales"."contract_milestone"("id");--> statement-breakpoint
ALTER TABLE "billing"."invoice" ADD CONSTRAINT "invoice_milestone_fk"
  FOREIGN KEY ("milestone_id") REFERENCES "sales"."contract_milestone"("id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION sales.guard_milestone() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  -- clock_timestamp(), not now(): a transaction that spans midnight still sees today.
  today date := (clock_timestamp() AT TIME ZONE 'Europe/Chisinau')::date;
  was_due boolean := OLD.due_at IS NOT NULL OR (OLD.due_kind = 'date' AND OLD.due_on <= today);
BEGIN
  -- A milestone stays on its contract; once billed it is fixed; once due it stays due
  -- (M6 phase 7) and its amount, label and due terms no longer change (M8).
  IF NEW.id <> OLD.id OR NEW.contract_id <> OLD.contract_id OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at
     OR (OLD.due_at IS NOT NULL AND NEW.due_at IS DISTINCT FROM OLD.due_at)
     OR (OLD.statement_id IS NOT NULL AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*)) THEN
    RAISE EXCEPTION 'a billed milestone is fixed and every milestone stays on its contract' USING ERRCODE = 'check_violation';
  END IF;
  IF was_due AND (NEW.amount_bani <> OLD.amount_bani OR NEW.label <> OLD.label
      OR NEW.due_kind <> OLD.due_kind OR NEW.due_stage IS DISTINCT FROM OLD.due_stage
      OR NEW.due_on IS DISTINCT FROM OLD.due_on) THEN
    RAISE EXCEPTION 'a due milestone keeps its amount and terms' USING ERRCODE = 'check_violation';
  END IF;
  -- A date milestone is never moved to today or earlier: it would become due (and billable) by an edit.
  IF NOT was_due AND NEW.due_kind = 'date' AND NEW.due_on <= today THEN
    RAISE EXCEPTION 'a milestone date must be in the future' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.statement_id IS NOT NULL AND OLD.statement_id IS NULL AND NOT was_due THEN
    RAISE EXCEPTION 'only a due milestone is billed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- A new milestone is neither billed nor already due by its date (M8).
CREATE FUNCTION sales.guard_new_milestone() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.statement_id IS NOT NULL OR (NEW.due_kind = 'date'
      AND NEW.due_on <= (clock_timestamp() AT TIME ZONE 'Europe/Chisinau')::date) THEN
    RAISE EXCEPTION 'a new milestone is not billed and its date is in the future' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER contract_milestone_new BEFORE INSERT ON "sales"."contract_milestone"
  FOR EACH ROW EXECUTE FUNCTION sales.guard_new_milestone();
--> statement-breakpoint
-- Both links agree: the statement a milestone points at bills that milestone (checked at commit).
CREATE FUNCTION sales.check_milestone_statement() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.statement_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM billing.statement s WHERE s.id = NEW.statement_id AND s.milestone_id = NEW.id) THEN
    RAISE EXCEPTION 'the milestone''s statement must bill that milestone' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER contract_milestone_statement_agrees AFTER UPDATE OF statement_id
  ON "sales"."contract_milestone" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION sales.check_milestone_statement();
