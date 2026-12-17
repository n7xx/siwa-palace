import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { poolConfig, validateMigrationFiles } from "../src/db/index.js";
import { EventHub, EventHubFullError } from "../src/events.js";
import { boundedLimit, parsePagination } from "../src/pagination.js";
import { installGracefulShutdown } from "../src/shutdown.js";

const ORIGIN = "https://app.siwa.test";
const config = {
  databaseUrl: "postgresql://postgres@/unused?host=/tmp",
  authSecret: "synthetic-test-secret-at-least-32-characters",
  appOrigin: ORIGIN,
  host: "127.0.0.1",
  port: 3001,
  nodeEnv: "test",
  appEnv: "development" as const,
  secureCookies: true,
};

test("pagination: defaults, caps, and hostile inputs are bounded", () => {
  assert.deepEqual(parsePagination(), { limit: 50, offset: 0 });
  assert.deepEqual(parsePagination({ limit: "10", offset: "20" }), { limit: 10, offset: 20 });
  assert.deepEqual(parsePagination({ limit: "100000", offset: "99999999" }), {
    limit: 100,
    offset: 1_000_000,
  });
  assert.deepEqual(parsePagination({ limit: "abc", offset: "-5" }), { limit: 50, offset: 0 });
  assert.deepEqual(parsePagination({ limit: "0", offset: "0" }), { limit: 50, offset: 0 });
  assert.deepEqual(parsePagination({ limit: "7.9", offset: "3.2" }), { limit: 7, offset: 3 });
  assert.equal(boundedLimit(undefined, 10), 10);
  assert.equal(boundedLimit(10_000, 10), 100);
  assert.equal(boundedLimit(-1, 10), 1);
});

test("pool config: every wait is bounded by default and overridable", () => {
  const defaults = poolConfig("postgresql://x/y");
  // 8 per instance keeps a two-instance rolling restart at 16, under the
  // siwa_runtime CONNECTION LIMIT 20 (bootstrap-roles.sql).
  assert.equal(defaults.max, 8);
  assert.equal(defaults.connectionTimeoutMillis, 5_000);
  assert.equal(defaults.statement_timeout, 15_000);
  assert.equal(defaults.query_timeout, 20_000);
  assert.equal(defaults.idle_in_transaction_session_timeout, 30_000);
  assert.equal(defaults.lock_timeout, 5_000);
  const custom = poolConfig("postgresql://x/y", { max: 4, statementTimeoutMs: 2_000 });
  assert.equal(custom.max, 4);
  assert.equal(custom.statement_timeout, 2_000);
});

test("config: pool/timeout/log knobs are bounded and validated", () => {
  const base = {
    DATABASE_URL: "postgresql://app:pw@127.0.0.1:5432/siwa",
    BETTER_AUTH_SECRET: "synthetic-test-secret-at-least-32-characters",
    APP_ORIGIN: ORIGIN,
  };
  const loaded = loadConfig(base);
  assert.equal(loaded.dbPoolMax, 8);
  assert.equal(loaded.dbLockTimeoutMs, 5_000);
  assert.equal(loaded.dbStatementTimeoutMs, 15_000);
  assert.equal(loaded.logLevel, "info");
  assert.throws(() => loadConfig({ ...base, DB_POOL_MAX: "500" }), /DB_POOL_MAX/);
  // 10 would saturate the runtime role limit during a rolling restart
  // (2 x 10 = CONNECTION LIMIT 20); the cap refuses it at boot.
  assert.throws(() => loadConfig({ ...base, DB_POOL_MAX: "10" }), /DB_POOL_MAX/);
  assert.equal(loadConfig({ ...base, DB_POOL_MAX: "9" }).dbPoolMax, 9);
  // A lock timeout at or above the statement timeout could never fire.
  assert.throws(() => loadConfig({ ...base, DB_LOCK_TIMEOUT_MS: "15000" }), /DB_LOCK_TIMEOUT_MS/);
  assert.throws(() => loadConfig({ ...base, DB_STATEMENT_TIMEOUT_MS: "10" }), /STATEMENT/);
  assert.throws(() => loadConfig({ ...base, LOG_LEVEL: "verbose" }), /LOG_LEVEL/);
  // Timeout layers must nest (statement < query < idle-in-transaction).
  assert.throws(
    () => loadConfig({ ...base, DB_STATEMENT_TIMEOUT_MS: "30000" }),
    /DB_QUERY_TIMEOUT_MS/,
  );
  assert.throws(
    () => loadConfig({ ...base, DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: "20000" }),
    /DB_IDLE_IN_TRANSACTION_TIMEOUT_MS/,
  );
  const nested = loadConfig({
    ...base,
    DB_STATEMENT_TIMEOUT_MS: "5000",
    DB_QUERY_TIMEOUT_MS: "6000",
    DB_IDLE_IN_TRANSACTION_TIMEOUT_MS: "7000",
    DB_LOCK_TIMEOUT_MS: "1000",
  });
  assert.equal(nested.dbQueryTimeoutMs, 6_000);
});

