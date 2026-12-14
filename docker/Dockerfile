# Multi-stage build for the Next.js app (standalone output). Targets:
#   runtime  the web app (default)
#   tools    migrate, worker and admin:create: the source with all its
#            dependencies (dev ones too), run through tsx. For the local demo
#            only; production gets built worker and migrate bundles in Phase 5
#            (docs/DEPLOYMENT.md section 3)
# FINAL_STAGE picks the last stage for builders that can't pass --target
# (Railway: the worker service sets FINAL_STAGE=tools, ADR-051). Compose and
# CI keep using `target:`, which ignores it.
ARG FINAL_STAGE=runtime

FROM node:24-bookworm-slim AS deps
WORKDIR /app
# Debian security fixes newer than the node base image (Trivy fails the build on
# fixed HIGH/CRITICAL findings, ci.yml).
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Production images never contain the dev-only preview (ADR-030).
ENV ENABLE_UI_PREVIEW=0
RUN pnpm build && pnpm assert-no-preview

FROM build AS tools
# tsx straight from node_modules: no package-manager download at run time.
ENV NODE_ENV=production PATH=/app/node_modules/.bin:$PATH
USER node
CMD ["tsx", "scripts/migrate.ts"]

FROM deps AS backup
# The nightly off-site backup (scripts/backup.ts, Railway cron service with
# FINAL_STAGE=backup). Source and dependencies only: no Next build. pg_dump
# must match the server's major version (17), so the client comes from the
# PostgreSQL apt repository, not Debian's (15). The repository key is checked
# against its published fingerprint before apt trusts it.
ARG PGDG_KEY_FPR=B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
     -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  && gpg --show-keys --with-colons /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
     | grep -q "^fpr:::::::::${PGDG_KEY_FPR}:" \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
     > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-17 \
  && apt-get purge -y curl gnupg && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*
COPY . .
ENV NODE_ENV=production PATH=/app/node_modules/.bin:$PATH BACKUP_PG_BIN=/usr/lib/postgresql/17/bin
USER node
CMD ["tsx", "scripts/backup.ts"]

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Debian security fixes newer than the base image; the web app runs `node
# server.js` only, so the bundled npm, npx and corepack (and their own
# dependencies, e.g. node-tar) are removed rather than patched.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
     /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
     /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && groupadd --system app && useradd --system --gid app --no-create-home app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
# Static files: app icons (ADR-066) and the map worker (ADR-071). Standalone output leaves them out.
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# Default build result: the stage named by FINAL_STAGE (runtime unless set).
FROM ${FINAL_STAGE} AS final
