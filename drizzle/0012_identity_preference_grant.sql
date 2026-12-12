-- Saved views are deleted by their owner (M1 phase 7); 0009 missed the grant.
GRANT DELETE ON identity.user_preference TO lift_app;
--> statement-breakpoint
-- Users are deactivated, never deleted: NO ACTION like every other FK
-- (docs/DATABASE.md section 1). 0009 had ON DELETE CASCADE.
ALTER TABLE "identity"."user_preference" DROP CONSTRAINT "user_preference_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "identity"."user_preference" ADD CONSTRAINT "user_preference_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "identity"."user"("id") ON DELETE no action ON UPDATE no action;
