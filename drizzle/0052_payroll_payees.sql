ALTER TABLE "payroll"."payroll_month" ADD COLUMN "payees" jsonb;--> statement-breakpoint
ALTER TABLE "payroll"."payroll_month" ADD CONSTRAINT "payroll_month_payees_ck" CHECK (("payroll"."payroll_month"."status" = 'draft') = ("payroll"."payroll_month"."payees" IS NULL));--> statement-breakpoint
-- Payees (name and IBAN per employee) are frozen at approval and cleared on reopen
-- (ADR-061): the month guard lets only those two steps touch them.
CREATE OR REPLACE FUNCTION payroll.guard_month() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  allowed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.reopen_count <> 0 OR NEW.generated_at IS NOT NULL THEN
      RAISE EXCEPTION 'a payroll month starts as a new draft' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.month <> OLD.month THEN
    RAISE EXCEPTION 'a payroll month keeps its month' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'paid' THEN
    RAISE EXCEPTION 'a paid payroll month is final' USING ERRCODE = 'check_violation';
  END IF;
  allowed := CASE
    WHEN OLD.status = 'draft' AND NEW.status = 'draft'
      THEN ARRAY['inputs_hash', 'generated_by', 'generated_at', 'version']
    WHEN OLD.status = 'draft' AND NEW.status = 'approved'
      THEN ARRAY['status', 'approved_by', 'approved_at', 'payees', 'version']
    WHEN OLD.status = 'approved' AND NEW.status = 'paid'
      THEN ARRAY['status', 'paid_by', 'paid_at', 'version']
    WHEN OLD.status = 'approved' AND NEW.status = 'draft'
         AND NEW.reopen_count = OLD.reopen_count + 1
      THEN ARRAY['status', 'approved_by', 'approved_at', 'payees', 'reopen_count', 'version']
  END;
  IF allowed IS NULL OR (to_jsonb(NEW) - allowed) <> (to_jsonb(OLD) - allowed) THEN
    RAISE EXCEPTION 'payroll month % cannot change that way from %', OLD.month, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
