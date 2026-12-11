# lift.md Operations Platform

Internal web platform for **lift.md**, an elevator installation and servicing company in Moldova. It replaces the phone and Telegram handoffs between departments with one shared register of clients, buildings and elevators, and workspaces for servicing, accounting, projects, sales and management.

The first release (MVP) covers the monthly **servicing-to-accounting billing loop**: servicing records idle elevators and spare parts, accounting generates about 214 statements of works per month with the right VAT treatment, pushes them to e-Factura as drafts and tracks payments. Every serviced elevator gets a **QR sticker** that opens its history on a staff member's phone.

> **Status:** design and documentation. There is no application code yet, so the installation steps below describe the planned setup that the first phase of milestone M1 will create. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Documentation

| Document | What it covers |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Rules and workflow for Claude Code sessions and contributors |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System map: stack, modules, flows, integrations, deployment |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Milestones, dependencies, acceptance criteria |
| [docs/PROGRESS.md](docs/PROGRESS.md) | Current status, blockers, known issues |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, constraints, indexes, migrations |
| [docs/API.md](docs/API.md) | Server actions, `/api/v1`, errors, webhooks |
| [docs/SECURITY.md](docs/SECURITY.md) | Authentication, permissions, controls, audit logging |
| [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) | UI components, tokens, layouts, frontend standards |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy, coverage, acceptance testing |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decisions and open questions |
| [.claude/prds/](.claude/prds/) | Product requirements and stack research |

## Tech stack

Next.js 16 (App Router, TypeScript strict), PostgreSQL 17 with Drizzle ORM, Better Auth, pg-boss (jobs in Postgres), next-intl (`ro`, `ru`), Tailwind CSS 4 with TanStack Table, MinIO (S3), Gotenberg (PDF), Caddy, Docker Compose. Details and versions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 2.

## Prerequisites (planned)

- Node.js 24 LTS and pnpm 12.29
- Docker with Docker Compose v2
- Git

## Installation (planned)

```bash
git clone https://github.com/maxridman/lift.md.git
cd lift.md
pnpm install
cp .env.example .env                         # local defaults, fakes for every integration
docker compose -f docker/compose.yml up -d   # postgres, minio, gotenberg, mailpit
pnpm db:migrate
pnpm db:seed                                 # fake clients, buildings, elevators, a user per role
```

## Local development (planned)

```bash
pnpm dev                 # Next.js app on http://localhost:3000
pnpm worker:dev          # background worker (outbox relay, jobs)
pnpm test                # unit, golden and property tests
pnpm test:integration    # services against a Postgres container
pnpm e2e                 # Playwright journeys
pnpm lint && pnpm typecheck
```

Mail sent locally is visible in Mailpit at http://localhost:8025. All external systems (e-Factura, bank feed, Telegram, speech-to-text, LLM) use fakes locally; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 3.7.

## Configuration (planned)

Configuration is read and validated at startup by `src/platform/env.ts`. Locally it comes from `.env` (never committed); in production from Docker secrets in `/run/secrets/`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection for the app role (`lift_app`) |
| `DATABASE_MIGRATE_URL` | Owner role, used by the migrate container only |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Session signing and public base URL |
| `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_URL` | Object storage (MinIO) |
| `GOTENBERG_URL` | PDF rendering service |
| `SMTP_URL`, `MAIL_FROM` | Outgoing email (provider pending, OQ-20) |
| `CREDENTIALS_MASTER_KEY` | AES-256-GCM key for integration credentials stored in the database |
| `SENTRY_DSN` | Error reporting (EU region) |
| `INTEGRATIONS_MODE` | `fake` or `real`; selects adapters in the composition root |

Integration credentials (e-Factura API user, bank aggregator, STT and LLM keys) are not environment variables: admins enter them in the app and they are stored encrypted ([docs/SECURITY.md](docs/SECURITY.md) section 7).

## Deployment

One EU VPS with Docker Compose, staging on a second VPS, CI/CD in GitHub Actions; production deploys need manual approval. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) section 9.

## Contributing

Work happens on branches with pull requests into `main`. Follow [CLAUDE.md](CLAUDE.md): plan first, tests first, update the owning docs in the same PR, Conventional Commits.
