CREATE TABLE "files"."link" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"password_hash" text NOT NULL,
	"entry_id" uuid,
	"folder_id" uuid,
	"recipient" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" uuid,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "link_target_ck" CHECK (num_nonnulls("files"."link"."entry_id", "files"."link"."folder_id") = 1),
	CONSTRAINT "link_recipient_ck" CHECK (length("files"."link"."recipient") BETWEEN 1 AND 200),
	CONSTRAINT "link_closed_ck" CHECK ("files"."link"."closed_by" IS NULL OR "files"."link"."closed_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "files"."link_attempt" (
	"link_id" uuid NOT NULL,
	"address_hash" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "link_attempt_link_id_address_hash_pk" PRIMARY KEY("link_id","address_hash")
);
--> statement-breakpoint
CREATE TABLE "files"."link_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"link_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"entry_id" uuid,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "link_event_kind_ck" CHECK (kind IN ('opened','downloaded'))
);
--> statement-breakpoint
ALTER TABLE "files"."link_attempt" ADD CONSTRAINT "link_attempt_link_id_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "files"."link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files"."link_event" ADD CONSTRAINT "link_event_link_id_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "files"."link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "link_token_uq" ON "files"."link" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "link_author_idx" ON "files"."link" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "link_expires_idx" ON "files"."link" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "link_attempt_window_idx" ON "files"."link_attempt" USING btree ("window_start");--> statement-breakpoint
CREATE INDEX "link_event_link_idx" ON "files"."link_event" USING btree ("link_id","at");--> statement-breakpoint
CREATE INDEX "link_event_at_idx" ON "files"."link_event" USING btree ("at");
--> statement-breakpoint
ALTER TABLE "notifications"."preference" DROP CONSTRAINT "preference_category_ck";--> statement-breakpoint
ALTER TABLE "notifications"."preference" ADD CONSTRAINT "preference_category_ck" CHECK ("notifications"."preference"."category" IN ('tasks','procurement','tenders','sales','billing','field','files','mail','news','suggestions','technical'));
--> statement-breakpoint
-- Hand-written from here: people, and what the app may change (ADR-111).
ALTER TABLE files.link
  ADD CONSTRAINT "link_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "identity"."user"("id"),
  ADD CONSTRAINT "link_closed_by_fk" FOREIGN KEY ("closed_by") REFERENCES "identity"."user"("id");
--> statement-breakpoint
-- A link is closed or counts a wrong password; its address, password, target and date never change.
REVOKE UPDATE ON files.link, files.link_event, files.link_attempt FROM lift_app;
--> statement-breakpoint
GRANT UPDATE ("closed_at", "closed_by", "failed_attempts") ON files.link TO lift_app;
--> statement-breakpoint
GRANT UPDATE ("window_start", "count") ON files.link_attempt TO lift_app;
--> statement-breakpoint
-- The nightly job removes what is past its retention.
GRANT DELETE ON files.link, files.link_event, files.link_attempt TO lift_app;
