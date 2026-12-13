-- M8 phase 3 (ADR-061): document emails on notifications.delivery: display data, attachments
-- (file ids, read by the worker), what the email is about and who asked. A delivery with
-- attachments never carries a sealed secret.
ALTER TABLE "notifications"."delivery" ADD COLUMN "data" jsonb;--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD COLUMN "attachments" jsonb;--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD COLUMN "related_type" text;--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD COLUMN "related_id" uuid;--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD COLUMN "requested_by" uuid;--> statement-breakpoint
CREATE INDEX "delivery_related_idx" ON "notifications"."delivery" USING btree ("related_type","related_id") WHERE "notifications"."delivery"."related_type" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD CONSTRAINT "delivery_related_ck" CHECK (("notifications"."delivery"."related_type" IS NULL) = ("notifications"."delivery"."related_id" IS NULL) AND ("notifications"."delivery"."related_type" IS NULL OR "notifications"."delivery"."related_type" ~ '^[a-z_]+\.[a-z_]+$'));--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD CONSTRAINT "delivery_attachments_ck" CHECK ("notifications"."delivery"."attachments" IS NULL OR (jsonb_typeof("notifications"."delivery"."attachments") = 'array' AND jsonb_array_length("notifications"."delivery"."attachments") BETWEEN 1 AND 10 AND "notifications"."delivery"."secret_ciphertext" IS NULL));--> statement-breakpoint
ALTER TABLE "notifications"."delivery" ADD CONSTRAINT "delivery_data_ck" CHECK ("notifications"."delivery"."data" IS NULL OR jsonb_typeof("notifications"."delivery"."data") = 'object');