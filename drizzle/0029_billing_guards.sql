-- M2 phase 12 (database review at the M2 gate): rules the services kept,
-- now also kept by the database, so a stray UPDATE by lift_app can't break
-- them. No table is rewritten; the triggers only check.
--
-- 1. A statement's paid amount is always the sum of its active allocations
--    (checked at commit, after refresh_paid_bani has run), and once a
--    statement has a live version it keeps one, with the same total.
CREATE FUNCTION billing.check_statement_money() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  allocated bigint;
  live_total bigint;
BEGIN
  SELECT coalesce(sum(amount_bani), 0)::bigint INTO allocated
    FROM billing.payment_allocation WHERE statement_id = NEW.id AND reversed_at IS NULL;
  IF NEW.paid_bani <> allocated THEN
    RAISE EXCEPTION 'statement % paid % but allocations sum to %', NEW.id, NEW.paid_bani, allocated
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.live_version_id IS NOT NULL THEN
    SELECT total_bani INTO live_total FROM billing.statement_version WHERE id = NEW.live_version_id;
    IF NEW.total_bani <> live_total THEN
      RAISE EXCEPTION 'statement % total differs from its live version', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER statement_money_consistent AFTER UPDATE ON billing.statement
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.paid_bani IS DISTINCT FROM OLD.paid_bani
        OR NEW.total_bani IS DISTINCT FROM OLD.total_bani
        OR NEW.live_version_id IS DISTINCT FROM OLD.live_version_id)
  EXECUTE FUNCTION billing.check_statement_money();
--> statement-breakpoint
CREATE FUNCTION billing.guard_statement_live() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.live_version_id IS NOT NULL AND NEW.live_version_id IS NULL THEN
    RAISE EXCEPTION 'an approved statement keeps a live version' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER statement_live_kept BEFORE UPDATE OF live_version_id ON billing.statement
  FOR EACH ROW EXECUTE FUNCTION billing.guard_statement_live();
--> statement-breakpoint
-- 2. Document numbers never go back (gapless, never reused).
CREATE FUNCTION billing.guard_doc_sequence() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.name <> OLD.name OR NEW.year <> OLD.year OR NEW.next_value < OLD.next_value THEN
    RAISE EXCEPTION 'a document sequence only moves forward' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER doc_sequence_forward BEFORE UPDATE ON billing.doc_sequence
  FOR EACH ROW EXECUTE FUNCTION billing.guard_doc_sequence();
--> statement-breakpoint
-- 3. A closed month opens again only through a reopen (which counts it).
CREATE FUNCTION billing.guard_billing_period() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.month <> OLD.month OR NEW.reopen_count < OLD.reopen_count THEN
    RAISE EXCEPTION 'a billing period keeps its month and reopen count' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'closed' AND NEW.status <> 'closed' AND NEW.reopen_count <> OLD.reopen_count + 1 THEN
    RAISE EXCEPTION 'a closed month opens only through a reopen' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER billing_period_guard BEFORE UPDATE ON billing.billing_period
  FOR EACH ROW EXECUTE FUNCTION billing.guard_billing_period();
--> statement-breakpoint
-- 4. A VAT rule only gets its end date: lines already priced with it must
--    stay explainable by the rule they name.
CREATE FUNCTION billing.guard_vat_rule() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.building_type <> OLD.building_type OR NEW.line_kind <> OLD.line_kind
     OR NEW.treatment <> OLD.treatment OR NEW.rate_bp <> OLD.rate_bp
     OR lower(NEW.effective) <> lower(OLD.effective) THEN
    RAISE EXCEPTION 'a VAT rule only gets an end date' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER vat_rule_guard BEFORE UPDATE ON billing.vat_rule
  FOR EACH ROW EXECUTE FUNCTION billing.guard_vat_rule();
