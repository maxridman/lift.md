# Documentation upkeep

- Each fact has one owner (table at the top of docs/ARCHITECTURE.md). Link to the owner; don't copy.
- Same PR as the code: schema to DATABASE.md, endpoint to API.md, permission or control to SECURITY.md, token or visual rule to DESIGN-SYSTEM.md, component to UI-COMPONENTS.md, frontend structure, routes, forms or i18n mechanics to FRONTEND-ARCHITECTURE.md, environment, service, env variable or pipeline to DEPLOYMENT.md, module or integration to ARCHITECTURE.md, test level or coverage to TESTING.md.
- A new or changed decision becomes an ADR in docs/DECISIONS.md; superseded ADRs are marked, not rewritten. Answered open questions move from "Open decisions" into the relevant ADR with the date and who decided.
- Milestone moved, blocker closed or something removed: update docs/PROGRESS.md (status, blockers, delete-zone).
- Keep CLAUDE.md short; detail belongs in docs/ or here.