test("migration files: naming and duplicate prefixes are refused", () => {
  assert.deepEqual(validateMigrationFiles(["0002_b.sql", "0001_a.sql"]), [
    "0001_a.sql",
    "0002_b.sql",
  ]);
  assert.throws(() => validateMigrationFiles(["evil.sql"]), /does not match/);
  assert.throws(() => validateMigrationFiles(["0001_a.sql", "0001_b.sql"]), /Duplicate/);
  assert.throws(() => validateMigrationFiles(["0002_b.sql"]), /sequence gap/);
  assert.throws(() => validateMigrationFiles(["0001_a.sql", "0003_c.sql"]), /sequence gap/);
  assert.deepEqual(validateMigrationFiles([]), []);
});

test("app boundary: security headers, request id, origin guard, 404", async () => {
  const built = buildApp(config, { mailer: async () => undefined });
  try {
    const health = await built.app.inject({ method: "GET", url: "/healthz" });
    assert.equal(health.statusCode, 200);
    assert.equal(health.headers["x-content-type-options"], "nosniff");
    assert.equal(health.headers["x-frame-options"], "DENY");
    assert.match(String(health.headers["content-security-policy"]), /default-src 'none'/);
    assert.match(String(health.headers["strict-transport-security"]), /max-age=31536000/);
    assert.match(
      String(health.headers["x-request-id"]),
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    // A client-supplied request id is never echoed back.
    const forged = await built.app.inject({
      method: "GET",
      url: "/healthz",
      headers: { "x-request-id": "attacker-controlled" },
    });
    assert.notEqual(forged.headers["x-request-id"], "attacker-controlled");

    const missing = await built.app.inject({ method: "GET", url: "/api/nope" });
    assert.equal(missing.statusCode, 404);
    assert.deepEqual(missing.json(), { error: "not_found" });

    const crossOrigin = await built.app.inject({
      method: "POST",
      url: "/api/public/contact",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      payload: {},
    });
    assert.equal(crossOrigin.statusCode, 403);
    assert.deepEqual(crossOrigin.json(), { error: "untrusted_origin" });

    const noOrigin = await built.app.inject({
      method: "POST",
      url: "/api/public/contact",
      headers: { "content-type": "application/json" },
      payload: {},
    });
    assert.equal(noOrigin.statusCode, 403);

    // Oversized JSON bodies are refused with a stable code, not a parser leak.
    const oversized = await built.app.inject({
      method: "POST",
      url: "/api/public/contact",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      payload: JSON.stringify({ message: "x".repeat(1_100_000) }),
    });
    assert.equal(oversized.statusCode, 413);
    assert.deepEqual(oversized.json(), { error: "payload_too_large" });
  } finally {
    await built.app.close();
    await built.pool.end().catch(() => undefined);
  }
});

test("readyz: wedged database answers 503 inside the budget", async () => {
  const wedgedPool = {
    query: () => new Promise(() => undefined),
    totalCount: 10,
    idleCount: 0,
    waitingCount: 3,
    on: () => wedgedPool,
    end: async () => undefined,
  };
  const built = buildApp(config, {
    mailer: async () => undefined,
    pool: wedgedPool as unknown as Pool,
  });
  try {
    const started = Date.now();
    const ready = await built.app.inject({ method: "GET", url: "/readyz" });
    assert.equal(ready.statusCode, 503);
    assert.deepEqual(ready.json(), { error: "not_ready" });
    assert.ok(Date.now() - started < 5_000, "readyz must not hang behind a wedged DB");
  } finally {
    await built.app.close();
  }
});

test("event hub: subscriber cap refuses excess clients", async () => {
  const hub = new EventHub(
    {
      connect: async () => {
        throw new Error("no db in unit test");
      },
    } as unknown as Pool,
    { maxClients: 0 },
  );
  await assert.rejects(
    hub.subscribe({} as FastifyRequest, {} as FastifyReply, "public"),
    EventHubFullError,
  );
  await hub.close();
});

test("graceful shutdown: drains once, second signal forces exit", async () => {
  const target = new EventEmitter();
  const exits: number[] = [];
  let closes = 0;
  installGracefulShutdown({
    close: async () => {
      closes += 1;
    },
    log: () => undefined,
    exit: (code) => exits.push(code),
    target: target as unknown as Pick<NodeJS.Process, "on">,
  });
  target.emit("SIGTERM");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closes, 1);
  assert.deepEqual(exits, [0]);
  target.emit("SIGTERM");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closes, 1, "close must run once");
  assert.deepEqual(exits, [0, 1]);
});
