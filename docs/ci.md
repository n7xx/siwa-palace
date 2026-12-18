# Continuous integration

GitHub Actions CI is active in `.github/workflows/ci.yml`. It runs on every
pull request to `main`, on pushes to `main`, and on manual dispatch. Branch
protection requires both jobs below to pass before a merge to `main`.

## Jobs

| Job       | What it runs                                                                 |
| --------- | ---------------------------------------------------------------------------- |
| `verify`  | Node 24 and Bun 1.4.4, `bun install --frozen-lockfile`, typecheck, lint, the Vitest suite, the ops guard-rail tests (`node --test scripts/ops/ops.test.mjs`), and the production build. |
| `backend` | `npm ci` in `backend/`, typecheck, build, and `npm test` against a disposable PostgreSQL 18 service container. |

The workflow runs with `permissions: contents: read` only and references no
repository secrets. Concurrent runs for the same ref cancel in progress.

## Running the same checks locally

```sh
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run test
node --test scripts/ops/ops.test.mjs
bun run build
# Backend (disposable PostgreSQL 18; see docs/testing.md):
cd backend && npm ci && npm run typecheck && npm run build && npm test
```

## History

This file previously described a prepared-but-not-installed workflow from
2026-12-16 (separate quality, test-build, dependency-audit, and secret-scan
jobs). That workflow was never the one installed. The installed workflow is
the two-job `verify` and `backend` setup above, active since 2026-12-17.
Dependency audit and secret scanning are not CI jobs today; do not treat
them as gates until they are added to the workflow and seen green.
