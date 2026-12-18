# Staging on Dokploy (Docker Compose)

This describes the staging stack defined by `docker-compose.staging.yml`,
the root `Dockerfile`, and `.env.staging.example`. The stack is live on
the Hostinger VPS through Dokploy at `staging.siwapalace.com`, behind a
private access form, and autodeploys from `main`. Production runs the same
topology from `docker-compose.production.yml` at `siwapalace.com` with
manual deploys only. This file changes nothing by itself; DNS and
deletions stay owner-gated.

## Topology

```
browser -> Traefik (Dokploy) -> web:3000     dokploy-network (external)
web     -> backend:3001                      app network
backend -> db:5432  (PostgreSQL 18)          data network (internal: true)
```

Exposure rules enforced by the compose file:

- No service publishes a host port (`ports:` appears nowhere).
- Only `web` joins the external `dokploy-network`, which is how Dokploy's
  Traefik reaches it. The staging domain in Dokploy must target service
  `web`, port `3000`.
- `backend` is reachable only from the app network (in practice, the web
  tier). It is not on the edge network and has no published port.
- `db` is reachable only from the backend over the data network, which is
  `internal: true` (no egress). The web tier is not on that network, so
  it cannot reach PostgreSQL by container DNS either.
- The app network is a plain bridge, not internal, so the backend keeps
  outbound access for OAuth provider calls and email. Inbound access to
  the backend still requires being on that network.

Services:

- `web`: this repository's TanStack Start app, built by the root
  multi-stage `Dockerfile` (Bun install/build, Nitro `node-server`
  output on Node.js 24, non-root `node` user, read-only filesystem with a
  `/tmp` tmpfs, all capabilities dropped). It serves the frontend and
  proxies same-origin `/api` calls to the independent backend.
- `backend`: the independent Node.js API, built from `backend/Dockerfile`
  (see the contract below), listening on port `3001` inside the stack.
- `db`: `postgres:18-alpine` with a named volume
  (`siwa-palace-staging-db-data`) and a `pg_isready` healthcheck. The
  backend waits for the database to be healthy. Staging and production
  databases are separate; staging data is disposable.

## Configuration

All values arrive by compose variable interpolation; there is no
`env_file`, so the same file works with Dokploy UI variables and with a
local `--env-file`. `.env.staging.example` lists every variable with no
values. Required secrets (`POSTGRES_*`, `BETTER_AUTH_SECRET`) use the `${VAR:?}`
form: the stack refuses to start rather than boot with empty or default
credentials. Public origins are pinned in compose per environment
(staging `https://staging.siwapalace.com`, production
`https://siwapalace.com`) and the backend refuses a mismatched
`APP_ENV`/`APP_ORIGIN` pair, so invitation/auth/email links can never be
copied across environments.

Rules:

- Generate secrets outside chat and Git. Store them only in the Dokploy
  UI or a local, git-ignored `.env.staging`. Never commit a filled file.
- `POSTGRES_PASSWORD` is interpolated into `DATABASE_URL`, so it must be
  URL-safe (letters, digits, `-`, `_`). Use a hex or base64url generator.
- Only publishable `VITE_*` values are build arguments. Vite inlines them
  into the browser bundle and they appear in image history, so a secret
  must never be added there. Server secrets are runtime environment only.
- `API_INTERNAL_URL` (`http://backend:3001`) and the container `HOST`/
  `PORT` values are fixed by the compose file. The internal backend
  address must never reach the browser.

## Backend contract

`backend/Dockerfile` provides:

- A multi-stage Node.js image (lockfile install, TypeScript compiled to
  `dist/`, production dependencies and `migrations/` only in the runtime
  image) running as the non-root `node` user. Its default command starts
  the API server.
- Listening on `HOST`/`PORT` from the environment (`0.0.0.0`/`3001` in
  this stack; the backend's own example defaults to loopback for local
  development).
- Reading `DATABASE_URL`, `BETTER_AUTH_SECRET`, `APP_ORIGIN`, and the
  optional `GOOGLE_*`/`APPLE_*`/`BOOTSTRAP_TOKEN_SHA256` variables, as in
  `backend/.env.example`. Secrets are runtime environment only.
- An HTTP liveness healthcheck on `GET /healthz` port 3001 (image
  `HEALTHCHECK`, mirrored in compose). `/healthz` and `/readyz` are not
  proxied to the browser.
- Migrations run as the one-shot `migrate` service on every deploy, and
  backend waits for successful completion before starting.

## Same-origin API boundary (frontend)

`src/lib/api` is the browser-side boundary for the independent backend:

- Calls use relative paths under `VITE_API_BASE_PATH` (default `/api`).
  Configuration that is not a same-origin absolute path (full URL,
  protocol-relative host, backslashes, dot segments, site root) is
  rejected and falls back to `/api`, so a bad build variable cannot point
  the browser at another origin.
- `apiFetch`/`apiJson` fix `credentials: "same-origin"`, send and parse
  JSON, apply a bounded timeout, and surface the backend error envelope
  as `ApiError`. No token is stored in web storage.
- Every live flow uses this layer. The legacy Supabase code path has
  been removed from the repository (see `docs/supabase-legacy-removal.md`);
  flag-off deployments fail closed instead of falling back.

