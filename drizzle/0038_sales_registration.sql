-- M6 phase 7: installation and supply contracts are paid by milestones, never monthly, so only
-- a servicing contract covers elevators; a contract's kind never changes once it covers any; a
-- milestone becomes due once (docs/DATABASE.md sections 3 and 9, ADR-059). Hand-written; nothing
-- is removed.
-- Until now only the register import and the register screens made contracts, all servicing;
-- refuse rather than guess if a unit already sits on another kind.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM register.contract_unit u
               JOIN register.contract c ON c.id = u.contract_id
              WHERE c.kind <> 'servicing') THEN
    RAISE EXCEPTION '0038 found elevators on a non-servicing contract';
  END IF;
END $$;--> statement-breakpoint
CREATE FUNCTION register.check_unit_contract_kind() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- FOR SHARE: a concurrent change of the contract's kind waits for this insert (and re-checks).
  IF NOT EXISTS (SELECT 1 FROM register.contract c
                  WHERE c.id = NEW.contract_id AND c.kind = 'servicing' FOR SHARE) THEN
    RAISE EXCEPTION 'only a servicing contract covers elevators' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER contract_unit_kind_check BEFORE INSERT OR UPDATE OF contract_id ON "register"."contract_unit"
  FOR EACH ROW EXECUTE FUNCTION register.check_unit_contract_kind();--> statement-breakpoint
CREATE FUNCTION register.guard_contract_kind() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.kind <> OLD.kind
     AND EXISTS (SELECT 1 FROM register.contract_unit u WHERE u.contract_id = OLD.id) THEN
    RAISE EXCEPTION 'a contract that covers elevators keeps its kind' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER contract_kind_guard BEFORE UPDATE OF kind ON "register"."contract"
  FOR EACH ROW EXECUTE FUNCTION register.guard_contract_kind();--> statement-breakpoint
CREATE OR REPLACE FUNCTION sales.guard_milestone() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- A milestone stays on its contract; once billed (M8 sets statement_id, once) it is fixed;
  -- once due it stays due (M6 phase 7).
  IF NEW.id <> OLD.id OR NEW.contract_id <> OLD.contract_id OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at
     OR (OLD.due_at IS NOT NULL AND NEW.due_at IS DISTINCT FROM OLD.due_at)
     OR (OLD.statement_id IS NOT NULL AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*)) THEN
    RAISE EXCEPTION 'a billed milestone is fixed and every milestone stays on its contract' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
