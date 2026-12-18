// Run with: node --test scripts/ops/ops.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  decideAlert,
  parseIntervalMs,
  parseUrls,
  stagingAuthHeaders,
  sendResendAlert,
  backupHeartbeatOk,
  tlsDaysRemaining,
} from "./health-check.mjs";
import { adminCheckUrl } from "./synthetic-admin-check.mjs";
import {
  boundedNumber,
  evaluateLoad,
  isAllowedTarget,
  isOkStatus,
  parsePaths,
  percentile,
  readBodyCapped,
  summarize,
  summarizeByPath,
} from "./load-test.mjs";
import { median, summarizeReports } from "./lighthouse-summary.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("staging Basic auth is scoped to the staging host", () => {
  const expected = {
    authorization: "Basic " + Buffer.from("staging:secret").toString("base64"),
  };
  assert.deepEqual(stagingAuthHeaders("https://staging.siwapalace.com/", "secret"), expected);
  assert.deepEqual(stagingAuthHeaders("https://siwapalace.com/", "secret"), {});
  assert.deepEqual(stagingAuthHeaders("https://staging.example.com/", "secret"), {});
  assert.deepEqual(stagingAuthHeaders("http://staging.siwapalace.com/", "secret"), {});
  assert.deepEqual(stagingAuthHeaders("https://staging.siwapalace.com/", ""), {});
  assert.deepEqual(stagingAuthHeaders("not a url", "secret"), {});
});

test("load target allowlist refuses production by default", () => {
  assert.equal(isAllowedTarget("https://staging.siwapalace.com"), true);
  assert.equal(isAllowedTarget("http://localhost:3000"), true);
  assert.equal(isAllowedTarget("https://siwapalace.com"), false);
  assert.equal(isAllowedTarget("https://siwapalace.com", true), true);
  assert.equal(isAllowedTarget("http://staging.siwapalace.com"), false);
  assert.equal(isAllowedTarget("not a url"), false);
});

test("percentiles and summary are exact on known samples", () => {
  const samples = Array.from({ length: 100 }, (_, i) => ({
    ok: i !== 0,
    latencyMs: i + 1,
  }));
  assert.equal(percentile([10, 20, 30], 50), 20);
  const summary = summarize(samples);
  assert.equal(summary.requests, 100);
  assert.equal(summary.errors, 1);
  assert.equal(summary.errorRate, 0.01);
  assert.equal(summary.p50Ms, 50);
  assert.equal(summary.p95Ms, 95);
  assert.equal(summary.p99Ms, 99);
  assert.equal(summary.maxMs, 100);
});

test("load summary breaks down by path and status", () => {
  const samples = [
    { path: "/", ok: true, status: 200, latencyMs: 100 },
    { path: "/", ok: false, status: 503, latencyMs: 300 },
    { path: "/api/public/rooms", ok: true, status: 200, latencyMs: 50 },
    { path: "/api/public/rooms", ok: false, status: null, latencyMs: 900 },
  ];
  const byPath = summarizeByPath(samples);
  assert.equal(byPath["/"].requests, 2);
  assert.equal(byPath["/"].errors, 1);
  assert.deepEqual(byPath["/"].statusCounts, { 200: 1, 503: 1 });
  assert.equal(byPath["/api/public/rooms"].p95Ms, 900);
  assert.deepEqual(byPath["/api/public/rooms"].statusCounts, {
    200: 1,
    network_error: 1,
  });
});

test("health URL parsing refuses plain http off localhost", () => {
  assert.deepEqual(parseUrls("https://staging.siwapalace.com/"), [
    "https://staging.siwapalace.com/",
  ]);
  assert.throws(() => parseUrls("http://example.com/"), /non-https/);
  // No HEALTH_URLS means the off-VPS probe covers production too.
  assert.deepEqual(parseUrls(undefined), [
    "https://siwapalace.com/",
    "https://siwapalace.com/api/public/rooms",
    "https://staging.siwapalace.com/",
    "https://staging.siwapalace.com/api/public/rooms",
  ]);
});

test("tls days remaining floors toward expiry", () => {
  const now = new Date("2026-12-16T00:00:00Z");
  assert.equal(tlsDaysRemaining("2026-12-30T12:00:00Z", now), 14);
  assert.equal(tlsDaysRemaining("2026-12-15T00:00:00Z", now), -1);
});

