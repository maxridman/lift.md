-- Elevator map (ADR-071): a building's pin, shared by its lifts. lat and lon existed
-- since M1 phase 8 but were never filled; this adds where the pin came from, how
-- precise it is, the phone's accuracy, who set it and who checked it. An address
-- lookup or import leaves it not checked (grey on the map).
ALTER TABLE "register"."building" ADD COLUMN "location_source" text;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_precision" text;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_set_by" uuid;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "register"."building" ADD COLUMN "location_checked_by" uuid;--> statement-breakpoint
CREATE INDEX "building_pinned_idx" ON "register"."building" USING btree ("id") WHERE "register"."building"."lat" IS NOT NULL AND "register"."building"."archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_pair_ck" CHECK (("register"."building"."lat" IS NULL) = ("register"."building"."lon" IS NULL)
        AND ("register"."building"."lat" IS NULL OR ("register"."building"."lat" BETWEEN -90 AND 90 AND "register"."building"."lon" BETWEEN -180 AND 180)));--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_meta_ck" CHECK (("register"."building"."lat" IS NULL AND "register"."building"."location_source" IS NULL AND "register"."building"."location_precision" IS NULL
          AND "register"."building"."location_accuracy_m" IS NULL AND "register"."building"."location_set_at" IS NULL
          AND "register"."building"."location_checked_at" IS NULL)
        OR ("register"."building"."lat" IS NOT NULL AND "register"."building"."location_source" IS NOT NULL AND "register"."building"."location_set_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_source_ck" CHECK ("register"."building"."location_source" IS NULL OR "register"."building"."location_source" IN ('geocoded','manual','field','import'));--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_precision_ck" CHECK ("register"."building"."location_precision" IS NULL OR "register"."building"."location_precision" IN ('exact','house','street','locality'));--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_accuracy_ck" CHECK ("register"."building"."location_accuracy_m" IS NULL OR "register"."building"."location_accuracy_m" BETWEEN 0 AND 100000);--> statement-breakpoint
ALTER TABLE "register"."building" ADD CONSTRAINT "building_location_checked_ck" CHECK (("register"."building"."location_checked_at" IS NULL) = ("register"."building"."location_checked_by" IS NULL));