-- M2 phase 4: partial indexes for the Head of Servicing's queues (reported idle periods,
-- requested parts), oldest first (docs/DATABASE.md section 4).
CREATE INDEX "idle_period_reported_idx" ON "servicing"."idle_period" USING btree ("created_at") WHERE "servicing"."idle_period"."status" = 'reported' AND "servicing"."idle_period"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "spare_part_requested_idx" ON "servicing"."spare_part_charge" USING btree ("created_at") WHERE "servicing"."spare_part_charge"."status" = 'requested' AND "servicing"."spare_part_charge"."deleted_at" IS NULL;