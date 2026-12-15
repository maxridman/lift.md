-- CRM revision 2 PR G (ADR-084): a purchase request's buyer gets a task (source 'purchase', ref = the request).
ALTER TABLE "tasks"."task" DROP CONSTRAINT "task_source_ck";--> statement-breakpoint
ALTER TABLE "tasks"."task" DROP CONSTRAINT "task_source_ref_ck";--> statement-breakpoint
ALTER TABLE "tasks"."task" ADD CONSTRAINT "task_source_ck" CHECK (source IN ('crm','telegram','roster','purchase'));--> statement-breakpoint
ALTER TABLE "tasks"."task" ADD CONSTRAINT "task_source_ref_ck" CHECK (("tasks"."task"."source" IN ('telegram','roster','purchase')) = ("tasks"."task"."source_ref" IS NOT NULL));