-- Telegram bot v2, PR E (ADR-092): an installation report keeps its project and,
-- once known, the project's lift (message and suggestion elevator_id with target_kind project).
ALTER TABLE "telegram"."message" DROP CONSTRAINT "message_target_ck";--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" DROP CONSTRAINT "suggestion_target_ck";--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_target_ck" CHECK (("telegram"."message"."target_kind" IS NULL AND "telegram"."message"."elevator_id" IS NULL AND "telegram"."message"."project_id" IS NULL)
        OR ("telegram"."message"."target_kind" = 'elevator' AND "telegram"."message"."elevator_id" IS NOT NULL AND "telegram"."message"."project_id" IS NULL)
        OR ("telegram"."message"."target_kind" = 'project' AND "telegram"."message"."project_id" IS NOT NULL)
        OR ("telegram"."message"."target_kind" = 'none' AND "telegram"."message"."elevator_id" IS NULL AND "telegram"."message"."project_id" IS NULL));--> statement-breakpoint
ALTER TABLE "telegram"."suggestion" ADD CONSTRAINT "suggestion_target_ck" CHECK (("telegram"."suggestion"."target_kind" = 'elevator' AND "telegram"."suggestion"."elevator_id" IS NOT NULL AND "telegram"."suggestion"."project_id" IS NULL)
        OR ("telegram"."suggestion"."target_kind" = 'project' AND "telegram"."suggestion"."project_id" IS NOT NULL)
        OR ("telegram"."suggestion"."target_kind" = 'none' AND "telegram"."suggestion"."elevator_id" IS NULL AND "telegram"."suggestion"."project_id" IS NULL));