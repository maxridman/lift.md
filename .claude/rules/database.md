---
paths:
  - "drizzle/**"
  - "src/modules/*/db/**"
---
# Database changes

- docs/DATABASE.md is the target schema. Update it in the same PR as any table, column, constraint, index, trigger or grant.
- Migrations are forward-only. Breaking changes use expand/contract across releases (docs/DATABASE.md section 9).
- Constraints Drizzle can't express (exclusion constraints, triggers, generated columns, grants, extensions) go in hand-written SQL migrations in `drizzle/`, numbered and prefixed with the module.
- Conventions: uuid v7 keys, `_bani` bigint money, `rate_bp` integers, `daterange` `[from, to)`, `timestamptz` instants, `created_*`/`updated_*` columns, soft-delete rules per entity type (section 1).
- Never hard-delete financial records or audit rows. Never grant UPDATE/DELETE on `audit.audit_log`.
- Run the `database-reviewer` agent on every migration before committing.
