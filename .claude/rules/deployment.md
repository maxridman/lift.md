---
paths:
  - "docker/**"
  - ".github/workflows/**"
  - ".env.example"
  - "next.config.*"
  - "src/platform/env.ts"
---
# Deployment and infrastructure

- Follow docs/DEPLOYMENT.md; it owns environments, services, env variables, backups and the pipeline. Update it in the same change.
- Plain Docker and Docker Compose only. No Vercel or Cloudflare Workers runtime features, no provider-specific dependency, and no paid infrastructure or hosting selection without Max's approval (ADR-028).
- Keep `app`, `worker`, `migrate` and `postgres` as separate services; Postgres and internal services are never published on a host port in production Compose files.
- Every new variable goes into `.env.example` with a safe local default and into the Zod schema in `src/platform/env.ts`. Never commit real values; never print secrets in CI logs.
- `ENABLE_UI_PREVIEW` must never be set for production builds; CI's `assert-no-preview` must stay green (ADR-030).
- Migrations must keep the previous image working (expand/contract, docs/DATABASE.md section 9) so rollback is a redeploy of the previous tag.
