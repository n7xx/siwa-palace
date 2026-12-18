# Backend security hardening (OWASP pass)

Scope: `backend/` only, reviewed 2026-12-16 and reconciled 2026-12-18
after production cutover. Payment activation is out of scope here;
Apple sign-in was skipped by owner instruction and stays stopped.

## Already in place (verified in code and tests)

- Default-deny routing: unregistered paths 404; identity only from the
  server session plus a fresh `user_roles` read per request; no cookie
  cache, so revocation is immediate.
- Origin guard on every mutating request (provider callbacks exempted,
  protected by Better Auth state/PKCE); forwarding headers stripped,
  socket-peer IP only; no CORS headers, so cross-origin browser reads
  are denied by construction.
- Security headers on every response: CSP `default-src 'none'`,
  `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff, no-referrer,
  Permissions-Policy (incl. `payment=()`), COOP/CORP same-origin,
  HSTS when secure cookies are on, `cache-control: no-store`, staging
  `x-robots-tag: noindex`.
- Auth: min password 12, reset tokens 15 min, sessions revoked on reset,
  7-day session TTL with 30-day absolute cap, verified provider email
  required, no implicit account linking, explicit link only with a
  single-use reauth grant, auth rate limits per endpoint.
- Tokens (bootstrap, invitations, reauth, holds, captcha) stored only as
  SHA-256 hashes; signed storage URLs HMAC, max 5 min; uploads
  magic-byte checked with size caps; validation errors carry field path
  and code only, never submitted values.
- Fail-closed config: no secret defaults, production requires https
  origin and the DML-only `siwa_runtime` role; migrations refuse the
  runtime/backup roles. DB roles split migrator/runtime/backup, PUBLIC
  revoked, audit/domain-event history append-only for runtime.
- Public forms fail closed without captcha; captcha tokens single-use;
  per-IP/per-email rate limits in PostgreSQL with hashed keys.

## Added in this pass

- Server-generated `x-request-id` (client-supplied ids never echoed, so
  logs cannot be forged); pino redaction for authorization/cookie/
  set-cookie/password/token/secret paths as defense in depth.
- Error handler: 4xx logged as warn without stack, stable codes
  (`payload_too_large`, `unsupported_media_type`, `rate_limited`,
  `bad_request`), parser internals never echoed; 5xx still full log.
- `requestTimeout` 30 s (slow-loris bound on request receipt),
  `keepAliveTimeout` 75 s, `maxRequestsPerSocket` 1000. No socket
  inactivity timeout: SSE heartbeats are the liveness mechanism.
- SSE subscriber cap (1000): excess anonymous subscribers get 503
  `event_stream_full` and can fall back to polling.
- Bounded public projections and shared capped pagination everywhere
  (see database-review.md); pool/query/statement/idle-in-transaction
  timeouts so a wedged database cannot pin sockets indefinitely.
- Graceful shutdown with drain budget; uncaught errors are fatal.

## Known gaps / owner decisions (not silently fixed)

- Per-IP rate limiting is shared across clients while the backend is
  socket-peer-first behind the web proxy. Resolving the real client IP
  needs an explicit trusted-proxy design as its own reviewed change;
  trusting `x-forwarded-for` without it would be spoofable.
- No global request rate limit at the backend edge; per-endpoint limits
  cover auth, booking, contact, reauth, invitations, and ops. A global
  limiter belongs with the trusted-proxy decision above.
- `/readyz` exposes PostgreSQL major version, migration count, and pool
  stats. It is not proxied to the browser (private container network);
  keep it that way in any future topology.
- Dependency audit and secret scanning are not CI gates today. The
  installed workflow (`.github/workflows/ci.yml`, see `docs/ci.md`) runs
  the required `verify` and `backend` jobs only, so run `bun audit` and a
  secret scan manually per release until those gates are added.
- Google sign-in, Cloudflare Turnstile, and Resend sending from the
  verified domain are verified live on staging and production. Apple
  remains stopped by owner decision, not an open gate to work around.

