-- ADR-094: elevator codes "BO 1234 P 2" replace L-000123. Any elevator whose code is not in
-- the new form (an old L- code in a local or demo database) gets a new one here, numbered in
-- its building after any new-form codes it already has; then the counter moves past them.
ALTER TABLE "register"."elevator" DROP CONSTRAINT "elevator_code_ck";--> statement-breakpoint
UPDATE "register"."elevator" e
   SET internal_code = n.code
  FROM (
    SELECT e2.id,
           b.code_area || ' ' || b.code_no || ' ' ||
           CASE e2.kind WHEN 'passenger_elevator' THEN 'P' WHEN 'freight_elevator' THEN 'C'
                        WHEN 'lifting_platform' THEN 'F' WHEN 'escalator' THEN 'E'
                        WHEN 'travelator' THEN 'T' ELSE 'X' END || ' ' ||
           (coalesce((SELECT max(split_part(k.internal_code, ' ', 4)::int) FROM "register"."elevator" k
                       WHERE k.building_id = e2.building_id
                         AND k.internal_code ~ '^[A-Z]{2} [1-9][0-9]{3,5} [PCFETX] [1-9][0-9]{0,2}$'), 0)
            + row_number() OVER (PARTITION BY e2.building_id ORDER BY e2.created_at, e2.internal_code)) AS code
      FROM "register"."elevator" e2
      JOIN "register"."building" b ON b.id = e2.building_id
     WHERE e2.internal_code !~ '^[A-Z]{2} [1-9][0-9]{3,5} [PCFETX] [1-9][0-9]{0,2}$'
  ) n
 WHERE e.id = n.id;--> statement-breakpoint
UPDATE "register"."building" b
   SET next_elevator_no = c.n + 1
  FROM (SELECT building_id, max(split_part(internal_code, ' ', 4)::int)::smallint AS n
          FROM "register"."elevator" GROUP BY building_id) c
 WHERE c.building_id = b.id;--> statement-breakpoint
ALTER TABLE "register"."elevator" ADD CONSTRAINT "elevator_code_ck" CHECK ("register"."elevator"."internal_code" ~ '^[A-Z]{2} [1-9][0-9]{3,5} [PCFETX] [1-9][0-9]{0,2}$');--> statement-breakpoint
DROP SEQUENCE "register"."elevator_code_seq";--> statement-breakpoint
-- Lists sort by building number, then number in the building ("P 10" after "P 9").
ALTER TABLE "register"."elevator" ADD COLUMN "code_sort" bigint GENERATED ALWAYS AS (split_part(internal_code, ' ', 2)::bigint * 1000 + split_part(internal_code, ' ', 4)::bigint) STORED;