test("backup dry run changes nothing and rejects runtime role", () => {
  const out = execFileSync("sh", [join(here, "backup.sh")], {
    env: {
      ...process.env,
      DRY_RUN: "1",
      BACKUP_DIR: "/tmp/siwa-backups",
      BACKUP_DATABASE_URL: "postgres://siwa_backup@db:5432/siwa",
    },
    encoding: "utf8",
  });
  assert.match(out, /DRY_RUN/);
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "backup.sh")], {
        env: {
          ...process.env,
          DRY_RUN: "1",
          BACKUP_DIR: "/tmp/siwa-backups",
          BACKUP_DATABASE_URL: "postgres://siwa_runtime@db:5432/siwa",
        },
        encoding: "utf8",
        stdio: "pipe",
      }),
    /siwa_backup/,
  );
});

test("verify-backup accepts a correct manifest and rejects tampering", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-backup-test-"));
  writeFileSync(join(dir, "storage.tar.gz"), "synthetic");
  const hash = execFileSync("sha256sum", [join(dir, "storage.tar.gz")], {
    encoding: "utf8",
  }).split(" ")[0];
  writeFileSync(
    join(dir, "manifest.txt"),
    `format=siwa-backup-v1\nfile=storage.tar.gz sha256=${hash} bytes=9\n`,
  );
  const ok = execFileSync("sh", [join(here, "verify-backup.sh"), dir], { encoding: "utf8" });
  assert.match(ok, /PASSED/);
  writeFileSync(join(dir, "storage.tar.gz"), "tampered!");
  assert.throws(
    () => execFileSync("sh", [join(here, "verify-backup.sh"), dir], { stdio: "pipe" }),
    /FAILED|Command failed/,
  );
});

test("restore drill refuses a non-drill database name", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-drill-test-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "database.dump"), "synthetic");
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "restore-drill.sh")], {
        env: {
          ...process.env,
          DRY_RUN: "1",
          BACKUP_DIR_PATH: dir,
          RESTORE_DATABASE_URL: "postgres://postgres@db:5432/siwa_production",
        },
        encoding: "utf8",
        stdio: "pipe",
      }),
    /_drill/,
  );
  const out = execFileSync("sh", [join(here, "restore-drill.sh")], {
    env: {
      ...process.env,
      DRY_RUN: "1",
      BACKUP_DIR_PATH: dir,
      RESTORE_DATABASE_URL: "postgres://postgres@db:5432/siwa_restore_test",
    },
    encoding: "utf8",
  });
  assert.match(out, /DRY_RUN/);
});

test("restore RTO drill guards the target and tolerates restic ownership failure only with files present", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-rto-drill-"));
  const bin = join(dir, "bin");
  const work = join(dir, "backups");
  mkdirSync(bin);
  mkdirSync(work);
  const calls = join(dir, "calls.log");
  const stub = (name, body) => {
    const f = join(bin, name);
    writeFileSync(f, `#!/bin/sh\n${body}\n`);
    chmodSync(f, 0o755);
  };
  // restic stub: restores the dump/fingerprint pair under --target
  // unless RESTIC_FILES=0, and exits with RESTIC_EXIT so the lchown
  // ownership-metadata failure proven live can be rehearsed.
  stub(
    "restic",
    [
      'target=""',
      'while [ $# -gt 0 ]; do [ "$1" = "--target" ] && { shift; target="$1"; }; shift; done',
      `printf 'restic target=%s\\n' "$target" >> "${calls}"`,
      'if [ "${RESTIC_FILES:-1}" = "1" ]; then',
      '  mkdir -p "$target/backups"',
      '  printf dump > "$target/backups/siwa-20261217T000000Z.dump"',
      '  printf fp > "$target/backups/siwa-20261217T000000Z.fingerprint.txt"',
      "fi",
      'exit "${RESTIC_EXIT:-0}"',
    ].join("\n"),
  );
  stub("pg_restore", `printf 'pg_restore %s\\n' "$*" >> "${calls}"`);
  stub("psql", `printf 'psql %s\\n' "$*" >> "${calls}"; printf '30\\n'`);
  const fingerprint = join(dir, "fp.sh");
  writeFileSync(
    fingerprint,
    `#!/bin/sh\nprintf 'fingerprint url=%s expected=%s\\n' "$FINGERPRINT_DATABASE_URL" "$EXPECTED_FILE" >> "${calls}"\n`,
  );
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    BACKUP_WORK_DIR: work,
    FINGERPRINT_SCRIPT: fingerprint,
    PGPASSWORD: "test-secret-value",
    RESTIC_PASSWORD: "test-secret-value",
  };
  const script = join(here, "restore-rto-drill.sh");
  assert.ok(existsSync(script), "restore-rto-drill.sh must exist");
  const run = (extra) => spawnSync("sh", [script], { env: { ...env, ...extra }, encoding: "utf8" });

  // A non-drill target fails closed before restic is even called.
  const refused = run({ DRILL_DATABASE: "siwa_production" });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /_drill/);
  assert.equal(existsSync(calls), false);

  // Live caveat: restic exits 1 on lchown ownership metadata under
  // cap_drop ALL although the files restored. With the dump and
  // fingerprint verified present, the drill continues and passes.
  const ok = run({ RESTIC_EXIT: "1", RESTIC_FILES: "1" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /RESTORE_RTO_OK rto_seconds=\d+ tables=30/);
  assert.match(ok.stdout, /lchown ownership-metadata failure/);
  assert.doesNotMatch(ok.stdout + ok.stderr, /test-secret-value/);
  const log = readFileSync(calls, "utf8");
  assert.match(log, /pg_restore .*--no-owner --no-privileges --exit-on-error/);
  assert.match(log, /pg_restore .*-d siwa_restore_drill /);
  assert.match(
    log,
    /fingerprint url=postgres:\/\/siwa_backup@db:5432\/siwa_restore_drill expected=.*\.fingerprint\.txt/,
  );
  // Temp restore dir is cleaned up by default.
  assert.deepEqual(readdirSync(work), []);

  // The same nonzero restic exit with no files restored is a failure,
  // never a tolerated pass, and nothing reaches pg_restore.
  writeFileSync(calls, "");
  const missing = run({ RESTIC_EXIT: "1", RESTIC_FILES: "0" });
  assert.notEqual(missing.status, 0);
  assert.doesNotMatch(missing.stdout, /RESTORE_RTO_OK/);
  assert.doesNotMatch(readFileSync(calls, "utf8"), /pg_restore/);

  // Text guards: drill-name suffix, fingerprint wiring, and no secret
  // variable is ever expanded (so none can be echoed) by the script.
  const src = readFileSync(script, "utf8");
  assert.match(src, /\*_drill\|\*_restore_test/);
  assert.match(src, /EXPECTED_FILE="\$fingerprint_file"/);
  assert.doesNotMatch(src, /\$\{?(PGPASSWORD|RESTIC_PASSWORD|AWS_SECRET_ACCESS_KEY)/);
});

