CREATE TABLE "procurement"."purchase_request_file" (
	"request_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_request_file_request_id_file_id_pk" PRIMARY KEY("request_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "servicing"."spare_part_file" (
	"spare_part_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "spare_part_file_spare_part_id_file_id_pk" PRIMARY KEY("spare_part_id","file_id")
);
--> statement-breakpoint
ALTER TABLE "servicing"."spare_part_charge" DROP CONSTRAINT "spare_part_approved_ck";--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request" ADD COLUMN "assignee_id" uuid;--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request" ADD COLUMN "reference_url" text;--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request_file" ADD CONSTRAINT "purchase_request_file_request_id_purchase_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "procurement"."purchase_request"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "servicing"."spare_part_file" ADD CONSTRAINT "spare_part_file_spare_part_id_spare_part_charge_id_fk" FOREIGN KEY ("spare_part_id") REFERENCES "servicing"."spare_part_charge"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_request_file_file_idx" ON "procurement"."purchase_request_file" USING btree ("file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "spare_part_file_file_idx" ON "servicing"."spare_part_file" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "purchase_request_assignee_idx" ON "procurement"."purchase_request" USING btree ("assignee_id") WHERE "procurement"."purchase_request"."assignee_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request" ADD CONSTRAINT "purchase_request_url_ck" CHECK ("procurement"."purchase_request"."reference_url" IS NULL OR ("procurement"."purchase_request"."reference_url" ~* '^https?://[^[:space:]]+$' AND length("procurement"."purchase_request"."reference_url") <= 500));--> statement-breakpoint
ALTER TABLE "servicing"."spare_part_charge" ADD CONSTRAINT "spare_part_approved_ck" CHECK ("servicing"."spare_part_charge"."status" <> 'approved' OR ("servicing"."spare_part_charge"."approved_by" IS NOT NULL AND "servicing"."spare_part_charge"."approved_at" IS NOT NULL));--> statement-breakpoint
-- Hand-written (CRM revision 1, remark 2, ADR-074): cross-schema FKs.
ALTER TABLE "servicing"."spare_part_file" ADD CONSTRAINT "spare_part_file_file_fk" FOREIGN KEY ("file_id") REFERENCES "documents"."file"("id");--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request_file" ADD CONSTRAINT "purchase_request_file_file_fk" FOREIGN KEY ("file_id") REFERENCES "documents"."file"("id");--> statement-breakpoint
ALTER TABLE "procurement"."purchase_request" ADD CONSTRAINT "purchase_request_assignee_fk" FOREIGN KEY ("assignee_id") REFERENCES "identity"."user"("id");
