-- Custom roles (ADR-045): the Global Admin creates roles and edits role
-- permissions in the app, so the app role may now write these two catalog
-- tables (0006 revoked it). identity.permission stays code-owned.
ALTER TABLE "identity"."role" ADD COLUMN "is_builtin" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD COLUMN "session_class" text DEFAULT 'office' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD COLUMN "name_ro" text;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD COLUMN "name_ru" text;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD COLUMN "name_en" text;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."role" ADD CONSTRAINT "role_session_class_ck" CHECK ("identity"."role"."session_class" IN ('office_idle','office','field'));--> statement-breakpoint
ALTER TABLE "identity"."role" ADD CONSTRAINT "role_custom_names_ck" CHECK ("identity"."role"."is_builtin" OR (length(trim("identity"."role"."name_ro")) BETWEEN 1 AND 80 AND length(trim("identity"."role"."name_ru")) BETWEEN 1 AND 80 AND length(trim("identity"."role"."name_en")) BETWEEN 1 AND 80));--> statement-breakpoint
UPDATE "identity"."role" SET "session_class" = CASE
  WHEN "code" IN ('global_admin','admin','accounting','management') THEN 'office_idle'
  WHEN "code" IN ('technician','installation') THEN 'field'
  ELSE 'office' END;--> statement-breakpoint
GRANT INSERT, DELETE ON identity.role TO lift_app;--> statement-breakpoint
GRANT UPDATE (session_class, name_ro, name_ru, name_en) ON identity.role TO lift_app;--> statement-breakpoint
GRANT INSERT, DELETE ON identity.role_permission TO lift_app;--> statement-breakpoint
-- Defence in depth for the app role (the service checks the same rules):
-- it can't create a built-in role, delete one, change the Global Admin role
-- or its permissions. The migrating owner (catalog sync) is not limited.
CREATE FUNCTION identity.guard_role_write() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE
  app boolean := pg_has_role(current_user, 'lift_app', 'MEMBER')
                 AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user);
  target text;
BEGIN
  IF NOT app THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_TABLE_NAME = 'role' THEN
    IF TG_OP = 'INSERT' AND NEW.is_builtin THEN
      RAISE EXCEPTION 'built-in roles come from code' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' AND OLD.is_builtin THEN
      RAISE EXCEPTION 'a built-in role cannot be deleted' USING ERRCODE = '42501';
    END IF;
    target := COALESCE(NEW.code, OLD.code);
  ELSE
    target := COALESCE(NEW.role_code, OLD.role_code);
  END IF;
  IF target = 'global_admin' THEN
    RAISE EXCEPTION 'the Global Admin role cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;--> statement-breakpoint
CREATE TRIGGER role_guard BEFORE INSERT OR UPDATE OR DELETE ON identity.role
  FOR EACH ROW EXECUTE FUNCTION identity.guard_role_write();--> statement-breakpoint
CREATE TRIGGER role_permission_guard BEFORE INSERT OR DELETE ON identity.role_permission
  FOR EACH ROW EXECUTE FUNCTION identity.guard_role_write();
