-- Telegram bot v2 (ADR-091): a message naming no lift joins the sender's open visit
-- (target_via 'visit'); a visit closes with the lift's state (in_service, out_of_service)
-- or by itself at 20:00 (auto, no closer, like day_end).
ALTER TABLE "telegram"."message" DROP CONSTRAINT "message_via_ck";--> statement-breakpoint
ALTER TABLE "telegram"."visit" DROP CONSTRAINT "visit_close_reason_ck";--> statement-breakpoint
ALTER TABLE "telegram"."visit" DROP CONSTRAINT "visit_closed_ck";--> statement-breakpoint
ALTER TABLE "telegram"."message" ADD CONSTRAINT "message_via_ck" CHECK ("telegram"."message"."target_via" IS NULL OR "telegram"."message"."target_via" IN ('code','qr','picked','burst','reviewer','reminder','visit'));--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_close_reason_ck" CHECK ("telegram"."visit"."close_reason" IS NULL OR "telegram"."visit"."close_reason" IN ('button','day_end','done','needs_parts','will_return','other','rescue','in_service','out_of_service','auto'));--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_closed_ck" CHECK (("telegram"."visit"."closed_at" IS NULL) = ("telegram"."visit"."close_reason" IS NULL)
        AND coalesce("telegram"."visit"."close_reason" NOT IN ('day_end', 'auto'), false) = ("telegram"."visit"."closed_by" IS NOT NULL));