Routing is implemented as a server-side proxy in the web tier
(`src/lib/api/proxy.server.ts`, wired in `src/server.ts`): allowlisted
`/api` method + path pairs (exactly the backend's registered routes,
including `/api/auth/*`) are forwarded to `API_INTERNAL_URL` with
sanitized headers, filtered `siwa.*` cookies, manual redirects, a 1 MiB
body cap, and generic 404/502/503 errors that never reveal the backend
address. The backend stays off the edge network entirely; the alternative
Traefik `PathPrefix(/api)` router was rejected for that reason.
`VITE_API_BASE_PATH` must stay `/api` to match the proxy allowlist and
the backend routes.

Known limitation: forwarding headers are stripped and the backend is
socket-peer-first, so it sees the web tier's address for every request
and its per-IP rate limiting is shared across clients. Resolving the
real client IP needs an explicit trusted-proxy design as its own
reviewed change.

## Local validation

```sh
cp .env.staging.example .env.staging   # fill in staging-only values
docker network create dokploy-network  # once; Dokploy owns it on the VPS
docker compose --env-file .env.staging -f docker-compose.staging.yml config
docker compose --env-file .env.staging -f docker-compose.staging.yml up --build
```

There is no published host port, so local browsing needs a temporary,
uncommitted override that binds `web` to loopback only, for example a
`docker-compose.local.yml` with `ports: ["127.0.0.1:3000:3000"]` on
`web`. Never add a published port for `backend` or `db`, and never commit
the local override as the staging definition.

## Known limits

- Verified live since 2026-12-16: Dokploy bring-up, Traefik domain
  wiring with Let's Encrypt, private access gate (401 without credentials,
  200 with), autodeploy from `main`, and monitoring with down/recovery
  alerts. Production cutover completed 2026-12-18 with PremiumDNS kept.
- Encrypted backups run on a schedule (03:15 Africa/Cairo) to Cloudflare
  R2 for staging and production, and a restore drill has succeeded
  (see `docs/operations.md` and `docs/ops-runbook.md`).
- Load checks at concurrency 1, 10, and 25 finished with zero errors on
  the KVM 1 host, judged sufficient for launch. That is launch-scale
  evidence only, not a capacity guarantee under real traffic spikes.
- TLS, domain, and DNS are Dokploy/owner steps outside this file. The
  Dokploy admin interface itself must stay off the public internet except
  through its intended access path; this stack does not change that.

## Private staging access

Staging can be password-protected without Cloudflare Access or a purchase.
Set `STAGING_ACCESS_PASSWORD_SHA256` in Dokploy to the lowercase SHA-256 hex
of an owner-chosen password, then redeploy. Browsers show a same-origin
access form for username `staging` and that same password; success sets a
signed HttpOnly Secure SameSite=Lax cookie for seven days. Automation may
still send the same credentials as HTTP Basic Auth. The password itself is not stored in Git or the
image and never reaches web/backend. Production (`APP_ENV` other than `staging`) is never gated.

This protects SSR pages and same-origin APIs. Nitro serves bundled static
assets before `src/server.ts`, so asset URLs remain fetchable; do not put
secrets or private content in static assets. The sole exception is
`POST /api/webhooks/resend`: Resend cannot present staging credentials,
and the backend verifies its Svix signature before processing events.

Checks: set `STAGING_ACCESS_PASSWORD` (plaintext) only in check secret
stores — GitHub Actions secret for uptime/load/Lighthouse, Dokploy
variable passed solely to `monitor`, and the synthetic check's env.
Health/load/synthetic send it only to `staging.siwapalace.com`;
Lighthouse masks it and redacts it from report artifacts. Without it,
checks against private staging fail with 401 by design. The web image
`HEALTHCHECK` is the one exception: it accepts the gate's 401 as
liveness only when `APP_ENV=staging` and a valid
`STAGING_ACCESS_PASSWORD_SHA256` are set, so Docker does not mark the
healthy gated web container unhealthy. Do not disable the web
healthcheck in Dokploy to work around the gate.

Rollback is clearing the hash variable and
redeploying.

## Dokploy compose patch override and the Resend webhook secret

The repository compose file is the single source of truth for the staging
stack. Dokploy can store a compose patch/override on top of the Git source;
an old patch (created when the backup service was still a one-shot job)
silently wins over the repository file at deploy time. That can resurrect
the old one-shot backup command and drop newer backend environment lines
such as `RESEND_WEBHOOK_SECRET`, so the webhook route keeps failing closed
with 503 even though the variable looks set in the Dokploy UI.

Rules:

- Remove any Dokploy compose patch/override for this service and redeploy
  from the repository file. The long-running backup loop and every backend
  environment line now live in `docker-compose.staging.yml`; nothing needs
  a patch.
- Keep exactly one `RESEND_WEBHOOK_SECRET` line in the Dokploy environment
  editor. A duplicate empty line makes interpolation ambiguous and can
  shadow the real `whsec_` value. The handler reads exactly this name
  (`backend/src/config.ts` -> `email.resendWebhookSecret`); there is no
  alternate name.
- Verify after redeploy, without exposing the secret: the backend boot log
  line `ops configuration` must show `resendWebhookConfigured: true`, and
  an unsigned `POST /api/webhooks/resend` probe must return 401
  `invalid_signature`, not 503 `webhook_not_configured` and not a Basic
  Auth challenge (the staging gate exempts exactly this POST; Svix
  signature verification is its protection).
