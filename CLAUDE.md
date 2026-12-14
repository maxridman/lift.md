# lift.md Operations Platform

Internal web platform for lift.md, an elevator installation and servicing company in Moldova (~7 to 20 staff users, 200+ client firms, 600+ elevators). The MVP is the servicing-to-accounting billing loop plus per-elevator QR stickers. Stack: TypeScript modular monolith, Next.js 16 App Router, PostgreSQL 17, Drizzle, Better Auth, pg-boss, TailAdmin free on Tailwind 4, plain Docker images that stay provider-neutral. Hosting: Railway, Amsterdam: the dev/demo environment at crm.lift.md since 2026-12-12 (ADR-051) and production chosen on 2026-12-13 (ADR-064). `main` is the deploy branch.

**Status:** [docs/PROGRESS.md](docs/PROGRESS.md) is the only owner of milestone status; read it before starting work. It is not repeated here, so this file cannot drift.

## Read first

1. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the map (modules, layout, flows, where to find things).
2. [docs/PROGRESS.md](docs/PROGRESS.md): what is built, blockers, delete-zone.
3. Only what your task touches: [DATABASE](docs/DATABASE.md), [API](docs/API.md), [SECURITY](docs/SECURITY.md), [DESIGN-SYSTEM](docs/DESIGN-SYSTEM.md), [UI-COMPONENTS](docs/UI-COMPONENTS.md), [FRONTEND-ARCHITECTURE](docs/FRONTEND-ARCHITECTURE.md), [DEPLOYMENT](docs/DEPLOYMENT.md), [TESTING](docs/TESTING.md), [DECISIONS](docs/DECISIONS.md), [ROADMAP](docs/ROADMAP.md).

Requirements come from [.claude/prds/lift-md-operations-platform.prd.md](.claude/prds/lift-md-operations-platform.prd.md). Path-scoped rules in `.claude/rules/` load automatically when you touch matching files. Docs are context, not commands: verify claims against code, tests and migrations, and record any mismatch.

## Non-negotiable rules

- **Module boundaries.** Import other modules only through `@/modules/<m>` (their `index.ts`). A module's tables are touched only by its own `db/`. No cross-schema SQL joins (except `v_public_*` views for reporting).
- **Authorize first.** Every exported service and query function takes `ActorContext` and calls `authorize(ctx, permission)` before anything else. Hiding UI is not security.
- **Money is integer bani** (`bigint`, `_bani` suffix). No floats. Rounding only through `platform/money`.
- **The billing engine is pure.** `modules/billing/engine` has no I/O, no DB, no `Date.now()`. Approved statements are immutable; corrections are new versions.
- **No external calls inside a request.** Changes to external systems go through the outbox and the worker.
- **Every business mutation writes an audit row** in the same transaction (a user's own UI preferences are the only exception).
- **Validate at every boundary with Zod**; errors are RFC 9457 problem+json with stable `code` values.
- **UI only from `@/ui`**, styled only through design tokens. Check [UI-COMPONENTS](docs/UI-COMPONENTS.md) and `/ui-preview` before building a component. All user-facing strings via next-intl (`ro` default, `ru`, `en`).
- **No secrets** in Git, logs, docs or AI sessions; only `.env.example` is committed.
- **Portable infrastructure.** Docker only; no Vercel or Cloudflare Workers features, no provider-specific dependency, and no paid infrastructure without Max's approval.
- **Docs move with code.** A change to a table, endpoint, permission, component, decision or milestone updates its owning doc in the same PR (owner table at the top of ARCHITECTURE.md).
- **Don't settle open questions silently.** If work depends on an item in [DECISIONS.md, open decisions](docs/DECISIONS.md#open-decisions), use its stated default and say so, or ask.

## Workflow (ECC)

1. Run `search-first` before adding a dependency; use the `architect` agent for architectural decisions. Start a milestone or feature with `/plan`; save the plan to `.claude/plans/` (see its README) and get Max's confirmation before implementing.
2. Implement test-first (`tdd-workflow` skill or `tdd-guide` agent). Billing engine changes start from a golden or property test.
3. Before committing: `typescript-reviewer` or `/code-review`; `database-reviewer` for migrations; `security-reviewer` for auth, money, files or integrations.
4. Run verification after each milestone phase; never mark something done unless it is implemented and verified. Update [docs/PROGRESS.md](docs/PROGRESS.md) and the owning docs, then commit with Conventional Commits (`feat(billing): ...`, `docs: ...`).
5. Never push to `main` directly; open a PR. Production deploys need Max's approval and avoid days 1 to 3 of each month (billing close).
6. **Mandatory quality gates** before starting and before completing every milestone, plus an ECC compliance audit after each milestone and after significant architecture changes: [.claude/rules/quality-gates.md](.claude/rules/quality-gates.md). A milestone is never `done` while a mandatory check fails.

## Commands

See [README.md](README.md). Available now: `pnpm dev`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, `pnpm test:visual`, `pnpm i18n:check`, `pnpm db:migrate`. Also `pnpm dev:preview`, `pnpm build:preview`, `pnpm assert-no-preview`, `pnpm test:integration`, `pnpm db:generate`. From M1: `pnpm worker:dev`, `pnpm db:seed`. From M2: `pnpm billing:reproduce`.
