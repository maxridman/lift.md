-- Baseline (M0): extensions only. Module schemas arrive with their milestones
-- (docs/DATABASE.md section 9).
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
