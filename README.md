# lift.md Operations Platform

Internal web platform for **lift.md**, an elevator installation and servicing company in Moldova. It replaces the phone and Telegram handoffs between departments with one shared register of clients, buildings and elevators, and workspaces for servicing, accounting, projects, sales and management.

The first release (MVP) covers the monthly **servicing-to-accounting billing loop**: servicing records idle elevators and spare parts, accounting generates about 214 statements of works per month with the right VAT treatment, pushes them to e-Factura as drafts and tracks payments. Every serviced elevator gets a **QR sticker** that opens its history on a staff member's phone.

> **Status:** milestone M0 (Foundation and UI) is built and awaiting Max's approval of the review screens; no business module exists yet. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Documentation

| Document | What it covers |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Rules and workflow for Claude Code sessions and contributors |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System map: stack, modules, flows, integrations |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestones, dependencies, acceptance criteria |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Current status, blockers, known issues |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, constraints, indexes, migrations |
| [docs/API.md](docs/API.md) | Server actions, `/api/v1`, errors, webhooks |
| [docs/SECURITY.md](docs/SECURITY.md) | Authentication, permissions, controls, audit logging |
| [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | Visual direction, tokens, typography, layouts, accessibility |
| [docs/UI-COMPONENTS.md](docs/UI-COMPONENTS.md) | Component registry: location, props, usage, status |
| [docs/FRONTEND-ARCHITECTURE.md](docs/FRONTEND-ARCHITECTURE.md) | Frontend layers, routes, forms, i18n, preferences, `/ui-preview` |
| [docs/LOCAL-DEMO.md](docs/LOCAL-DEMO.md) | Trying the platform on a Windows PC (UI preview now, the full app from M1) |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environments, Docker services, configuration, backups, CI/CD |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy, coverage, acceptance testing |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decisions and open questions |
| [.claude/prds/](.claude/prds/) | Product requirements and stack research |

## Tech stack

Next.js 16 (App Router, TypeScript strict), PostgreSQL 17 with Drizzle ORM, Better Auth, pg-boss (jobs in Postgres), next-intl (`ro`, `ru`, `en`), TailAdmin free on Tailwind CSS 4 with TanStack Table, Lucide icons and Inter, React Hook Form + Zod, MinIO (S3), Gotenberg (PDF), Playwright, Docker Compose. Details and versions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 2.

## Prerequisites

- Node.js 24 LTS and pnpm 12.29
- Docker with Docker Compose v2 (for PostgreSQL)
- Git

## Installation

```bash
git clone https://github.com/maxridman/lift.md.git
cd lift.md
pnpm install
cp .env.example .env                         # local defaults
docker compose -f docker/compose.yml up -d   # PostgreSQL on 127.0.0.1:5432
pnpm db:migrate
```

`docker compose -f docker/compose.yml up -d` also starts object storage (RustFS), Gotenberg and Mailpit. Create the first admin with `pnpm admin:create --name "Max" --email you@example.com`, then `pnpm db:seed` loads a fake register (210 clients, 628 elevators) and gives last month stops, parts and draft statements (run it again and nothing changes). `pnpm billing:reproduce` recomputes stored statements and reports any difference. `pnpm help:screens` retakes the help articles' screenshots on this local demo data (app running, `E2E_BASE_URL=http://localhost:3000`; see docs/TESTING.md).

## Local development

```bash
pnpm dev                 # app on http://localhost:3000/ro
pnpm dev:preview         # same, plus the dev-only /ro/ui-preview showcase and review screens
# Windows PC without Node: see docs/LOCAL-DEMO.md (docker compose --profile preview)
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test                # unit and component tests (pnpm test:coverage for the coverage gates)
pnpm test:integration    # against PostgreSQL (TEST_DATABASE_URL)
pnpm i18n:check          # ro, ru and en have the same keys and placeholders
pnpm build:preview && pnpm test:e2e     # Playwright journeys and axe checks on the preview build
pnpm build && pnpm assert-no-preview    # production build; fails if any preview code or text leaked in
```

If your local Chromium differs from the one Playwright expects, set `PW_CHROMIUM_PATH` to its binary.

From M1, mail sent locally is visible in Mailpit at http://localhost:8025. All external systems (e-Factura, bank feed, Telegram, speech-to-text, LLM) use fakes locally; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 3.7.

## Configuration

Copy `.env.example` to `.env`; the app validates it at startup and refuses to start on a bad value. The variable list, secrets handling and production setup are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-configuration-and-secrets). Never commit `.env` or paste secrets into issues, PRs or AI sessions.

## Deployment

Portable Docker Compose on a standard Linux VPS; the provider and location are chosen later (Phase 5), and nothing is hosted yet. CI/CD in GitHub Actions; production deploys need Max's approval. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Contributing

Work happens on branches with pull requests into `main`. Follow [CLAUDE.md](CLAUDE.md): plan first, tests first, update the owning docs in the same PR, Conventional Commits.
