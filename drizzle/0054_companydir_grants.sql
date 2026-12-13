-- Company directory review (docs/SECURITY.md): the change log is append-only.
-- The import only inserts into company_change (db/sync.ts insertChanges), so
-- the app role loses UPDATE on it; DELETE was never granted (0053).
REVOKE UPDATE ON companydir.company_change FROM lift_app;
