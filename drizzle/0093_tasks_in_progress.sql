-- Telegram bot v2, PR F (ADR-093): an open task its assignee took on ("in progress").
ALTER TABLE "tasks"."task" ADD COLUMN "started_by" uuid;--> statement-breakpoint
ALTER TABLE "tasks"."task" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks"."task" ADD CONSTRAINT "task_started_ck" CHECK (("tasks"."task"."started_at" IS NULL) = ("tasks"."task"."started_by" IS NULL));