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
GRANT INSERT, UPDATE, DELETE ON identity.role TO lift_app;--> statement-breakpoint
GRANT INSERT, DELETE ON identity.role_permission TO lift_app;
