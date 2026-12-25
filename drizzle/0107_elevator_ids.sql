-- ADR-102: elevator IDs "L10001" (kind letter + company-wide number from 10001) replace the
-- "BO 1234 P 2" codes of ADR-094; code areas, building numbers and per-building counters go.
-- No real elevator had a code yet (the real register is imported after this), so any elevator
-- in a local or demo database simply gets a new ID here, numbered in creation order.
CREATE SEQUENCE "register"."elevator_no_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 10001 CACHE 1;--> statement-breakpoint
ALTER TABLE "register"."elevator" DROP CONSTRAINT "elevator_code_ck";--> statement-breakpoint
ALTER TABLE "register"."elevator" DROP COLUMN "code_sort";--> statement-breakpoint
UPDATE "register"."elevator" e
   SET internal_code = n.code
  FROM (
    SELECT o.id,
           CASE o.kind WHEN 'passenger_elevator' THEN 'L' WHEN 'freight_elevator' THEN 'L'
                       WHEN 'lifting_platform' THEN 'P' WHEN 'escalator' THEN 'E'
                       WHEN 'travelator' THEN 'T' ELSE 'X' END
           || nextval('register.elevator_no_seq')::text AS code
      FROM (SELECT id, kind FROM "register"."elevator" ORDER BY created_at, id) o
  ) n
 WHERE e.id = n.id;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD COLUMN "code_sort" bigint GENERATED ALWAYS AS (substring(internal_code from 2)::bigint) STORED;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_code_ck" CHECK ("register"."elevator"."internal_code" ~ '^[LEPTX][1-9][0-9]{4}$');--> statement-breakpoint
ALTER TABLE "register"."building" DROP CONSTRAINT "building_code_area_code_area_code_fk";--> statement-breakpoint
ALTER TABLE "register"."building" DROP CONSTRAINT "building_code_no_unique";--> statement-breakpoint
ALTER TABLE "register"."building" DROP COLUMN "code_area";--> statement-breakpoint
ALTER TABLE "register"."building" DROP COLUMN "code_no";--> statement-breakpoint
ALTER TABLE "register"."building" DROP COLUMN "next_elevator_no";--> statement-breakpoint
DROP TABLE "register"."code_area";--> statement-breakpoint
DROP SEQUENCE "register"."building_code_seq";
