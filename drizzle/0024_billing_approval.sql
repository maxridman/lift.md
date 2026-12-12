-- M2 phase 8 (ADR-052): the supplier details printed on documents, one row.
-- Approval (billing.approveStatements) copies them into the version snapshot.
CREATE TABLE "billing"."company_profile" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"legal_name" text NOT NULL,
	"idno" char(13) NOT NULL,
	"vat_code" text,
	"office_address" text NOT NULL,
	"legal_address" text NOT NULL,
	"phone" text,
	"email" text,
	"website" text,
	"iban" text,
	"bank_name" text,
	"signer_name" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "company_profile_single_ck" CHECK ("billing"."company_profile"."id" = 1),
	CONSTRAINT "company_profile_idno_ck" CHECK ("billing"."company_profile"."idno" ~ '^[0-9]{13}$')
);

--> statement-breakpoint
ALTER TABLE "billing"."company_profile" ADD CONSTRAINT "company_profile_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "identity"."user"("id");
