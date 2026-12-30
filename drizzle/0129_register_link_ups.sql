-- Dispatcher link and UPS of an elevator, and the reminder of its half-yearly full discharge (ADR-118). Additive: the previous image ignores the new columns.
CREATE TABLE "servicing"."ups_reminder" (
	"elevator_id" uuid PRIMARY KEY NOT NULL,
	"due_on" date NOT NULL,
	"sent_on" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "servicing"."service_log_entry" DROP CONSTRAINT "service_log_kind_ck";--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD COLUMN "dispatcher_link" boolean;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD COLUMN "dispatcher_link_type" text;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD COLUMN "ups" boolean;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD COLUMN "ups_since" date;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_dispatcher_link_ck" CHECK ("register"."elevator"."dispatcher_link_type" IS NULL OR ("register"."elevator"."dispatcher_link" IS TRUE AND "register"."elevator"."dispatcher_link_type" IN ('gsm','phone_cable')));--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_ups_ck" CHECK (("register"."elevator"."ups" IS TRUE) = ("register"."elevator"."ups_since" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "servicing"."service_log_entry" ADD CONSTRAINT "service_log_kind_ck" CHECK ("servicing"."service_log_entry"."kind" IN ('maintenance_visit','repair','inspection','emergency_call','note','document','false_call','rescue','ups_discharge'));--> statement-breakpoint
ALTER TABLE "servicing"."ups_reminder" ADD CONSTRAINT "ups_reminder_elevator_fk" FOREIGN KEY ("elevator_id") REFERENCES "register"."elevator"("id");
