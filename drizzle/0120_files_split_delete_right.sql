-- Files: editing no longer includes deleting (ADR-111). Everyone who could edit keeps deleting:
-- their right becomes `delete`; managers lower it where they want. The version before this one
-- (0119) already reads `delete`, so it runs beside this change and can be rolled back to.
-- One audit row per changed right, like the ones the app writes, so a folder's history explains it.
WITH changed AS (
  UPDATE "files"."folder_access" SET "level" = 'delete' WHERE "level" = 'write'
  RETURNING "folder_id", "user_id"
)
INSERT INTO "audit"."audit_log"
  ("actor_type", "actor_label", "action", "entity_type", "entity_id", "before", "after", "reason")
SELECT 'system', 'migration', 'files.right.set', 'files_folder', "folder_id"::text,
  jsonb_build_object('userId', "user_id", 'level', 'write'),
  jsonb_build_object('userId', "user_id", 'level', 'delete'),
  'ADR-111: deleting became a right of its own'
FROM changed;
