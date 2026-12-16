# Continuous integration

Phase 2 prepared a GitHub Actions workflow for `.github/workflows/ci.yml`,
but that file is not in the repository yet, so GitHub Actions CI is not
active. The only file under `.github/` is `dependabot.yml`. Adding or
updating workflow files requires a credential with workflow permission (the
`workflow` scope on a personal access token, or the Workflows permission on
a GitHub App); the automation credential used for this branch does not have
it, which is the blocker. The owner, or an automation credential granted
workflow permission, must add the prepared workflow as
`.github/workflows/ci.yml` and verify the first runs before anyone treats CI
as a gate. Once added, it is designed to run on every pull request, on
pushes to `main`, weekly on a schedule (so the dependency audit and secret
scan keep checking for newly published advisories), and on manual dispatch.

## Jobs

| Job                | What it runs                                                                                                                                                                                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `quality`          | `bun install --frozen-lockfile`, then lint, format check, and typecheck.                                                                                                                                                                                                                |
| `test-build`       | Frozen install, the Vitest suite, and a Nitro `node-server` build.                                                                                                                                                                                                                      |
| `backend` (to add) | `npm ci` in `backend/`, typecheck, build, and `npm test` against a disposable PostgreSQL 18 service container (set `TEST_DATABASE_URL`/`TEST_BOOKING_DATABASE_URL`, or provide PG18 binaries via `TEST_PG_BIN`). Not in the prepared workflow yet; add it when the workflow file lands. |
| `dependency-audit` | `bun audit --audit-level=high` against the locked dependency graph.                                                                                                                                                                                                                     |
| `secret-scan`      | Gitleaks over the full git history.                                                                                                                                                                                                                                                     |

The build job also verifies that `.output/server/index.mjs` exists and that
`.output/nitro.json` records the `node-server` preset, so a silent preset
change fails CI instead of shipping the wrong server bundle.

## Security posture

- Every action is pinned to a full commit SHA with the release version in a
  trailing comment. `.github/dependabot.yml` proposes pin updates as
  reviewed pull requests.
- The workflow starts with `permissions: {}` and each job opts in to
  read-only access only (`contents: read`, plus `pull-requests: read` for
  the secret scanner).
- No repository secrets are referenced. The only token passed anywhere is
  the automatic `GITHUB_TOKEN`, given to Gitleaks. A personal-account
  repository needs no `GITLEAKS_LICENSE`; if the repo ever moves to an
  organization, that job will fail visibly until a free license secret is
  added.
- Checkout uses `persist-credentials: false`, so dependency install scripts
  cannot read a git token from `.git/config`.
- There are no `pull_request_target` or `workflow_run` triggers, so fork
  pull request code only runs with the restricted `pull_request` token.
- There is no dependency cache. A frozen install is fast, and skipping the
  cache removes a cache-poisoning surface between pull requests and `main`.
- Bun is pinned to 1.4.4 in the prepared workflow, the version the baseline
  below was measured with. Bump it deliberately, in the same change that
  re-verifies the baseline.

## Running the same checks locally

```sh
bun install --frozen-lockfile
bun run lint
bun run format:check
bun run typecheck
bun run test
NITRO_PRESET=node-server bun run build
bun audit --audit-level=high
# Backend (disposable PostgreSQL 18; see docs/testing.md):
cd backend && npm ci && npm run typecheck && npm run build && npm test
```

`typecheck` and `format:check` scripts were added to `package.json` in this
phase; they wrap the already-installed `tsc` and `prettier`, no new
dependencies.

## Baseline measured on 2026-12-16, and the formatting fix

The lint and format debt was measured locally (Bun 1.4.4, Node 24) at commit
`ff9be07`, before the formatting fix:

- `bun run format:check`: FAIL, code style issues in 209 files (166
  TypeScript/TSX, 38 JSON, 4 Markdown, 1 CSS).
- `bun run lint`: FAIL, 5,956 problems (5,929 errors, 27 warnings). Of the
  errors, 5,925 were `prettier/prettier` formatting errors. The 4 remaining
  errors were `@typescript-eslint/no-explicit-any` (2, in
  `backend/test/backend.test.ts`), `@typescript-eslint/ban-ts-comment` for
  `@ts-nocheck` in `scripts/bun-glob-shim.ts`, and
  `@typescript-eslint/no-unused-expressions` in `scripts/qa-permissions.ts`.
  The 27 warnings were `react-refresh/only-export-components` (23) and
  `react-hooks/exhaustive-deps` (4); warnings do not fail the job.
- The root cause was not quote style. Most of the codebase already uses
  double quotes, and switching `.prettierrc` to `singleQuote: true` was
  measured to make things worse (290 files failing instead of 209). The debt
  was mainly long lines that `printWidth: 100` wraps, plus mixed formatting
  in scripts and data files. `.prettierrc` was therefore kept unchanged.

The fix applied on this branch is formatting-only, plus three
behavior-neutral lint fixes: the backend test helper now declares the JSON
shape it reads instead of `any`, the QA script counter uses `if`/`else`
instead of a ternary expression, and the Bun glob shim keeps its deliberate
`@ts-nocheck` (the `bun` module types are not installed) behind a justified
single-line ESLint disable. The 36 machine-translated catalogs in
`src/lib/locales/*.json` are excluded in `.prettierignore`: they are
regenerated as minified JSON, and formatting them would add about 32,000
lines with no review value. The two other formatted JSON data files were
verified deep-equal to their previous contents.

After the fix, on the files that were in the baseline:

- `prettier --check` on the 173 formatted files: pass. (Prettier needed a
  second `--write` pass to converge on `scripts/qa-permissions.ts`; a single
  pass left that one file non-idempotent.)
- `eslint` on the 167 baseline TypeScript/TSX files plus
  `backend/test/backend.test.ts`: 0 errors, 21 warnings (17
  `react-refresh/only-export-components`, 4
  `react-hooks/exhaustive-deps`). The remaining 6 warnings live in files
  outside the baseline set, for the same total of 27 warnings as before.
  Fixing those warnings would change component structure or hook behavior,
  so they were deliberately left.
- Frontend tests: pass, 33 files, 210 tests. Backend typecheck: pass.
  Backend tests (`backend.test.ts` and `config.test.ts`): pass, 8 tests.

Still unverified until the workflow file lands and runs on GitHub:

- `bun audit --audit-level=high`: could not be verified locally. The npm
  advisory endpoint returned HTTP 403 from the local environment, so the
  audit result is unknown until the first GitHub run. The job is blocking
  on high and critical advisories with no `--ignore` exceptions; any future
  exception needs a reachability argument recorded in this file first.
- Gitleaks: not installed locally, so not run. A manual pattern sweep of
  tracked files found no private keys, GitHub tokens, AWS keys, or JWTs.
  The first GitHub run is the real verification, including git history.
