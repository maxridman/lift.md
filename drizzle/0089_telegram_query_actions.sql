-- CRM revision 2 T3b (ADR-090): installation queries. An installer's problem can block the
-- launch (suggestion.blocks_launch; cleared by blocker_solved_at/by); the office asks the field
-- from a query card (query_question, the answer is a Telegram reply), makes tasks from it
-- (query_task; tasks source 'query') and closes the card (suggestion status 'archived').
CREATE TABLE "telegram"."query_question" (
	"id" uuid PRIMARY KEY NOT NULL,
	"message_id" uuid NOT NULL,
	"visit_id" uuid,
	"asked_by" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"text" text NOT NULL,
	"outbound_id" uuid NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "query_question_text_ck" CHECK (length("telegram"."query_question"."text") BETWEEN 1 AND 1000),
	CONSTRAINT "query_question_answer_ck" CHECK (("telegram"."query_question"."answer" IS NULL) = ("telegram"."query_question"."answered_at" IS NULL)
        AND ("telegram"."query_question"."answer" IS NULL OR length("telegram"."query_question"."answer") BETWEEN 1 AND 4096))
);
--> statement-breakpoint
CREATE TABLE "telegram"."query_task" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"message_id" uuid NOT NULL,
	"visit_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks"."task" DROP CONSTRAINT "task_source_ck";--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" DROP CONSTRAINT "suggestion_status_ck";--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" DROP CONSTRAINT "suggestion_decided_ck";--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD COLUMN "blocks_launch" boolean;--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD COLUMN "blocker_solved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD COLUMN "blocker_solved_by" uuid;--> statement-breakpoint
ALTER TABLE "telegram"."query_question" ADD CONSTRAINT "query_question_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "telegram"."message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram"."query_question" ADD CONSTRAINT "query_question_visit_id_visit_id_fk" FOREIGN KEY ("visit_id") REFERENCES "telegram"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram"."query_question" ADD CONSTRAINT "query_question_outbound_id_outbound_id_fk" FOREIGN KEY ("outbound_id") REFERENCES "telegram"."outbound"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram"."query_task" ADD CONSTRAINT "query_task_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "telegram"."message"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram"."query_task" ADD CONSTRAINT "query_task_visit_id_visit_id_fk" FOREIGN KEY ("visit_id") REFERENCES "telegram"."visit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "query_question_message_idx" ON "telegram"."query_question" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "query_question_visit_idx" ON "telegram"."query_question" USING btree ("visit_id") WHERE "telegram"."query_question"."visit_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "query_question_outbound_uq" ON "telegram"."query_question" USING btree ("outbound_id");--> statement-breakpoint
CREATE INDEX "query_task_message_idx" ON "telegram"."query_task" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "query_task_visit_idx" ON "telegram"."query_task" USING btree ("visit_id") WHERE "telegram"."query_task"."visit_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "outbound_tg_msg_idx" ON "telegram"."outbound" USING btree ("tg_chat_id","tg_message_id") WHERE "telegram"."outbound"."tg_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "suggestion_blocker_idx" ON "telegram"."suggestion" USING btree ("project_id") WHERE "telegram"."suggestion"."blocks_launch" AND "telegram"."suggestion"."blocker_solved_at" IS NULL;--> statement-breakpoint
ALTER TABLE "tasks"."task" ADD CONSTRAINT "task_source_ck" CHECK (source IN ('crm','telegram','roster','purchase','query'));--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD CONSTRAINT "suggestion_blocker_solved_ck" CHECK (("telegram"."suggestion"."blocker_solved_at" IS NULL) = ("telegram"."suggestion"."blocker_solved_by" IS NULL)
        AND ("telegram"."suggestion"."blocker_solved_at" IS NULL OR "telegram"."suggestion"."blocks_launch" IS TRUE));--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD CONSTRAINT "suggestion_status_ck" CHECK ("telegram"."suggestion"."status" IN ('pending','confirmed','rejected','superseded','archived'));--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD CONSTRAINT "suggestion_decided_ck" CHECK (("telegram"."suggestion"."status" IN ('confirmed','rejected','archived')) = ("telegram"."suggestion"."decided_at" IS NOT NULL)
        AND ("telegram"."suggestion"."decided_at" IS NULL) = ("telegram"."suggestion"."decided_by" IS NULL));--> statement-breakpoint
ALTER TABLE "telegram"."query_question" ADD CONSTRAINT "query_question_asked_by_fk" FOREIGN KEY ("asked_by") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "telegram"."query_question" ADD CONSTRAINT "query_question_to_user_fk" FOREIGN KEY ("to_user_id") REFERENCES "identity"."user"("id");--> statement-breakpoint
ALTER TABLE "telegram"."query_task" ADD CONSTRAINT "query_task_task_fk" FOREIGN KEY ("task_id") REFERENCES "tasks"."task"("id");--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD CONSTRAINT "suggestion_blocker_solved_by_fk" FOREIGN KEY ("blocker_solved_by") REFERENCES "identity"."user"("id");
