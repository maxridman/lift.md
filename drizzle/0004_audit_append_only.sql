-- M1 phase 2: the audit log is append-only for everyone, not only for
-- lift_app (whose grants already exclude UPDATE and DELETE, migration 0002).
-- Hand-written: triggers are outside drizzle-kit.
CREATE FUNCTION audit.refuse_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'audit.audit_log is append-only (% refused)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit.audit_log
  FOR EACH ROW EXECUTE FUNCTION audit.refuse_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON audit.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_change();
--> statement-breakpoint
-- Hard delete is allowed where soft delete isn't the rule (docs/DATABASE.md 10):
-- published outbox rows and expired idempotency keys are cleaned up by jobs.
GRANT DELETE ON platform.outbox, platform.idempotency_key TO lift_app;
