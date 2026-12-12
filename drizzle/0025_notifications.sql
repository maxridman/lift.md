-- M2 phase 9: in-app notifications (bell). One row per recipient; the user
-- marks their own rows read. lift_app gets SELECT, INSERT, UPDATE through the
-- schema's default privileges; no DELETE yet (retention comes with Phase 5).
CREATE TABLE "notifications"."notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"template" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "notification_template_ck" CHECK ("notifications"."notification"."template" ~ '^[a-z_]+(\.[a-z_]+)+$')
);
--> statement-breakpoint
CREATE INDEX "notification_user_idx" ON "notifications"."notification" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notification_user_unread_idx" ON "notifications"."notification" USING btree ("user_id","created_at" DESC NULLS LAST) WHERE "notifications"."notification"."read_at" IS NULL;--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD CONSTRAINT "notification_user_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id");
