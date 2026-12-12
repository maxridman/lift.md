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

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN groupadd --system app && useradd --system --gid app --no-create-home app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# Default build result: the stage named by FINAL_STAGE (runtime unless set).
FROM ${FINAL_STAGE} AS final
