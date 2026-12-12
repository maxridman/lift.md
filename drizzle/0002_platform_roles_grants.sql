-- M1 phase 1: pgcrypto, group roles and least-privilege grants
-- (docs/DATABASE.md section 10). Hand-written; drizzle-kit can't express it.
--
-- lift_app and lift_readonly are NOLOGIN group roles. Login users join them
-- (`CREATE ROLE ... LOGIN IN ROLE lift_app`), set up by the deployment, never
-- by a migration, so no password ever lives in this folder. The migrating
-- role (lift_owner) owns every schema and table. Every migration must run as
-- that same role: ALTER DEFAULT PRIVILEGES below applies to objects created
-- by the role that runs it.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
--> statement-breakpoint
-- Roles are cluster-wide: create them only when missing, and tolerate a
-- concurrent creator (parallel test databases on one server).
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lift_app') THEN
    BEGIN
      CREATE ROLE lift_app NOLOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lift_readonly') THEN
    BEGIN
      CREATE ROLE lift_readonly NOLOGIN;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END
$$;
--> statement-breakpoint
-- Nobody but the owner creates objects (the default since PostgreSQL 15).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
-- Only our roles may connect, and nobody creates temporary tables.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO lift_app, lift_readonly', current_database());
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA audit, documents, identity, notifications, platform, register, servicing TO lift_app;
--> statement-breakpoint
-- Module tables: read and write, no DELETE or TRUNCATE. DELETE is granted
-- per table, only where soft delete isn't the rule (docs/DATABASE.md 1, 10).
ALTER DEFAULT PRIVILEGES IN SCHEMA documents, identity, notifications, platform, register, servicing
  GRANT SELECT, INSERT, UPDATE ON TABLES TO lift_app;
--> statement-breakpoint
-- The audit log is append-only.
ALTER DEFAULT PRIVILEGES IN SCHEMA audit GRANT SELECT, INSERT ON TABLES TO lift_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA audit, documents, identity, notifications, platform, register, servicing
  GRANT USAGE, SELECT ON SEQUENCES TO lift_app;
--> statement-breakpoint
-- Functions (triggers, helpers) are not executable by PUBLIC; the app gets
-- EXECUTE explicitly. This matters once a SECURITY DEFINER function exists.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA audit, documents, identity, notifications, platform, register, servicing
  GRANT EXECUTE ON FUNCTIONS TO lift_app;
--> statement-breakpoint
-- lift_readonly is granted nothing here: it gets SELECT on each v_public_*
-- view when the view is created (M7 reporting). roles.test.ts asserts it has
-- no privilege on any module schema. pg-boss grants (schema pgboss) come with
-- the worker in M1 phase 4.
