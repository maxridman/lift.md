-- Visit voice notes as text (Max, 2026-12-14: transcribed like the bot's). One row per audio file of a
-- service log entry; a row without text is the worker's lease on the speech-to-text call. FK to
-- documents.file by hand: cross-schema reference. The app login has no DELETE here: a lease is released
-- by moving claimed_at back.
CREATE TABLE "servicing"."file_transcript" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"entry_id" uuid NOT NULL,
	"claimed_at" timestamp with time zone NOT NULL,
	"transcribed_at" timestamp with time zone,
	"provider" text,
	"model" text,
	"language" text,
	"confidence" numeric(4, 3),
	"text" text,
	CONSTRAINT "file_transcript_text_ck" CHECK ("servicing"."file_transcript"."text" IS NULL OR char_length("servicing"."file_transcript"."text") <= 20000),
	CONSTRAINT "file_transcript_language_ck" CHECK ("servicing"."file_transcript"."language" IS NULL OR char_length("servicing"."file_transcript"."language") <= 8),
	CONSTRAINT "file_transcript_confidence_ck" CHECK ("servicing"."file_transcript"."confidence" IS NULL OR ("servicing"."file_transcript"."confidence" >= 0 AND "servicing"."file_transcript"."confidence" <= 1)),
	CONSTRAINT "file_transcript_done_ck" CHECK (("servicing"."file_transcript"."transcribed_at" IS NULL) = ("servicing"."file_transcript"."text" IS NULL) AND ("servicing"."file_transcript"."text" IS NULL) = ("servicing"."file_transcript"."provider" IS NULL) AND ("servicing"."file_transcript"."provider" IS NULL) = ("servicing"."file_transcript"."model" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "servicing"."file_transcript" ADD CONSTRAINT "file_transcript_entry_id_service_log_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "servicing"."service_log_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "file_transcript_entry_idx" ON "servicing"."file_transcript" USING btree ("entry_id");--> statement-breakpoint
ALTER TABLE "servicing"."file_transcript" ADD CONSTRAINT "file_transcript_file_fk" FOREIGN KEY ("file_id") REFERENCES "documents"."file"("id");