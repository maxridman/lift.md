CREATE INDEX "entry_bin_idx" ON "files"."entry" USING btree ("deleted_at") WHERE "files"."entry"."deleted_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "folder_bin_idx" ON "files"."folder" USING btree ("deleted_at") WHERE "files"."folder"."deleted_at" IS NOT NULL;--> statement-breakpoint
-- Restoring from the bin (ADR-111): a folder whose parent is gone goes to the nearest living
-- one, and to another shared folder, whose rights then hold, when its top folder is gone. The
-- service moves only binned folders, and only under living ones, so no cycle can form.
GRANT UPDATE ("parent_id", "root_id") ON files.folder TO lift_app;
