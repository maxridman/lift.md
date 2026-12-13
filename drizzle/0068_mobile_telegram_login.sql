-- Mobile app (ADR-066): Telegram Mini App sign-in. telegram.launch_use keeps each
-- signed launch's hash for an hour so a launch opens at most one session; the
-- sign-in deletes old rows, so lift_app also needs DELETE on it. identity.session
-- records how a session was opened (Telegram sessions last 24 hours).
CREATE TABLE "telegram"."launch_use" (
	"hash" text PRIMARY KEY NOT NULL,
	"tg_user_id" bigint NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "launch_use_hash_ck" CHECK ("telegram"."launch_use"."hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "identity"."session" ADD COLUMN "origin" text DEFAULT 'password' NOT NULL;--> statement-breakpoint
CREATE INDEX "launch_use_used_at_idx" ON "telegram"."launch_use" USING btree ("used_at");--> statement-breakpoint
ALTER TABLE "identity"."session" ADD CONSTRAINT "session_origin_ck" CHECK ("identity"."session"."origin" IN ('password', 'telegram'));--> statement-breakpoint
GRANT DELETE ON "telegram"."launch_use" TO lift_app;--> statement-breakpoint
REVOKE UPDATE ON "telegram"."launch_use" FROM lift_app;
