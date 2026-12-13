# ECC rules (vendored)

Copied unchanged from the ECC plugin **2.2.3** (`rules/common`, `rules/typescript`, `rules/react`, `rules/web`; upstream https://github.com/affaan-m/ECC, MIT) on 2026-12-13, as the ECC compliance audit recommended ([docs/audits/ECC-COMPLIANCE.md](../../../docs/audits/ECC-COMPLIANCE.md), finding M2). Plugins can't ship rules, so this project keeps its own copy. `common/` loads in every session. The other folders load only when matching files are touched, as set in each file's `paths:`.

**Precedence.** These are general ECC defaults. Where they differ from this project, the project wins, in this order: what Max says, `CLAUDE.md`, `.claude/rules/*.md` (including `quality-gates.md`), then `docs/` (ARCHITECTURE, DESIGN-SYSTEM, UI-COMPONENTS, FRONTEND-ARCHITECTURE, DECISIONS). In particular:

- **No new dependency or tool from these files** (TanStack Query, SWR, Zustand, MSW, Jest, Cypress, shadcn, Motion and the like). Any addition still needs `search-first`, an ADR and Max's approval (CLAUDE.md, ADR-029).
- **The design system decides how the UI looks.** `web/design-quality.md` does not override DESIGN-SYSTEM.md, the Grey & Blue tokens (ADR-050) or `@/ui`.
- **Tests:** Vitest, Testing Library and Playwright, as `docs/TESTING.md` says. Integration tests use real Postgres, not mocks.
- **Formatting and linting** are the repo's Prettier and ESLint configs. ECC's suggested editor hooks are optional.

**Updating.** When ECC's version changes, copy the folders again, keep this README, update the version above, and note the change in `docs/PROGRESS.md`. Don't edit the vendored files; put project-specific rules in `.claude/rules/*.md` instead.
