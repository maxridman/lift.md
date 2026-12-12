-- A grant, revoke or removal may go without a reason (Max 2026-12-12); empty is stored as NULL.
ALTER TABLE "identity"."user_permission_override" DROP CONSTRAINT "override_reason_ck";--> statement-breakpoint
ALTER TABLE "identity"."user_permission_override" ALTER COLUMN "reason" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."user_permission_override" ADD CONSTRAINT "override_reason_ck" CHECK ("identity"."user_permission_override"."reason" IS NULL OR length(trim("identity"."user_permission_override"."reason")) >= 1);
