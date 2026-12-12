CREATE TYPE "register"."building_type" AS ENUM('residential', 'commercial');--> statement-breakpoint
CREATE TYPE "register"."equipment_kind" AS ENUM('passenger_elevator', 'freight_elevator', 'escalator', 'lifting_platform', 'other');--> statement-breakpoint
CREATE TYPE "register"."idle_fee_policy" AS ENUM('pro_rata_calendar_days', 'fixed_per_idle_day', 'waive_if_idle_at_least', 'no_adjustment');--> statement-breakpoint
CREATE SEQUENCE "register"."elevator_code_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "register"."building" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"type" "register"."building_type" NOT NULL,
	"name" text,
	"address_line" text NOT NULL,
	"locality" text DEFAULT 'Chișinău' NOT NULL,
	"district" text,
	"lat" numeric(9, 6),
	"lon" numeric(9, 6),
	"external_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "building_external_ref_unique" UNIQUE("external_ref")
);
--> statement-breakpoint
CREATE TABLE "register"."client" (
	"id" uuid PRIMARY KEY NOT NULL,
	"legal_name" text NOT NULL,
	"short_name" text,
	"legal_form" text,
	"idno" char(13),
	"vat_payer_code" text,
	"legal_address" text NOT NULL,
	"email" "citext",
	"phone" text,
	"document_locale" text DEFAULT 'ro' NOT NULL,
	"external_ref" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "client_idno_unique" UNIQUE("idno"),
	CONSTRAINT "client_external_ref_unique" UNIQUE("external_ref"),
	CONSTRAINT "client_idno_ck" CHECK ("register"."client"."idno" ~ '^[0-9]{13}$'),
	CONSTRAINT "client_document_locale_ck" CHECK ("register"."client"."document_locale" IN ('ro','ru')),
	CONSTRAINT "client_legal_name_ck" CHECK (length(trim("register"."client"."legal_name")) BETWEEN 1 AND 300)
);
--> statement-breakpoint
CREATE TABLE "register"."client_bank_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"iban" text NOT NULL,
	"bank_bic" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "client_bank_account_iban_unique" UNIQUE("iban"),
	CONSTRAINT "client_bank_account_iban_ck" CHECK ("register"."client_bank_account"."iban" ~ '^MD[0-9]{2}[A-Z0-9]{20}$')
);
--> statement-breakpoint
CREATE TABLE "register"."client_contact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"position" text,
	"phone" text,
	"email" "citext",
	"receives_documents" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "register"."contract" (
	"id" uuid PRIMARY KEY NOT NULL,
	"client_id" uuid NOT NULL,
	"kind" text DEFAULT 'servicing' NOT NULL,
	"number" text NOT NULL,
	"signed_on" date NOT NULL,
	"validity" daterange NOT NULL,
	"payment_terms_days" smallint DEFAULT 15 NOT NULL,
	"idle_fee_policy" "register"."idle_fee_policy" DEFAULT 'pro_rata_calendar_days' NOT NULL,
	"idle_fee_params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"scan_file_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	CONSTRAINT "contract_number_unique" UNIQUE("number"),
	CONSTRAINT "contract_id_client_uq" UNIQUE("id","client_id"),
	CONSTRAINT "contract_kind_ck" CHECK ("register"."contract"."kind" IN ('servicing','installation','supply')),
	CONSTRAINT "contract_validity_ck" CHECK (NOT isempty("register"."contract"."validity") AND NOT lower_inf("register"."contract"."validity")),
	CONSTRAINT "contract_payment_terms_ck" CHECK ("register"."contract"."payment_terms_days" BETWEEN 0 AND 180),
	CONSTRAINT "contract_status_ck" CHECK ("register"."contract"."status" IN ('draft','active','terminated')),
	CONSTRAINT "contract_idle_params_ck" CHECK (("register"."contract"."idle_fee_policy" = 'fixed_per_idle_day' AND "register"."contract"."idle_fee_params" ? 'perDayBani')
        OR ("register"."contract"."idle_fee_policy" = 'waive_if_idle_at_least' AND "register"."contract"."idle_fee_params" ? 'thresholdDays')
        OR "register"."contract"."idle_fee_policy" IN ('pro_rata_calendar_days','no_adjustment'))
);
--> statement-breakpoint
CREATE TABLE "register"."contract_unit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contract_id" uuid NOT NULL,
	"elevator_id" uuid NOT NULL,
	"coverage" daterange NOT NULL,
	"line_description_ro" text DEFAULT 'Deservirea tehnică a ascensorului' NOT NULL,
	"line_description_ru" text DEFAULT 'Техническое обслуживание лифта' NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "contract_unit_coverage_ck" CHECK (NOT isempty("register"."contract_unit"."coverage") AND NOT lower_inf("register"."contract_unit"."coverage"))
);
--> statement-breakpoint
CREATE TABLE "register"."elevator" (
	"id" uuid PRIMARY KEY NOT NULL,
	"building_id" uuid NOT NULL,
	"kind" "register"."equipment_kind" DEFAULT 'passenger_elevator' NOT NULL,
	"internal_code" text NOT NULL,
	"entrance" text,
	"registration_no" text,
	"manufacturer" text,
	"model" text,
	"serial_no" text,
	"capacity_kg" integer,
	"stops" smallint,
	"commissioned_on" date,
	"status" text DEFAULT 'active' NOT NULL,
	"external_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "elevator_internal_code_unique" UNIQUE("internal_code"),
	CONSTRAINT "elevator_external_ref_unique" UNIQUE("external_ref"),
	CONSTRAINT "elevator_capacity_ck" CHECK ("register"."elevator"."capacity_kg" > 0),
	CONSTRAINT "elevator_stops_ck" CHECK ("register"."elevator"."stops" > 0),
	CONSTRAINT "elevator_status_ck" CHECK ("register"."elevator"."status" IN ('active','decommissioned')),
	CONSTRAINT "elevator_code_ck" CHECK ("register"."elevator"."internal_code" ~ '^L-[0-9]{6,}$')
);
--> statement-breakpoint
CREATE TABLE "register"."fee_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contract_unit_id" uuid NOT NULL,
	"effective" daterange NOT NULL,
	"monthly_fee_bani" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "fee_version_amount_ck" CHECK ("register"."fee_version"."monthly_fee_bani" >= 0),
	CONSTRAINT "fee_version_effective_ck" CHECK (NOT isempty("register"."fee_version"."effective") AND NOT lower_inf("register"."fee_version"."effective")
        AND extract(day FROM lower("register"."fee_version"."effective")) = 1
        AND (upper_inf("register"."fee_version"."effective") OR extract(day FROM upper("register"."fee_version"."effective")) = 1))
);
--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."client_bank_account" ADD CONSTRAINT "client_bank_account_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."client_contact" ADD CONSTRAINT "client_contact_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."contract" ADD CONSTRAINT "contract_client_id_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "register"."client"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."contract_unit" ADD CONSTRAINT "contract_unit_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "register"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."contract_unit" ADD CONSTRAINT "contract_unit_elevator_id_elevator_id_fk" FOREIGN KEY ("elevator_id") REFERENCES "register"."elevator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_building_id_building_id_fk" FOREIGN KEY ("building_id") REFERENCES "register"."building"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "register"."fee_version" ADD CONSTRAINT "fee_version_contract_unit_id_contract_unit_id_fk" FOREIGN KEY ("contract_unit_id") REFERENCES "register"."contract_unit"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "building_client_idx" ON "register"."building" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "building_address_trgm" ON "register"."building" USING gin ("address_line" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "client_name_trgm" ON "register"."client" USING gin ("legal_name" gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "one_primary_iban" ON "register"."client_bank_account" USING btree ("client_id") WHERE "register"."client_bank_account"."is_primary" AND "register"."client_bank_account"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "client_bank_account_client_idx" ON "register"."client_bank_account" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "client_contact_client_idx" ON "register"."client_contact" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "contract_client_idx" ON "register"."contract" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "contract_unit_contract_idx" ON "register"."contract_unit" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "contract_unit_elevator_idx" ON "register"."contract_unit" USING btree ("elevator_id");--> statement-breakpoint
CREATE INDEX "elevator_building_idx" ON "register"."elevator" USING btree ("building_id");--> statement-breakpoint
CREATE INDEX "fee_version_unit_idx" ON "register"."fee_version" USING btree ("contract_unit_id");
