-- Quiet hours choice (ADR-097 amended, Max 2026-12-19): in quiet hours a notice goes at once without
-- sound (silent, the default, also for existing settings) or waits for their end (hold).
-- telegram.outbound.silent sends a message with disable_notification.
ALTER TABLE "notifications"."delivery_setting" ADD COLUMN "quiet_mode" text DEFAULT 'silent' NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram"."outbound" ADD COLUMN "silent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."delivery_setting" ADD CONSTRAINT "delivery_setting_quiet_mode_ck" CHECK ("notifications"."delivery_setting"."quiet_mode" IN ('silent', 'hold'));
