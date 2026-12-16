# Continuous integration

Phase 2 added GitHub Actions CI in `.github/workflows/ci.yml`. It runs on
every pull request, on pushes to `main`, weekly on a schedule (so the
dependency audit and secret scan keep checking for newly published
advisories), and on manual dispatch.

## Jobs

| Job                | What it runs                                                             |
| ------------------ | ------------------------------------------------------------------------ |
| `quality`          | `bun install --frozen-lockfile`, then lint, format check, and typecheck. |
| `test-build`       | Frozen install, the Vitest suite, and a Nitro `node-server` build.       |
| `dependency-audit` | `bun audit --audit-level=high` against the locked dependency graph.      |
| `secret-scan`      | Gitleaks over the full git history.                                      |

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
- Bun is pinned to 1.4.4 in the workflow, the version the baseline below was
  measured with. Bump it deliberately, in the same change that re-verifies
  the baseline.

## Running the same checks locally

```sh
bun install --frozen-lockfile
bun run lint
bun run format:check
bun run typecheck
bun run test
NITRO_PRESET=node-server bun run build
bun audit --audit-level=high
```

`typecheck` and `format:check` scripts were added to `package.json` in this
phase; they wrap the already-installed `tsc` and `prettier`, no new
dependencies.

## Baseline measured on 2026-12-16 (read this before trusting a red run)

CI was added on top of a codebase that does not yet pass its own lint and
format rules. That debt is documented here, not hidden: no job uses
`continue-on-error`, and the `quality` job is expected to be red until the
formatting fix lands as its own reviewed change.

Measured locally in the Phase 2 worktree (Bun 1.4.4, Node 24) at commit
`1e24106` plus the CI files:

- `bun install --frozen-lockfile`: pass, 519 packages.
- `bun run typecheck`: pass.
- `bun run test`: pass, 31 files, 182 tests.
- `NITRO_PRESET=node-server bun run build`: pass, `.output/nitro.json`
  records preset `node-server` and `.output/server/index.mjs` exists.
- `bun run format:check`: FAIL. Prettier reports code style issues in 209
  files. The root cause is a config/code mismatch: `.prettierrc` sets
  `singleQuote: false` (double quotes) while most of the codebase is
  written with single quotes.
- `bun run lint`: FAIL. 5,954 problems (5,927 errors, 27 warnings). Of the
  errors, 5,925 are `prettier/prettier` formatting errors, the same root
  cause as above. The remaining 2 errors are real lint findings:
  `@typescript-eslint/ban-ts-comment` for `@ts-nocheck` in
  `scripts/bun-glob-shim.ts`, and `@typescript-eslint/no-unused-expressions`
  in `scripts/qa-permissions.ts`. The 27 warnings are
  `react-refresh/only-export-components` (23) and
  `react-hooks/exhaustive-deps` (4); warnings do not fail the job.
- `bun audit --audit-level=high`: could not be verified locally. The npm
  advisory endpoint returned HTTP 403 from the local environment, so the
  audit result is unknown until the first GitHub run. The job is blocking
  on high and critical advisories with no `--ignore` exceptions; any future
  exception needs a reachability argument recorded in this file first.
- Gitleaks: not installed locally, so not run. A manual pattern sweep of
  tracked files found no private keys, GitHub tokens, AWS keys, or JWTs.
  The first GitHub run is the real verification, including git history.

### Fixing the baseline (separate, owner-approved change)

Formatting 209 files touches frontend and backend source, so it was
deliberately kept out of the CI phase. The fix needs one owner decision
first: keep `.prettierrc` as is (double quotes, `bun run format` rewrites
most files) or change `singleQuote` to `true` to match the existing code
style (a much smaller diff). Either way it should land as a single
formatting-only commit so `git blame` stays usable, followed by fixes for
the 2 non-formatting lint errors. Until then, treat a red `quality` job as
the known baseline and a red `test-build`, `dependency-audit`, or
`secret-scan` job as a new problem.
