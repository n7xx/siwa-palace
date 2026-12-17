# Siwa Palace

Website and booking system for Siwa Palace, a lodge in Siwa Oasis, Egypt.
It is a single full-stack application: public pages, a booking journey,
guest accounts, and a staff/admin dashboard in one codebase.

GitHub is the single source of truth for this code. Development is done
with independent tools such as Cursor or VS Code.

## Current architecture

- The frontend talks only to the independent Fastify backend through the
  same-origin `/api` proxy. The browser holds no database credentials and
  never learns the backend address.
- PostgreSQL 18, authentication, authorization, file storage, SSE
  realtime, email outbox, backup, and restore are independent of hosted
  database/auth/storage providers.
- `VITE_BACKEND_API_ENABLED=true` enables data surfaces. Any other value
  fails closed; there is no legacy database fallback.
- The build is fully independent: `vite.config.ts` wires the official
  Vite, TanStack Start, Tailwind CSS, and Nitro plugins directly, with
  the Nitro Node.js server preset as the production target. No hosted
  editor, preview, sandbox, or image CDN is needed to develop, build,
  test, or deploy.
- Retired hosted photographs resolve to a local placeholder
  (`public/placeholder.svg`) or existing local image files until new
  owner photography is added. Destination imagery is licensed and
  credited in the app.

## Prerequisites

Verified working versions (December 2026):

- Node.js 24 (24.22.1 used for verification)
- Bun 1.4.4 (package manager; the lockfile is `bun.lock`)

Install Bun from https://bun.sh and Node.js from https://nodejs.org
(or use your version manager of choice).

## Install dependencies

```sh
git clone https://github.com/n7xx/siwa-palace.git
cd siwa-palace
bun install --frozen-lockfile
```

Use `--frozen-lockfile` so you get exactly the versions in `bun.lock`.

## Environment variables

Copy the example file and fill in your own values:

```sh
cp .env.example .env
```

`.env` is git-ignored and must never be committed. `.env.example`
contains variable names only, no values.

Variables the code reads today:

| Variable               | Where                | Purpose                                                                                                                |
| ---------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `VITE_SITE_URL`        | Browser (build time) | Public site origin for social/OG image URLs; set it to your own domain before a production build                       |
| `PUBLIC_SITE_URL`      | Server only          | Public origin used in outgoing email links                                                                             |
| `TURNSTILE_SITE_KEY`   | Server only          | Cloudflare Turnstile site key. Booking/contact submissions are refused (fail-closed) until both Turnstile keys are set |
| `TURNSTILE_SECRET_KEY` | Server only, secret  | Cloudflare Turnstile secret key                                                                                        |
| `RESEND_API_KEY`       | Server only, secret  | Resend API key for sending queued email                                                                                |
| `EMAIL_FROM`           | Server only          | Sender address for outgoing email                                                                                      |

Rules:

- Only `VITE_*` variables reach the browser. Anything secret must never
  use that prefix.
- Without `VITE_BACKEND_API_ENABLED=true` and a reachable backend,
  data-backed pages fail closed.
- Without both Turnstile keys, public booking and contact submissions
  are refused by design.
- Without `RESEND_API_KEY` and `EMAIL_FROM`, email stays queued in the
  `email_outbox` table instead of being sent.

## Run locally

```sh
bun run dev
```

Then open the URL Vite prints (the dev server is configured for
http://localhost:8080). No network access to any image CDN is needed.

## Typecheck

There is no `typecheck` script yet; run the compiler directly:

```sh
bun x tsc --noEmit
```

This must exit with no errors. The project uses `strict` mode with
`exactOptionalPropertyTypes`, so optional props must not be passed an
explicit `undefined`; use a conditional spread instead.

## Tests

```sh
bun run test
```

Runs the Vitest suite once (`bun run test:watch` for watch mode).
Tests use fictional fixtures from `src/test/fixtures/` only; they do not
touch a live database. Backend integration tests use disposable
PostgreSQL where configured.

## Production build

```sh
bun run build
```

This produces the client and server output under `.output/` using the
Nitro Node.js server preset. Deploy the whole generated output;
deploying only a bare static folder breaks server functions. Set
`VITE_SITE_URL` to the public domain before building so social image
tags use your own host. The build fetches no image bytes from any CDN.

Dual deployment: the same application code builds for two targets, and
Nitro selects the preset from the build environment. Vercel preview
deployments use Nitro's automatically detected `vercel` preset.
Hostinger VPS production uses the standalone `node-server` preset,
which is also the default for local builds. Hostinger production builds
should still set `NITRO_PRESET=node-server` explicitly so the output
can never change by environment accident. Setting `NITRO_PRESET`
explicitly overrides automatic detection on either platform.

## Node server build and local run

For a standalone Node.js server (the intended self-hosted shape):

```sh
NITRO_PRESET=node-server bun run build
node .output/server/index.mjs
```

The server listens on the port Nitro prints (default 3000). Open
http://localhost:3000 and confirm the home page responds. Server-only
environment variables must be present in the shell environment when the
server starts, not only at build time.

## Project structure

```text
src/
  routes/        TanStack Start file routes (public pages, /book journey,
                 guest account, _authenticated/admin dashboard)
  components/    React components, including ui/ primitives
  lib/
    backend/     Realtime, media, roles, and session helpers over /api
    api/         Same-origin independent-backend client and proxy
    booking/     Booking business logic (pricing, availability, history)
    destination/ Siwa destination guide content and research
    locales/     Extra language catalogs
  assets/        Local bundled images and the photo placeholder
  test/          Vitest suites and fictional fixtures
backend/         Fastify API, PostgreSQL migrations, auth, storage, ops
scripts/         Operations and load tooling
docs/            Project documentation
public/          Static files served as-is (icons, robots.txt)
```

Architecture rules for contributors live in `AGENTS.md` (and nested
`AGENTS.md` files under `src/lib/booking/` and `src/components/`).
Business logic belongs in library modules, never in components.

## Database migrations

Independent PostgreSQL migrations live in `backend/migrations/` and are
applied by the backend migration runner with checksums. Treat applied
migrations as immutable history; add a new reviewed migration instead of
editing an applied one. Runtime, migrator, and backup database roles are
separate, and the database publishes no public port in staging compose.

## Deployment notes

- GitHub Actions CI runs typecheck, lint, tests, and build; `main` requires the `verify` check. Staging deploys through Dokploy.
- Do not deploy to Production from an unverified build. At minimum:
  typecheck clean, full test suite green, production build green, and
  the Node server started locally and serving the home page.
- Keep the database off the public internet;
  only the backend API should be reachable, and the frontend must never
  hold database credentials.
