CREATE TABLE "identity"."two_factor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" uuid NOT NULL,
	"verified" boolean DEFAULT true NOT NULL,
	"failed_verification_count" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	CONSTRAINT "two_factor_user_uq" UNIQUE("user_id")
);
--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "two_factor_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Phase 5 (ADR-068): a user's second factor follows their role. Nobody sets
-- two_factor_enabled directly, not Better Auth and not the app: on every
-- insert or update it is recomputed from identity.role.requires_2fa, which
-- the catalogue sync writes from REQUIRES_2FA in code.
CREATE FUNCTION identity.user_two_factor_from_role() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.two_factor_enabled := COALESCE(
    (SELECT r.requires_2fa FROM identity.role r WHERE r.code = NEW.role_code), false);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_two_factor_from_role
  BEFORE INSERT OR UPDATE OF role_code, two_factor_enabled ON identity."user"
  FOR EACH ROW EXECUTE FUNCTION identity.user_two_factor_from_role();
--> statement-breakpoint
-- A role that starts or stops requiring 2FA carries its users along.
CREATE FUNCTION identity.role_two_factor_to_users() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE identity."user" u SET two_factor_enabled = NEW.requires_2fa
   WHERE u.role_code = NEW.code AND u.two_factor_enabled IS DISTINCT FROM NEW.requires_2fa;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER role_two_factor_to_users
  AFTER UPDATE OF requires_2fa ON identity.role
  FOR EACH ROW WHEN (OLD.requires_2fa IS DISTINCT FROM NEW.requires_2fa)
  EXECUTE FUNCTION identity.role_two_factor_to_users();
--> statement-breakpoint
UPDATE identity."user" u SET two_factor_enabled = r.requires_2fa
  FROM identity.role r WHERE r.code = u.role_code;
