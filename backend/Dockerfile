# syntax=docker/dockerfile:1
#
# Siwa Palace independent backend (Fastify + TypeScript) as a standalone
# Node.js server.
#
# Multi-stage: dependencies are installed from the committed lockfile
# (npm ci), TypeScript is compiled to dist/, and the runtime image carries
# only production dependencies, the compiled output, and the SQL migrations.
# No source tree, test files, dev tooling (tsx/typescript), or .env files
# ship in the runtime image. The server runs as the unprivileged `node`
# user and needs no writable filesystem (logs go to stdout), so compose can
# mount it read-only.
#
# Configuration is runtime-only environment (DATABASE_URL,
# BETTER_AUTH_SECRET, APP_ORIGIN, optional GOOGLE_*/APPLE_*/
# BOOTSTRAP_TOKEN_SHA256; see .env.example). Never pass a secret as a build
# argument: build arguments are visible in image history.
#
# Default command starts the API on HOST:PORT (0.0.0.0:3001 in the image;
# the staging compose file publishes no host port, so this is reachable
# only from the private app network). Migrations are an explicit operator
# step, never automatic on boot:
#   docker compose -f docker-compose.staging.yml --profile tools \
#     run --rm migrate
# (dist/db/index.js resolves ../../migrations, which is /app/migrations in
# this image, matching the source layout.)

FROM node:24.22.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:24.22.1-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
# Production dependencies only. --ignore-scripts: none of the runtime
# dependencies need an install script (pg is pure JS; the native pg-native
# binding is not used), so dependency code does not execute at build time.
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts

FROM node:24.22.1-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# package.json carries "type": "module", which the compiled ESM output needs.
COPY --chown=node:node package.json ./
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node db ./db
# Private storage root; compose mounts the storage-data volume here. The
# directory is pre-owned by node so a fresh named volume inherits it.
RUN mkdir -p /var/lib/siwa/storage && chown node:node /var/lib/siwa/storage
ENV STORAGE_ROOT=/var/lib/siwa/storage
USER node
# Documentation only: the staging compose file publishes no host port.
# The web tier reaches this port over the private app network.
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/healthz').then((r) => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/server.js"]
