-- CRM revision 2 T2 (ADR-088): a technician closes a visit with a reason (done,
-- needs parts, will return, other; a rescue closes itself), and a visit still open
-- is reminded every 30 minutes (reminded_at). 'button' stays for earlier closes.
ALTER TABLE "telegram"."visit" DROP CONSTRAINT "visit_close_reason_ck";--> statement-breakpoint
ALTER TABLE "telegram"."visit" DROP CONSTRAINT "visit_closed_ck";--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_close_reason_ck" CHECK ("telegram"."visit"."close_reason" IS NULL OR "telegram"."visit"."close_reason" IN ('button','day_end','done','needs_parts','will_return','other','rescue'));--> statement-breakpoint
ALTER TABLE "telegram"."visit" ADD CONSTRAINT "visit_closed_ck" CHECK (("telegram"."visit"."closed_at" IS NULL) = ("telegram"."visit"."close_reason" IS NULL)
        AND coalesce("telegram"."visit"."close_reason" <> 'day_end', false) = ("telegram"."visit"."closed_by" IS NOT NULL));