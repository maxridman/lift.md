CREATE TABLE "identity"."user_preference" (
	"user_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_preference_user_id_scope_key_pk" PRIMARY KEY("user_id","scope","key"),
	CONSTRAINT "user_preference_scope_ck" CHECK ("identity"."user_preference"."scope" IN ('ui','table','view')),
	CONSTRAINT "user_preference_key_ck" CHECK (length("identity"."user_preference"."key") BETWEEN 1 AND 120),
	CONSTRAINT "user_preference_size_ck" CHECK (pg_column_size("identity"."user_preference"."value") <= 16384)
);
--> statement-breakpoint
ALTER TABLE "identity"."user_preference" ADD CONSTRAINT "user_preference_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE cascade ON UPDATE no action;