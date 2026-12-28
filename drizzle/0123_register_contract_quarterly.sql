CREATE TABLE "register"."contract_quarterly" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contract_id" uuid NOT NULL,
	"effective" daterange NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	CONSTRAINT "contract_quarterly_effective_ck" CHECK (NOT isempty("register"."contract_quarterly"."effective") AND NOT lower_inf("register"."contract_quarterly"."effective")
        AND extract(day FROM lower("register"."contract_quarterly"."effective")) = 1
        AND extract(month FROM lower("register"."contract_quarterly"."effective")) IN (1,4,7,10)
        AND (upper_inf("register"."contract_quarterly"."effective") OR (extract(day FROM upper("register"."contract_quarterly"."effective")) = 1
          AND extract(month FROM upper("register"."contract_quarterly"."effective")) IN (1,4,7,10)))),
	CONSTRAINT "contract_quarterly_cancelled_ck" CHECK (("register"."contract_quarterly"."cancelled_at" IS NULL) = ("register"."contract_quarterly"."cancelled_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "register"."contract_quarterly" ADD CONSTRAINT "contract_quarterly_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "register"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contract_quarterly_contract_idx" ON "register"."contract_quarterly" USING btree ("contract_id");--> statement-breakpoint
-- A contract has one statement cycle on any day (docs/DATABASE.md section 3, ADR-113).
ALTER TABLE register.contract_quarterly
  ADD CONSTRAINT contract_quarterly_no_overlap
  EXCLUDE USING gist (contract_id WITH =, effective WITH &&) WHERE (cancelled_at IS NULL);
--> statement-breakpoint
-- Who set or cancelled it (cross-schema FKs are hand-written, ADR-002).
ALTER TABLE register.contract_quarterly
  ADD CONSTRAINT contract_quarterly_created_by_fk FOREIGN KEY (created_by) REFERENCES identity."user"(id),
  ADD CONSTRAINT contract_quarterly_cancelled_by_fk FOREIGN KEY (cancelled_by) REFERENCES identity."user"(id);
--> statement-breakpoint
COMMENT ON TABLE register.contract_quarterly IS 'Calendar quarters in which a contract gets one statement of works for three months; no row means monthly.';
