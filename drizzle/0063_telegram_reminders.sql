-- M5 phase 9 (ADR-063, F8): one reminder a day per open stop, three at most; a reminder's button answer is a report with target_via 'reminder'.
CREATE TABLE "telegram"."reminder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"idle_period_id" uuid NOT NULL,
	"day" date NOT NULL,
	"elevator_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"sent_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "telegram"."message" DROP CONSTRAINT "message_via_ck";--> statement-breakpoint
CREATE UNIQUE INDEX "reminder_stop_day_uq" ON "telegram"."reminder" USING btree ("idle_period_id","day");--> statement-breakpoint
CREATE INDEX "reminder_user_idx" ON "telegram"."reminder" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "reminder_elevator_idx" ON "telegram"."reminder" USING btree ("elevator_id");--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_via_ck" CHECK ("telegram"."message"."target_via" IS NULL OR "telegram"."message"."target_via" IN ('code','qr','picked','burst','reviewer','reminder'));--> statement-breakpoint
ALTER TABLE "telegram"."reminder" ADD CONSTRAINT "reminder_idle_period_fk" FOREIGN KEY ("idle_period_id") REFERENCES "servicing"."idle_period"("id");--> statement-breakpoint
ALTER TABLE "telegram"."reminder" ADD CONSTRAINT "reminder_elevator_fk" FOREIGN KEY ("elevator_id") REFERENCES "register"."elevator"("id");--> statement-breakpoint
ALTER TABLE "telegram"."reminder" ADD CONSTRAINT "reminder_user_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id");
