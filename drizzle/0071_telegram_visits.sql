-- Visits and live cards (Max 2026-12-14, ADR-063 amendment): one visit per lift, chat and
-- Chisinau day; every report on that lift joins it, and the chat shows one card that the bot
-- edits. Also: a shared location is a message kind (it finds the lift by its map pin), and a
-- row that only removes an answered question is a silent ("toast") row.
CREATE TABLE "telegram"."visit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"chat_id" uuid NOT NULL,
	"elevator_id" uuid NOT NULL,
	"day" date NOT NULL,
	"opened_by" uuid NOT NULL,
	"opened_at" timestamp with time zone NOT NULL,
	"last_report_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"close_reason" text,
	"card_tg_message_id" bigint,
	"card_version" integer DEFAULT 0 NOT NULL,
	"card_sent_version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "visit_close_reason_ck" CHECK ("telegram"."visit"."close_reason" IS NULL OR "telegram"."visit"."close_reason" IN ('button','day_end')),
	CONSTRAINT "visit_closed_ck" CHECK (("telegram"."visit"."closed_at" IS NULL) = ("telegram"."visit"."close_reason" IS NULL)
        AND coalesce("telegram"."visit"."close_reason" = 'button', false) = ("telegram"."visit"."closed_by" IS NOT NULL)),
	CONSTRAINT "visit_card_ck" CHECK ("telegram"."visit"."card_sent_version" BETWEEN 0 AND "telegram"."visit"."card_version")
);
--> statement-breakpoint
ALTER TABLE "telegram"."message" DROP CONSTRAINT "message_kind_ck";--> statement-breakpoint
ALTER TABLE "telegram"."outbound" DROP CONSTRAINT "outbound_sent_ck";--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD COLUMN "visit_id" uuid;--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD COLUMN "visit_id" uuid;--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD COLUMN "card_version" integer;--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_chat_id_chat_id_fk" FOREIGN KEY ("chat_id") REFERENCES "telegram"."chat"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_open_uq" ON "telegram"."visit" USING btree ("chat_id","elevator_id") WHERE "telegram"."visit"."closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "visit_elevator_idx" ON "telegram"."visit" USING btree ("elevator_id","day");--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_visit_id_visit_id_fk" FOREIGN KEY ("visit_id") REFERENCES "telegram"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD CONSTRAINT "outbound_visit_id_visit_id_fk" FOREIGN KEY ("visit_id") REFERENCES "telegram"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_visit_idx" ON "telegram"."message" USING btree ("visit_id","sent_at") WHERE "telegram"."message"."visit_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "outbound_visit_idx" ON "telegram"."outbound" USING btree ("visit_id") WHERE "telegram"."outbound"."visit_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_visit_ck" CHECK ("telegram"."message"."visit_id" IS NULL OR ("telegram"."message"."target_kind" = 'elevator' AND "telegram"."message"."elevator_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_kind_ck" CHECK ("telegram"."message"."kind" IN ('text','photo','video','voice','audio','document','location'));--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD CONSTRAINT "outbound_card_ck" CHECK (("telegram"."outbound"."visit_id" IS NULL) = ("telegram"."outbound"."card_version" IS NULL) AND ("telegram"."outbound"."visit_id" IS NULL OR NOT "telegram"."outbound"."toast"));--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD CONSTRAINT "outbound_sent_ck" CHECK ("telegram"."outbound"."toast" OR "telegram"."outbound"."visit_id" IS NOT NULL OR ("telegram"."outbound"."sent_at" IS NULL) = ("telegram"."outbound"."tg_message_id" IS NULL));--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_elevator_fk" FOREIGN KEY ("elevator_id") REFERENCES "register"."elevator"("id");--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_opened_by_fk" FOREIGN KEY ("opened_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_closed_by_fk" FOREIGN KEY ("closed_by") REFERENCES "identity"."user"("id");
--> statement-breakpoint
ALTER TABLE "telegram"."outbound" DROP CONSTRAINT "outbound_toast_ck";--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD CONSTRAINT "outbound_toast_ck" CHECK (NOT "telegram"."outbound"."toast" OR (("telegram"."outbound"."callback_id" IS NOT NULL OR "telegram"."outbound"."clear_message_id" IS NOT NULL) AND "telegram"."outbound"."tg_message_id" IS NULL));
