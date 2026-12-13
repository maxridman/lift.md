-- M5 phase 7 (ADR-063, F6): a quick action that needs one more message (reason, part, progress) opens a 'detail' step.
ALTER TABLE "telegram"."conversation" DROP CONSTRAINT "conversation_step_ck";--> statement-breakpoint
ALTER TABLE "telegram"."conversation" ADD CONSTRAINT "conversation_step_ck" CHECK ("telegram"."conversation"."step" IN ('pick','search','detail'));