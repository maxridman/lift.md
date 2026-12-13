-- M5 phase 10 (ADR-063, F10): the reply language a person chose with /language; null follows Telegram's language_code.
ALTER TABLE "telegram"."user_link" ADD COLUMN "bot_locale" text;--> statement-breakpoint
ALTER TABLE "telegram"."user_link" ADD CONSTRAINT "user_link_bot_locale_ck" CHECK ("telegram"."user_link"."bot_locale" IS NULL OR "telegram"."user_link"."bot_locale" IN ('ro', 'ru'));
