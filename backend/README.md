# Siwa Palace Backend (Phase 3 integration)

Independent Fastify + TypeScript backend. The frontend talks only to this
service; it owns identity (Better Auth), authorization, and PostgreSQL 18
access through `DATABASE_URL`. No Supabase, no Lovable, no hosted auth.

Status and open gates: [docs/PHASE3_BACKEND_STATUS.md](docs/PHASE3_BACKEND_STATUS.md)

## Run locally

```sh
cp .env.example .env   # fill real values locally; never commit .env
npm install
npm run migrate        # applies migrations/*.sql, seeds bootstrap hash if set
npm run dev            # listens on HOST:PORT (default 127.0.0.1:3001)
```

Required environment: `DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ chars),
`APP_ORIGIN`. Optional: `GOOGLE_CLIENT_ID/SECRET`, `APPLE_CLIENT_ID/SECRET`
(both of a pair or neither), `BOOTSTRAP_TOKEN_SHA256`. See `.env.example`.
Configuration fails closed: missing/short secrets or an http origin in
production refuse startup.

## Production image

`Dockerfile` builds a multi-stage, non-root image (compiled `dist/`,
production dependencies, `migrations/`) whose default command starts the
API on `HOST:PORT` (image default `0.0.0.0:3001`, healthcheck on
`/healthz`). Configuration is runtime environment only; never pass a
secret as a build argument. Migrations are an explicit operator step
(`node dist/migrate.js` in the image), never automatic on boot. The web
tier reaches this service only through the same-origin `/api` proxy
(`src/lib/api/proxy.server.ts` in the frontend); `/healthz` and `/readyz`
stay private to the container network.

## Verify

```sh
npm run typecheck
npm test   # config unit tests + integration tests on a disposable
           # PostgreSQL 18 cluster (TEST_PG_BIN / TEST_DATABASE_URL override)
```

## Shape

- `src/config.ts` — fail-closed environment validation, no secret defaults.
- `src/auth.ts` — Better Auth: email/password, optional Google/Apple,
  cookie cache disabled, no trusted providers, no implicit linking,
  explicit link only via reauth grant, verified provider email required.
- `src/identity.ts` — server-session identity, fresh `user_roles` read per
  request, default-deny guards, hashed single-use reauth grants, audit,
  PostgreSQL rate-limit store.
- `src/app.ts` — API boundary: origin guard, forwarding-header stripping,
  `/healthz`, `/readyz`, `/api/auth/*`, explicit 404 for anything else.
- `src/routes/` — public projections, account, admin/staff.
- `migrations/` — forward-only SQL with checksums: identity/roles,
  domain tables ported from the previous schema, ops tables.
- `src/db/schema.ts` — Drizzle schema for auth + API-queried tables.

## Security invariants

- Roles (`admin`/`staff`) live only in `user_roles`; provider claims and
  client headers are never trusted. Guests have no role row.
- Privileged/sensitive actions require a verified email; admin actions and
  provider linking additionally require a short-lived reauth grant.
- Session/role revocation is immediate (no cookie cache, fresh role read).
- Invitation/bootstrap/reauth tokens are stored only as SHA-256 hashes.
- Public endpoints expose published/visible/active projections only.
- Contact submission fails closed until a captcha verifier is configured;
  booking creation returns 501 until pricing/availability is ported.
