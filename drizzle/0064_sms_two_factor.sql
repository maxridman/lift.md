ALTER TABLE "notifications"."delivery" DROP CONSTRAINT "delivery_channel_ck";--> statement-breakpoint
ALTER TABLE "identity"."user" ADD COLUMN "two_factor_channel" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD CONSTRAINT "user_two_factor_channel_ck" CHECK ("identity"."user"."two_factor_channel" IN ('email','sms'));--> statement-breakpoint
ALTER TABLE "identity"."user" ADD CONSTRAINT "user_two_factor_sms_phone_ck" CHECK ("identity"."user"."two_factor_channel" = 'email' OR ("identity"."user"."phone_number" IS NOT NULL AND "identity"."user"."phone_number_verified"));--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD CONSTRAINT "delivery_channel_ck" CHECK ("notifications"."delivery"."channel" IN ('email','telegram','sms'));--> statement-breakpoint
-- Phase 5 (ADR-069): a phone number is verified by an SMS code its owner types
-- back. A new or removed number is no longer verified, and codes fall back to
-- email, whoever changed it (an admin editing the user, a future import).
CREATE OR REPLACE FUNCTION identity.user_phone_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.phone_number IS DISTINCT FROM OLD.phone_number THEN
    NEW.phone_number_verified := false;
    NEW.two_factor_channel := 'email';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS user_phone_changed ON identity."user";
CREATE TRIGGER user_phone_changed
  BEFORE UPDATE OF phone_number ON identity."user"
  FOR EACH ROW EXECUTE FUNCTION identity.user_phone_changed();