test("db fingerprint dry run connects to nothing and validates inputs", () => {
  // Fingerprint data owns stdout; the plan line is logged to stderr.
  const dry = spawnSync("sh", [join(here, "db-fingerprint.sh")], {
    env: {
      ...process.env,
      DRY_RUN: "1",
      FINGERPRINT_DATABASE_URL: "postgresql://siwa_backup@localhost:5432/siwa",
      EXCLUDE_TABLES: "schema_migrations,session",
    },
    encoding: "utf8",
  });
  assert.equal(dry.status, 0);
  assert.match(dry.stderr, /DRY_RUN/);
  assert.equal(dry.stdout, "");
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "db-fingerprint.sh")], {
        env: { ...process.env, DRY_RUN: "1", FINGERPRINT_DATABASE_URL: "" },
        encoding: "utf8",
        stdio: "pipe",
      }),
    /FINGERPRINT_DATABASE_URL/,
  );
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "db-fingerprint.sh")], {
        env: {
          ...process.env,
          DRY_RUN: "1",
          FINGERPRINT_DATABASE_URL: "postgresql://siwa_backup@localhost:5432/siwa",
          EXCLUDE_TABLES: "x'; DROP TABLE reservations; --",
        },
        encoding: "utf8",
        stdio: "pipe",
      }),
    /EXCLUDE_TABLES/,
  );
});

test("db fingerprint compare is exact on counts, checksums, and table set", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-fingerprint-test-"));
  const expected = join(dir, "expected.txt");
  const actual = join(dir, "actual.txt");
  const lines = [
    "table=reservations rows=3 sha256=" + "a".repeat(64),
    "table=rooms rows=0 sha256=" + "e".repeat(64),
  ];
  writeFileSync(expected, lines.join("\n") + "\n");
  // Order does not matter; the table set, counts, and hashes do.
  writeFileSync(actual, [...lines].reverse().join("\n") + "\n");
  const ok = spawnSync("sh", [join(here, "db-fingerprint.sh"), "--compare", expected, actual], {
    encoding: "utf8",
  });
  assert.equal(ok.status, 0);
  assert.match(ok.stderr, /MATCH/);
  // One row lost in transfer: count and checksum both change.
  writeFileSync(actual, lines.join("\n").replace("rows=3", "rows=2") + "\n");
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "db-fingerprint.sh"), "--compare", expected, actual], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    /MISMATCH/,
  );
  // A table missing on one side is a mismatch, not a pass.
  writeFileSync(actual, lines[0] + "\n");
  assert.throws(
    () =>
      execFileSync("sh", [join(here, "db-fingerprint.sh"), "--compare", expected, actual], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    /MISMATCH/,
  );
});

