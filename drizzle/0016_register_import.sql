-- M1 phase 10: register XLSX imports (docs/DATABASE.md section 6). Generated
-- by drizzle-kit; cross-schema FKs and the row-delete grant added by hand.
CREATE TABLE "register"."import_batch" (
	"id" uuid PRIMARY KEY NOT NULL,
	"file_id" uuid NOT NULL,
	"kind" text DEFAULT 'register_full' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"row_count" integer,
	"ok_count" integer,
	"error_count" integer,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"finished_at" timestamp with time zone,
	"committed_at" timestamp with time zone,
	"committed_by" uuid,
	CONSTRAINT "import_batch_kind_ck" CHECK ("register"."import_batch"."kind" IN ('register_full')),
	CONSTRAINT "import_batch_status_ck" CHECK ("register"."import_batch"."status" IN ('queued','parsing','validated','committing','committed','failed'))
);
--> statement-breakpoint
CREATE TABLE "register"."import_row" (
	"batch_id" uuid NOT NULL,
	"sheet" text NOT NULL,
	"row_no" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"external_ref" text,
	"outcome" text NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entity_type" text,
	"entity_id" uuid,
	CONSTRAINT "import_row_batch_id_sheet_row_no_pk" PRIMARY KEY("batch_id","sheet","row_no"),
	CONSTRAINT "import_row_no_ck" CHECK ("register"."import_row"."row_no" >= 1),
	CONSTRAINT "import_row_outcome_ck" CHECK ("register"."import_row"."outcome" IN ('create','update','unchanged','error','warning'))
);
--> statement-breakpoint
ALTER TABLE "register"."import_row" ADD CONSTRAINT "import_row_batch_id_import_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "register"."import_batch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batch_created_idx" ON "register"."import_batch" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "import_row_errors_idx" ON "register"."import_row" USING btree ("batch_id") WHERE "register"."import_row"."outcome" = 'error';--> statement-breakpoint
ALTER TABLE register.import_batch
  ADD CONSTRAINT import_batch_file_fk FOREIGN KEY (file_id) REFERENCES documents.file(id),
  ADD CONSTRAINT import_batch_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT import_batch_committed_by_fk FOREIGN KEY (committed_by) REFERENCES identity."user"(id);
--> statement-breakpoint
-- A re-validated batch replaces its own rows before committing.
GRANT DELETE ON register.import_row TO lift_app;
