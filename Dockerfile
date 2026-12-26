# syntax=docker/dockerfile:1
#
# Siwa Palace web app (TanStack Start SSR) as a standalone Node.js server.
#
# Multi-stage: Bun installs and builds (bun.lock is the lockfile), then the
# runtime image carries only the Nitro "node-server" output (.output, about
# 19 MB at the time of writing) on plain Node.js. No repository
# node_modules, source tree, or build tooling ships in the runtime image.
#
# Build arguments are inlined into the browser bundle by Vite and are also
# visible in image history. Pass ONLY publishable VITE_* values here.
# Never pass a secret (Turnstile secret, Resend key,
# database password, auth secret) as a build argument; server-only values
# are injected at container runtime through the compose environment.

FROM oven/bun:1.4.4-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

FROM oven/bun:1.4.4-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Publishable, browser-exposed values only (see header). Empty defaults keep
# `docker build .` working without configuration; data-backed pages then
# fail closed until the independent API flag and backend are configured.
ARG VITE_SITE_URL=""
# Same-origin API path the browser will use once the independent backend is
# wired in. It is a path, never an origin: src/lib/api rejects anything
# that is not a same-origin absolute path.
ARG VITE_API_BASE_PATH="/api"
# Cutover flag: only "true" switches callers to the independent API.
ARG VITE_BACKEND_API_ENABLED=""
ARG VITE_TURNSTILE_SITE_KEY=""
ARG VITE_GOOGLE_SITE_VERIFICATION=""
ARG VITE_BING_SITE_VERIFICATION=""
ARG VITE_YANDEX_SITE_VERIFICATION=""
ARG VITE_APP_ENV=""
ARG APP_ENV="production"
ENV VITE_SITE_URL=$VITE_SITE_URL \
    VITE_API_BASE_PATH=$VITE_API_BASE_PATH \
    VITE_BACKEND_API_ENABLED=$VITE_BACKEND_API_ENABLED \
    VITE_APP_ENV=$VITE_APP_ENV \
    VITE_GOOGLE_SITE_VERIFICATION=$VITE_GOOGLE_SITE_VERIFICATION \
    VITE_BING_SITE_VERIFICATION=$VITE_BING_SITE_VERIFICATION \
    VITE_YANDEX_SITE_VERIFICATION=$VITE_YANDEX_SITE_VERIFICATION \
    APP_ENV=$APP_ENV \
    NITRO_PRESET=node-server
RUN bun run build

FROM node:24.22.1-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/.output ./.output
USER node
# Documentation only: the staging compose file publishes no host port.
# Dokploy/Traefik reaches this port over the dokploy-network.
EXPOSE 3000
# Liveness: GET / must answer 200, except on gated private staging
# (APP_ENV=staging with a valid STAGING_ACCESS_PASSWORD_SHA256, the same
# condition src/lib/staging-access.server.ts uses) where this anonymous
# probe correctly receives the private access form with status 401. Accepting that
# 401 only under the gate keeps Docker from marking a healthy gated web
# container unhealthy; production still requires 200.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "const gated = process.env.APP_ENV === 'staging' && /^[a-f0-9]{64}$/i.test((process.env.STAGING_ACCESS_PASSWORD_SHA256 || '').trim()); fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then((r) => process.exit(r.status === 200 || (gated && r.status === 401) ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "./.output/server/index.mjs"]