test("db fingerprint compare rejects malformed files even when identical", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-fingerprint-strict-"));
  const expected = join(dir, "expected.txt");
  const actual = join(dir, "actual.txt");
  const good = "table=rooms rows=3 sha256=" + "a".repeat(64);
  const compare = () =>
    spawnSync("sh", [join(here, "db-fingerprint.sh"), "--compare", expected, actual], {
      encoding: "utf8",
    });
  // The same malformed content on both sides must never read as MATCH:
  // shape validation runs before the equality check.
  const malformedBothSides = [
    [`${good}\n${good}\n`, /duplicate table rooms/],
    ["table=rooms rows=3 sha256=" + "a".repeat(63) + "\n", /sha256 must be exactly 64/],
    ["table=rooms rows=3 sha256=" + "a".repeat(65) + "\n", /sha256 must be exactly 64/],
    ["table=rooms rows=3 sha256=" + "A".repeat(64) + "\n", /sha256 must be exactly 64/],
    ["table=rooms rows=3 sha256=" + "g".repeat(64) + "\n", /sha256 must be exactly 64/],
    ["table=rooms rows=-1 sha256=" + "a".repeat(64) + "\n", /rows must be a non-negative/],
    ["table=rooms rows=+3 sha256=" + "a".repeat(64) + "\n", /rows must be a non-negative/],
    ["table=rooms rows=03 sha256=" + "a".repeat(64) + "\n", /rows must be a non-negative/],
    ["table=rooms rows=3.0 sha256=" + "a".repeat(64) + "\n", /rows must be a non-negative/],
    [`${good} extra=1\n`, /malformed fingerprint line/],
    ["table=rooms rows=3\n", /malformed fingerprint line/],
    ["table=Rooms rows=3 sha256=" + "a".repeat(64) + "\n", /malformed table name/],
    ["table=rooms  rows=3 sha256=" + "a".repeat(64) + "\n", /malformed fingerprint line/],
  ];
  for (const [content, pattern] of malformedBothSides) {
    writeFileSync(expected, content);
    writeFileSync(actual, content);
    const result = compare();
    assert.notEqual(result.status, 0, content);
    assert.match(result.stderr, /invalid expected fingerprint/);
    assert.match(result.stderr, pattern);
    assert.doesNotMatch(result.stderr, /MATCH/);
  }
  // A duplicate hiding in only the actual file, with a different
  // checksum, is invalid input, not a plain mismatch.
  writeFileSync(expected, good + "\n");
  writeFileSync(actual, `${good}\ntable=rooms rows=3 sha256=${"b".repeat(64)}\n`);
  const dupActual = compare();
  assert.notEqual(dupActual.status, 0);
  assert.match(dupActual.stderr, /invalid actual fingerprint/);
  assert.match(dupActual.stderr, /duplicate table rooms/);
  // Negative rows in only the actual file are likewise invalid.
  writeFileSync(actual, "table=rooms rows=-3 sha256=" + "a".repeat(64) + "\n");
  const negativeActual = compare();
  assert.notEqual(negativeActual.status, 0);
  assert.match(negativeActual.stderr, /invalid actual fingerprint/);
  assert.match(negativeActual.stderr, /rows must be a non-negative/);
  // Canonical zero rows and comment noise still pass.
  const zero = "table=rooms rows=0 sha256=" + "e".repeat(64);
  writeFileSync(expected, `# captured under freeze\n${zero}\n`);
  writeFileSync(actual, zero + "\n");
  const ok = compare();
  assert.equal(ok.status, 0);
  assert.match(ok.stderr, /MATCH/);
});

