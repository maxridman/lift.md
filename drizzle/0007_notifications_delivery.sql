CREATE TABLE "notifications"."delivery" (
	"id" uuid PRIMARY KEY NOT NULL,
	"template" text NOT NULL,
	"channel" text NOT NULL,
	"recipient" text NOT NULL,
	"locale" text NOT NULL,
	"secret_ciphertext" "bytea",
	"secret_nonce" "bytea",
	"secret_key_version" integer,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "delivery_template_ck" CHECK ("notifications"."delivery"."template" ~ '^[a-z_]+(\.[a-z_]+)+$'),
	CONSTRAINT "delivery_channel_ck" CHECK ("notifications"."delivery"."channel" IN ('email','telegram')),
	CONSTRAINT "delivery_locale_ck" CHECK ("notifications"."delivery"."locale" IN ('ro','ru','en')),
	CONSTRAINT "delivery_status_ck" CHECK ("notifications"."delivery"."status" IN ('queued','sent','failed')),
	CONSTRAINT "delivery_recipient_ck" CHECK (length("notifications"."delivery"."recipient") BETWEEN 3 AND 320),
	CONSTRAINT "delivery_secret_ck" CHECK (("notifications"."delivery"."secret_ciphertext" IS NULL) = ("notifications"."delivery"."secret_nonce" IS NULL) AND ("notifications"."delivery"."secret_nonce" IS NULL) = ("notifications"."delivery"."secret_key_version" IS NULL)),
	CONSTRAINT "delivery_secret_wiped_ck" CHECK ("notifications"."delivery"."status" = 'queued' OR "notifications"."delivery"."secret_ciphertext" IS NULL)
);
--> statement-breakpoint
CREATE INDEX "delivery_queued_idx" ON "notifications"."delivery" USING btree ("created_at") WHERE "notifications"."delivery"."status" = 'queued';