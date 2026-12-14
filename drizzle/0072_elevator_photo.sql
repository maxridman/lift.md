-- Elevator profile photo (Max, 2026-12-14): one optional photo per lift, set from a phone or the
-- register page with `register.elevator.photo`. The file is a documents.file owned by `liftphoto`
-- (read with register.read). FK and index by hand: cross-schema reference.
ALTER TABLE "register"."elevator" ADD COLUMN "photo_file_id" uuid;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_photo_file_fk" FOREIGN KEY ("photo_file_id") REFERENCES "documents"."file"("id");--> statement-breakpoint
CREATE INDEX "elevator_photo_file_idx" ON "register"."elevator" USING btree ("photo_file_id") WHERE "photo_file_id" IS NOT NULL;