test("health alerts fire on transitions only, hourly while down", async () => {
  assert.equal(decideAlert(null, false, 0), "down");
  assert.equal(decideAlert({ state: "down", lastAlertAt: 0 }, false, 60_000), null);
  assert.equal(decideAlert({ state: "down", lastAlertAt: 0 }, false, 3_600_000), "still_down");
  assert.equal(decideAlert({ state: "down", lastAlertAt: 0 }, true, 1), "recovered");
  assert.equal(decideAlert({ state: "up" }, true, 1), null);
  let calls = 0;
  const sent = await sendResendAlert(
    "down",
    [
      {
        url: "https://staging.siwapalace.com/",
        ok: false,
        status: 503,
        error: "http_503",
        latencyMs: 5,
      },
    ],
    {
      ALERT_EMAIL_TO: "owner@example.invalid",
      RESEND_API_KEY: "test",
      EMAIL_FROM: "no-reply@siwapalace.com",
    },
    async (_url, init) => {
      calls++;
      assert.equal(JSON.parse(init.body).from, "siwapalace.com-noreply <no-reply@siwapalace.com>");
      return { ok: true, status: 200 };
    },
  );
  assert.equal(sent.sent, true);
  assert.equal(calls, 1);
  assert.equal(
    (
      await sendResendAlert("down", [], {}, async () => {
        throw new Error("must not call");
      })
    ).sent,
    false,
  );
});
test("synthetic admin check refuses non-staging targets", () => {
  assert.equal(
    adminCheckUrl(),
    "https://staging.siwapalace.com/api/admin/ops/email-outbox?limit=1",
  );
  assert.throws(() => adminCheckUrl("https://siwapalace.com"), /non-staging/);
});

test("monitor watch interval defaults to five minutes and is bounded", () => {
  assert.equal(parseIntervalMs(undefined), 300_000);
  assert.equal(parseIntervalMs("300000"), 300_000);
  assert.throws(() => parseIntervalMs("1000"), /HEALTH_INTERVAL_MS/);
  assert.throws(() => parseIntervalMs("99999999"), /HEALTH_INTERVAL_MS/);
});

test("compose wires the monitor service, alert env, and state volume", () => {
  const root = join(here, "..", "..");
  const compose = readFileSync(join(root, "docker-compose.staging.yml"), "utf8");
  assert.match(compose, /^  monitor:/m);
  assert.match(compose, /dockerfile: Dockerfile\.monitor/);
  assert.match(compose, /ALERT_EMAIL_TO: \$\{ALERT_EMAIL_TO:-nashaatfathy878@gmail\.com\}/);
  assert.match(
    compose,
    /ALERT_STATE_FILE: \$\{ALERT_STATE_FILE:-\/var\/lib\/siwa-monitor\/state\.json\}/,
  );
  assert.match(compose, /HEALTH_INTERVAL_MS: \$\{HEALTH_INTERVAL_MS:-300000\}/);
  assert.match(compose, /RESEND_API_KEY: \$\{RESEND_API_KEY:-\}/);
  assert.match(compose, /monitor-state:\/var\/lib\/siwa-monitor/);
  const dockerfile = readFileSync(join(here, "Dockerfile.monitor"), "utf8");
  assert.match(dockerfile, /COPY --chown=node:node health-check\.mjs/);
  assert.match(dockerfile, /"--watch"/);
});

test("load status classification counts 4xx as errors and validates thresholds", () => {
  assert.equal(isOkStatus(200), true);
  assert.equal(isOkStatus(302), true);
  assert.equal(isOkStatus(404), false);
  assert.equal(isOkStatus(429), false);
  assert.equal(isOkStatus(502), false);
  const summary = summarize([
    { ok: true, status: 200, bytes: 10, latencyMs: 10 },
    { ok: false, status: 429, bytes: 5, latencyMs: 20 },
    { ok: false, status: null, bytes: 0, errorKind: "timeout", latencyMs: 10000 },
  ]);
  assert.equal(summary.errors, 2);
  assert.equal(summary.bytes, 15);
  assert.deepEqual(summary.errorKinds, { http_429: 1, timeout: 1 });
  assert.equal(boundedNumber(undefined, 0.01, 0, 1, "X"), 0.01);
  assert.throws(() => boundedNumber("nope", 0.01, 0, 1, "X"), /between/);
  assert.throws(() => boundedNumber("2", 0.01, 0, 1, "X"), /between/);
});

test("restic retention prunes and groups by tags, not timestamped paths", () => {
  const script = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "backup-restic.sh"),
    "utf8",
  );
  const forget = script.split("\n").find((l) => l.includes("restic forget"));
  assert.ok(forget, "backup-restic.sh must run restic forget");
  // Without --prune, forget only drops snapshot references and the data
  // stays. Without --group-by tags, the timestamped dump filename puts
  // every snapshot in its own host+paths group and keep-daily/weekly
  // retains all of them.
  assert.match(forget, /--prune\b/);
  assert.match(forget, /--group-by tags\b/);
  assert.match(forget, /--keep-daily 30\b/);
  assert.match(forget, /--keep-weekly 12\b/);
});

