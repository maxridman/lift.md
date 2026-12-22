-- Contract files (ADR-101, plan .claude/plans/contract-files.plan.md): the signed copy and other
-- documents of a contract, uploaded on the contract page or in bulk on Register > Import. Generated
-- by drizzle-kit; this header and the cross-schema FKs at the end were added by hand. Removal is
-- soft (removed_at/by), so no DELETE is needed. register.contract.scan_file_id stays for now
-- (never written) and is dropped in a later release, so a running older app keeps working.
--> statement-breakpoint
CREATE TABLE "register"."contract_file" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"contract_id" uuid NOT NULL,
	"is_signed_copy" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	CONSTRAINT "contract_file_removed_ck" CHECK (("register"."contract_file"."removed_at" IS NULL) = ("register"."contract_file"."removed_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "register"."contract_file" ADD CONSTRAINT "contract_file_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "register"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_file_contract_idx" ON "register"."contract_file" USING btree ("contract_id") WHERE "register"."contract_file"."removed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "contract_file_created_by_idx" ON "register"."contract_file" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "contract_file_removed_by_idx" ON "register"."contract_file" USING btree ("removed_by") WHERE "register"."contract_file"."removed_by" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "contract_file_one_signed_uq" ON "register"."contract_file" USING btree ("contract_id") WHERE "register"."contract_file"."is_signed_copy" AND "register"."contract_file"."removed_at" IS NULL;
--> statement-breakpoint
-- Hand-written: cross-schema FKs (docs/DATABASE.md, foreign keys).
ALTER TABLE "register"."contract_file" ADD CONSTRAINT "contract_file_file_fk" FOREIGN KEY ("file_id") REFERENCES "documents"."file"("id");
--> statement-breakpoint
ALTER TABLE "register"."contract_file" ADD CONSTRAINT "contract_file_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "identity"."user"("id");
--> statement-breakpoint
ALTER TABLE "register"."contract_file" ADD CONSTRAINT "contract_file_removed_by_fk" FOREIGN KEY ("removed_by") REFERENCES "identity"."user"("id");
