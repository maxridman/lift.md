-- M2 phase 3: direct uploads (ADR-022, docs/DATABASE.md section 6).
-- documents.file.verify_requested_at: the uploader asked for the check once, so a
-- repeated "complete" can't queue another read of up to 200 MB. A pending-per-uploader
-- index for the per-user cap. A file belongs to one service log entry only.
-- Small tables in M2: the unique index is built in place.
DROP INDEX "servicing"."service_log_file_file_idx";--> statement-breakpoint
ALTER TABLE "documents"."file" ADD COLUMN "verify_requested_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "file_pending_uploader_idx" ON "documents"."file" USING btree ("uploaded_by") WHERE "documents"."file"."upload_status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "service_log_file_file_idx" ON "servicing"."service_log_file" USING btree ("file_id");