test("backup service is a long-running daily loop with fingerprint in snapshot", () => {
  const dir = mkdtempSync(join(tmpdir(), "siwa-backup-loop-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const work = join(dir, "backups");
  const storage = join(dir, "storage");
  const state = join(dir, "state");
  mkdirSync(storage);
  const calls = join(dir, "calls.log");
  const stub = (name, body) => {
    const f = join(bin, name);
    writeFileSync(f, `#!/bin/sh\n${body}\n`);
    chmodSync(f, 0o755);
  };
  stub(
    "pg_dump",
    'while [ $# -gt 0 ]; do [ "$1" = "-f" ] && { shift; printf dump > "$1"; }; shift; done',
  );
  stub(
    "restic",
    `printf '%s\\n' "$*" >> "${calls}"; [ "$1" = backup ] && [ -n "\${RESTIC_FAIL:-}" ] && exit 1; exit 0`,
  );
  const fingerprint = join(dir, "fp.sh");
  writeFileSync(
    fingerprint,
    `#!/bin/sh\nprintf 'table=rooms rows=1 sha256=${"a".repeat(64)}\\n'\n`,
  );
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    POSTGRES_DB: "siwa_staging",
    PGPASSWORD: "x",
    AWS_ACCESS_KEY_ID: "x",
    AWS_SECRET_ACCESS_KEY: "x",
    RESTIC_PASSWORD: "x",
    RESTIC_REPOSITORY: "s3:x",
    BACKUP_RUN_ONCE: "1",
    BACKUP_WORK_DIR: work,
    STORAGE_DIR: storage,
    MONITOR_STATE_DIR: state,
    FINGERPRINT_SCRIPT: fingerprint,
  };
  const script = join(here, "backup-restic.sh");
  const ok = spawnSync("sh", [script], { env, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /BACKUP_OK .*fingerprint=included/);
  const log = readFileSync(calls, "utf8");
  const backupLine = log.split("\n").find((l) => l.startsWith("backup "));
  assert.match(backupLine, /\.dump .*\.fingerprint\.txt /);
  assert.ok(backupLine.endsWith(storage));
  assert.ok(existsSync(join(state, "backup-success.txt")));
  assert.deepEqual(readdirSync(work), []);
  // A failed upload must fail the run and must not refresh heartbeat.
  const before = readFileSync(join(state, "backup-success.txt"), "utf8");
  const bad = spawnSync("sh", [script], { env: { ...env, RESTIC_FAIL: "1" }, encoding: "utf8" });
  assert.notEqual(bad.status, 0);
  assert.equal(readFileSync(join(state, "backup-success.txt"), "utf8"), before);
  assert.deepEqual(readdirSync(work), []);
  // Loop + compose guards: daily schedule, hourly retry, stale-heartbeat
  // startup run, prompt SIGTERM, restart policy, fingerprint mount.
  const src = readFileSync(script, "utf8");
  assert.match(src, /while :; do/);
  assert.match(src, /03:15:00/);
  assert.match(src, /heartbeat missing or older than 26h/);
  assert.match(src, /retrying in 3600s/);
  assert.match(src, /trap .*TERM INT/);
  for (const name of ["docker-compose.staging.yml", "docker-compose.production.yml"]) {
    const compose = readFileSync(join(here, "..", "..", name), "utf8");
    const backup = compose.split("\n  backup:")[1];
    assert.match(backup, /restart: unless-stopped/);
    assert.doesNotMatch(backup.split("\nnetworks:")[0], /profiles:/);
    assert.match(backup, /db-fingerprint\.sh:\/ops\/db-fingerprint\.sh:ro/);
    // Storage and monitor-state are node-owned; without DAC_OVERRIDE
    // snapshots fail reading /storage or writing the heartbeat.
    assert.match(backup, /cap_add:\s*\n\s*- DAC_OVERRIDE/);
  }
  assert.match(src, /timeout 3600 pg_dump/);
  assert.match(src, /--lock-wait-timeout=60s/);
  assert.match(src, /timeout 7200 restic backup/);
  assert.match(src, /timeout 3600 restic forget/);
  assert.match(src, /timeout 3600 restic check/);
  // BusyBox date rejects GNU relative syntax; the daily loop must
  // compute tomorrow by epoch arithmetic or it crash-loops live.
  assert.doesNotMatch(src, /\+1 day/);
  assert.match(src, /date -d "@\$\(\(now \+ 86400\)\)"/);
});

test("backup heartbeat alerts after 26 hours", () => {
  const now = Date.parse("2026-12-17T12:00:00Z");
  assert.equal(backupHeartbeatOk("2026-12-17T00:15:00Z", now), true);
  assert.equal(backupHeartbeatOk("2026-12-16T09:00:00Z", now), false);
  assert.equal(backupHeartbeatOk("", now), false);
});

test("load production flag unlocks only this site's production hosts", () => {
  assert.equal(isAllowedTarget("https://www.siwapalace.com", true), true);
  assert.equal(isAllowedTarget("https://example.com", true), false);
  assert.equal(isAllowedTarget("https://siwapalace.com.evil.example", true), false);
  assert.equal(isAllowedTarget("https://user:pass@staging.siwapalace.com"), false);
  assert.equal(isAllowedTarget("https://staging.siwapalace.com/base"), false);
  assert.equal(isAllowedTarget("https://staging.siwapalace.com/?x=1"), false);
  assert.equal(isAllowedTarget("ftp://localhost:3000"), false);
});

test("load paths are bounded, same-origin, and deduplicated", () => {
  assert.deepEqual(parsePaths("/, /book ,/"), ["/", "/book"]);
  assert.throws(() => parsePaths(""), /at least one/);
  assert.throws(() => parsePaths("//evil.example/"), /same-origin/);
  assert.throws(() => parsePaths("/\\evil.example"), /same-origin/);
  assert.throws(() => parsePaths("https://example.com/"), /same-origin/);
  assert.throws(
    () => parsePaths(Array.from({ length: 21 }, (_, i) => `/p${i}`).join(",")),
    /at most 20/,
  );
});

test("load body cap cancels oversized responses instead of buffering", async () => {
  const small = await readBodyCapped(new Response("hello"), 1024);
  assert.deepEqual(small, { bytes: 5, tooLarge: false });
  const big = await readBodyCapped(new Response("x".repeat(5000)), 1024);
  assert.equal(big.tooLarge, true);
  assert.ok(big.bytes > 1024);
});

test("load verdict names per-path failures a fast homepage would hide", () => {
  const samples = [
    ...Array.from({ length: 99 }, () => ({ path: "/", ok: true, status: 200, latencyMs: 10 })),
    { path: "/api/public/rooms", ok: true, status: 200, latencyMs: 9000 },
  ];
  const summary = summarize(samples);
  assert.equal(summary.meanMs, 99.9);
  const verdict = evaluateLoad(summary, summarizeByPath(samples), {
    maxErrorRate: 0.01,
    maxP95Ms: 2000,
  });
  assert.equal(verdict.pass, false);
  assert.deepEqual(verdict.failures, ["/api/public/rooms p95Ms 9000 > 2000"]);
});

test("lighthouse gate is median performance strictly above 99", () => {
  const rep = (p) => ({
    finalDisplayedUrl: "https://staging.siwapalace.com/",
    lighthouseVersion: "13.9.0",
    categories: {
      performance: { score: p },
      accessibility: { score: 1 },
      "best-practices": { score: 1 },
      seo: { score: 1 },
    },
    audits: { "largest-contentful-paint": { numericValue: 1200 } },
  });
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(summarizeReports([rep(1), rep(0.995), rep(0.98)]).pass, true);
  // A median of exactly 99 does not clear an above-99 gate, and one
  // lucky run cannot hide two slower ones.
  assert.equal(summarizeReports([rep(0.99), rep(0.99), rep(1)]).pass, false);
  assert.throws(() => summarizeReports([{ categories: {} }]), /missing performance/);
});

test("lighthouse workflow is manual, staging-only, and pinned", () => {
  const wf = readFileSync(join(here, "..", "..", ".github", "workflows", "lighthouse.yml"), "utf8");
  assert.match(wf, /workflow_dispatch:/);
  assert.doesNotMatch(wf, /^\s+(schedule|push|pull_request):/m);
  assert.match(wf, /https:\/\/staging\.siwapalace\.com/);
  assert.doesNotMatch(wf, /https:\/\/(www\.)?siwapalace\.com/);
  assert.match(wf, /lighthouse@\d+\.\d+\.\d+/);
  assert.match(wf, /--only-categories=performance,accessibility,best-practices,seo/);
  assert.match(wf, /lighthouse-summary\.mjs/);
});

test("production compose is isolated, indexable-env, and fail-closed", () => {
  const root = join(here, "..", "..");
  const prod = readFileSync(join(root, "docker-compose.production.yml"), "utf8");
  const staging = readFileSync(join(root, "docker-compose.staging.yml"), "utf8");
  assert.match(prod, /^name: siwa-palace-production$/m);
  assert.match(prod, /APP_ENV: production/);
  assert.doesNotMatch(prod, /APP_ENV: staging|STAGING_ACCESS|staging\.siwapalace\.com/);
  assert.match(prod, /HEALTH_URLS:.*https:\/\/siwapalace\.com\//);
  // Environment origins are pinned in compose, never copied across stacks:
  // invitation/auth/email links must stay on their own domain.
  assert.match(prod, /^      APP_ORIGIN: https:\/\/siwapalace\.com$/m);
  assert.match(staging, /^      APP_ORIGIN: https:\/\/staging\.siwapalace\.com$/m);
  assert.match(prod, /VITE_SITE_URL: https:\/\/siwapalace\.com/);
  assert.match(staging, /VITE_SITE_URL: https:\/\/staging\.siwapalace\.com/);
  assert.doesNotMatch(staging, /APP_ORIGIN: https:\/\/siwapalace\.com/);
  assert.match(prod, /BACKUP_TAG: siwa-palace-production/);
  for (const vol of ["db-data", "storage-data", "backup-data", "monitor-state"]) {
    assert.match(prod, new RegExp(`name: siwa-palace-production-${vol}`));
    assert.doesNotMatch(prod, new RegExp(`name: siwa-palace-staging-${vol}`));
  }
  assert.doesNotMatch(prod, /^\s+ports:/m);
  assert.match(prod, /internal: true/);
  assert.match(prod, /cap_drop:\s*\n\s+- ALL/);
  assert.match(prod, /no-new-privileges:true/);
  // Required secrets stay fail-closed (:?) in both stacks.
  for (const compose of [prod, staging]) {
    assert.match(compose, /BETTER_AUTH_SECRET: \$\{BETTER_AUTH_SECRET:\?/);
    assert.match(compose, /POSTGRES_PASSWORD: \$\{POSTGRES_PASSWORD:\?/);
  }
  const env = readFileSync(join(root, ".env.production.example"), "utf8");
  assert.match(env, /^APP_ENV=production$/m);
  assert.match(env, /^APP_ORIGIN=https:\/\/siwapalace\.com$/m);
  assert.doesNotMatch(env, /STAGING_ACCESS/);
  const backup = readFileSync(join(here, "backup-restic.sh"), "utf8");
  assert.match(backup, /BACKUP_TAG.*siwa-palace-staging/);
  assert.match(backup, /siwa-palace-production/);
});

test("compose passes RESEND_WEBHOOK_SECRET to backend only in both stacks", () => {
  const root = join(here, "..", "..");
  for (const file of ["docker-compose.staging.yml", "docker-compose.production.yml"]) {
    const compose = readFileSync(join(root, file), "utf8");
    const backend = compose.split(/^  backend:/m)[1]?.split(/^  [a-z][a-z-]*:/m)[0] ?? "";
    assert.match(
      backend,
      /^      RESEND_WEBHOOK_SECRET: \$\{RESEND_WEBHOOK_SECRET:-\}$/m,
      `${file} backend must receive RESEND_WEBHOOK_SECRET from Dokploy env`,
    );
    // Secret minimization: exactly one service (backend) gets the signing
    // secret; web/monitor/backup must not.
    assert.equal(compose.match(/^ {6}RESEND_WEBHOOK_SECRET:/gm)?.length, 1, file);
  }
});

test("webhook secret reachability is provable and Dokploy patch override is banned", () => {
  const root = join(here, "..", "..");
  const server = readFileSync(join(root, "backend", "src", "server.ts"), "utf8");
  // Boot log proves the env reached the backend container, boolean only.
  assert.match(server, /resendWebhookConfigured: Boolean\(config\.email\?\.resendWebhookSecret\)/);
  const docs = readFileSync(join(root, "docs", "staging-dokploy.md"), "utf8");
  assert.match(docs, /Remove any Dokploy compose patch\/override/);
  assert.match(docs, /exactly one `RESEND_WEBHOOK_SECRET` line/);
  assert.match(docs, /resendWebhookConfigured: true/);
  // No committed compose override may shadow the repository stack.
  for (const name of ["docker-compose.override.yml", "compose.override.yml"]) {
    assert.throws(() => readFileSync(join(root, name), "utf8"), /ENOENT/, name);
  }
});

test("backend waits for successful migrations in both stacks", () => {
  const root = join(here, "..", "..");
  for (const file of ["docker-compose.staging.yml", "docker-compose.production.yml"]) {
    const compose = readFileSync(join(root, file), "utf8");
    const backend = compose.split(/^  backend:/m)[1]?.split(/^  [a-z][a-z-]*:/m)[0] ?? "";
    const migrate = compose.split(/^  migrate:/m)[1]?.split(/^  [a-z][a-z-]*:/m)[0] ?? "";
    assert.match(
      backend,
      /migrate:\s*\n(?:.*\n)*?\s+condition: service_completed_successfully/,
      file,
    );
    assert.doesNotMatch(migrate, /profiles:/, `${file} migrate must run on every deploy`);
  }
});
