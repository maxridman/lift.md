-- Telegram bot v2, PR D (ADR-091): the bot may be a group admin that deletes messages,
-- and a closed visit's chat is cleaned once (only the card stays).
ALTER TABLE "telegram"."chat" DROP CONSTRAINT "chat_member_ck";--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD COLUMN "chat_cleaned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "telegram"."chat" ADD CONSTRAINT "chat_member_ck" CHECK ("telegram"."chat"."bot_member" IN ('member','admin','left'));--> statement-breakpoint
-- Visits closed before this release keep their messages.
UPDATE "telegram"."visit" SET "chat_cleaned_at" = "closed_at" WHERE "closed_at" IS NOT NULL;
