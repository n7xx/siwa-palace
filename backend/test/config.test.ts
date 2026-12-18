import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

const base = {
  DATABASE_URL: "postgresql://app:secret@127.0.0.1:5432/siwa",
  BETTER_AUTH_SECRET: "x".repeat(40),
  APP_ORIGIN: "https://app.example.com",
} as NodeJS.ProcessEnv;

test("config: valid minimal env, social providers off by default", () => {
  const config = loadConfig({ ...base });
  assert.equal(config.appOrigin, "https://app.example.com");
  assert.equal(config.secureCookies, true);
  assert.equal(config.google, undefined);
  assert.equal(config.apple, undefined);
  assert.equal(config.host, "127.0.0.1");
});

test("config: fails closed without secrets", () => {
  assert.throws(() => loadConfig({ ...base, DATABASE_URL: "" }), /DATABASE_URL/);
  assert.throws(() => loadConfig({ ...base, BETTER_AUTH_SECRET: "short" }), /32/);
  assert.throws(() => loadConfig({ ...base, DATABASE_URL: "mysql://x" }), /postgres/);
});

test("config: production requires https origin", () => {
  assert.throws(
    () => loadConfig({ ...base, APP_ORIGIN: "http://app.example.com", NODE_ENV: "production" }),
    /https/,
  );
});

test("config: social provider pairs must be complete", () => {
  assert.throws(() => loadConfig({ ...base, GOOGLE_CLIENT_ID: "id-only" }), /together/);
  const config = loadConfig({ ...base, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" });
  assert.equal(config.google?.clientId, "id");
  assert.equal(config.apple, undefined);
});

test("config: bootstrap hash must be sha256 hex", () => {
  assert.throws(() => loadConfig({ ...base, BOOTSTRAP_TOKEN_SHA256: "nope" }), /SHA-256/);
});

test("config: ops defaults are fail-closed", () => {
  const config = loadConfig({ ...base });
  assert.equal(config.turnstile, undefined);
  assert.equal(config.email?.provider, "none");
  assert.equal(config.storageSweepDeleteEnabled, false);
  assert.equal(config.storageOrphanMinAgeHours, 24);
  assert.equal(config.storageUnreferencedRetentionDays, 30);
});

test("config: turnstile pair must be complete, defaults derive from origin", () => {
  assert.throws(() => loadConfig({ ...base, TURNSTILE_SECRET_KEY: "s" }), /together/);
  assert.throws(() => loadConfig({ ...base, TURNSTILE_SITE_KEY: "k" }), /together/);
  const config = loadConfig({
    ...base,
    TURNSTILE_SITE_KEY: "site",
    TURNSTILE_SECRET_KEY: "secret",
  });
  assert.deepEqual(config.turnstile?.allowedHostnames, ["app.example.com"]);
  assert.deepEqual(config.turnstile?.allowedActions, ["booking", "contact"]);
  const custom = loadConfig({
    ...base,
    TURNSTILE_SITE_KEY: "site",
    TURNSTILE_SECRET_KEY: "secret",
    TURNSTILE_ALLOWED_HOSTNAMES: "Example.com, www.example.com",
    TURNSTILE_ALLOWED_ACTIONS: "booking",
  });
  assert.deepEqual(custom.turnstile?.allowedHostnames, ["example.com", "www.example.com"]);
  assert.throws(
    () =>
      loadConfig({
        ...base,
        TURNSTILE_SITE_KEY: "site",
        TURNSTILE_SECRET_KEY: "secret",
        TURNSTILE_ALLOWED_HOSTNAMES: "https://bad.example.com",
      }),
    /hostnames/,
  );
});

test("config: email provider validation", () => {
  assert.throws(() => loadConfig({ ...base, EMAIL_PROVIDER: "smtp" }), /EMAIL_PROVIDER/);
  assert.throws(
    () =>
      loadConfig({
        ...base,
        EMAIL_PROVIDER: "mock",
        APP_ORIGIN: "https://siwapalace.com",
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://siwa_runtime:pw@127.0.0.1:5432/siwa",
      }),
    /mock/,
  );
  assert.throws(() => loadConfig({ ...base, EMAIL_PROVIDER: "resend" }), /RESEND_API_KEY/);
  assert.throws(
    () => loadConfig({ ...base, EMAIL_PROVIDER: "resend", RESEND_API_KEY: "k" }),
    /EMAIL_FROM/,
  );
  assert.throws(() => loadConfig({ ...base, EMAIL_FROM: "not-an-email" }), /EMAIL_FROM/);
  const config = loadConfig({
    ...base,
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "k",
    EMAIL_FROM: "stay@example.com",
  });
  assert.equal(config.email?.provider, "resend");
  const branded = loadConfig({
    ...base,
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "k",
    EMAIL_FROM: "no-reply@siwapalace.com",
  });
  assert.equal(branded.email?.from, "siwapalace.com-noreply <no-reply@siwapalace.com>");
  const alreadyNamed = loadConfig({
    ...base,
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "k",
    EMAIL_FROM: "Wrong Name <no-reply@siwapalace.com>",
  });
  assert.equal(alreadyNamed.email?.from, "siwapalace.com-noreply <no-reply@siwapalace.com>");
});

test("config: storage sweep knobs are bounded", () => {
  assert.throws(() => loadConfig({ ...base, STORAGE_SWEEP_DELETE_ENABLED: "yes" }), /true/);
  assert.throws(() => loadConfig({ ...base, STORAGE_ORPHAN_MIN_AGE_HOURS: "0" }), /between/);
  assert.throws(
    () => loadConfig({ ...base, STORAGE_UNREFERENCED_RETENTION_DAYS: "1.5" }),
    /between/,
  );
  const config = loadConfig({
    ...base,
    STORAGE_SWEEP_DELETE_ENABLED: "true",
    STORAGE_ORPHAN_MIN_AGE_HOURS: "48",
  });
  assert.equal(config.storageSweepDeleteEnabled, true);
  assert.equal(config.storageOrphanMinAgeHours, 48);
});

test("config: email worker defaults and bounds", () => {
  const defaults = loadConfig({
    ...base,
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "k",
    EMAIL_FROM: "stay@example.com",
  });
  assert.equal(defaults.email?.workerEnabled, true);
  assert.equal(defaults.email?.workerIntervalMs, 15000);
  assert.equal(defaults.email?.workerBatchSize, 20);
  const custom = loadConfig({
    ...base,
    EMAIL_WORKER_ENABLED: "false",
    EMAIL_WORKER_INTERVAL_MS: "5000",
    EMAIL_WORKER_BATCH_SIZE: "50",
  });
  assert.equal(custom.email?.workerEnabled, false);
  assert.equal(custom.email?.workerIntervalMs, 5000);
  assert.equal(custom.email?.workerBatchSize, 50);
  assert.throws(() => loadConfig({ ...base, EMAIL_WORKER_ENABLED: "yes" }), /EMAIL_WORKER_ENABLED/);
  assert.throws(() => loadConfig({ ...base, EMAIL_WORKER_INTERVAL_MS: "999" }), /between/);
  assert.throws(() => loadConfig({ ...base, EMAIL_WORKER_BATCH_SIZE: "101" }), /between/);
});

test("config: maintenance scheduler is disabled by default with bounded defaults", () => {
  const config = loadConfig({ ...base });
  assert.equal(config.maintenance?.enabled, false);
  assert.equal(config.maintenance?.intervalMs, 21_600_000);
  assert.equal(config.maintenance?.domainEventRetentionDays, 30);
  assert.equal(config.maintenance?.domainEventBatchSize, 1000);
  assert.equal(config.maintenance?.domainEventMaxBatchesPerTick, 10);
  assert.equal(config.maintenance?.storageSweepEnabled, true);
  assert.equal(config.maintenance?.storageSweepLimit, 100);
  // Empty strings (staging compose pass-through) keep the disabled default.
  const empty = loadConfig({
    ...base,
    MAINTENANCE_ENABLED: "",
    MAINTENANCE_INTERVAL_MS: "",
    MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS: "",
    MAINTENANCE_STORAGE_SWEEP_ENABLED: "",
  });
  assert.equal(empty.maintenance?.enabled, false);
});

test("config: maintenance knobs are validated and bounded", () => {
  assert.throws(() => loadConfig({ ...base, MAINTENANCE_ENABLED: "yes" }), /true/);
  assert.throws(
    () => loadConfig({ ...base, MAINTENANCE_STORAGE_SWEEP_ENABLED: "yes" }),
    /MAINTENANCE_STORAGE_SWEEP_ENABLED/,
  );
  assert.throws(() => loadConfig({ ...base, MAINTENANCE_INTERVAL_MS: "59999" }), /between/);
  assert.throws(() => loadConfig({ ...base, MAINTENANCE_INTERVAL_MS: "604800001" }), /between/);
  assert.throws(
    () => loadConfig({ ...base, MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS: "6" }),
    /between/,
    "retention floor protects SSE replay",
  );
  assert.throws(
    () => loadConfig({ ...base, MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS: "3651" }),
    /between/,
  );
  assert.throws(() => loadConfig({ ...base, MAINTENANCE_DOMAIN_EVENT_BATCH_SIZE: "0" }), /between/);
  assert.throws(
    () => loadConfig({ ...base, MAINTENANCE_DOMAIN_EVENT_BATCH_SIZE: "10001" }),
    /between/,
  );
  assert.throws(
    () => loadConfig({ ...base, MAINTENANCE_DOMAIN_EVENT_MAX_BATCHES: "101" }),
    /between/,
  );
  assert.throws(() => loadConfig({ ...base, MAINTENANCE_STORAGE_SWEEP_LIMIT: "501" }), /between/);
  const config = loadConfig({
    ...base,
    MAINTENANCE_ENABLED: "true",
    MAINTENANCE_INTERVAL_MS: "3600000",
    MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS: "14",
    MAINTENANCE_DOMAIN_EVENT_BATCH_SIZE: "500",
    MAINTENANCE_DOMAIN_EVENT_MAX_BATCHES: "4",
    MAINTENANCE_STORAGE_SWEEP_ENABLED: "false",
    MAINTENANCE_STORAGE_SWEEP_LIMIT: "50",
  });
  assert.equal(config.maintenance?.enabled, true);
  assert.equal(config.maintenance?.intervalMs, 3_600_000);
  assert.equal(config.maintenance?.domainEventRetentionDays, 14);
  assert.equal(config.maintenance?.domainEventBatchSize, 500);
  assert.equal(config.maintenance?.domainEventMaxBatchesPerTick, 4);
  assert.equal(config.maintenance?.storageSweepEnabled, false);
  assert.equal(config.maintenance?.storageSweepLimit, 50);
});

test("config: staging and production origins are pinned separately", () => {
  const staging = loadConfig({
    ...base,
    APP_ENV: "staging",
    APP_ORIGIN: "https://staging.siwapalace.com",
  });
  assert.equal(staging.appOrigin, "https://staging.siwapalace.com");
  assert.throws(
    () => loadConfig({ ...base, APP_ENV: "staging", APP_ORIGIN: "https://siwapalace.com" }),
    /APP_ORIGIN must be https:\/\/staging\.siwapalace\.com when APP_ENV=staging/,
  );
  const production = loadConfig({
    ...base,
    APP_ENV: "production",
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://siwa_runtime:secret@db:5432/siwa",
    APP_ORIGIN: "https://siwapalace.com",
  });
  assert.equal(production.appOrigin, "https://siwapalace.com");
  assert.throws(
    () =>
      loadConfig({
        ...base,
        APP_ENV: "production",
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://siwa_runtime:secret@db:5432/siwa",
        APP_ORIGIN: "https://staging.siwapalace.com",
      }),
    /APP_ORIGIN must be https:\/\/siwapalace\.com when APP_ENV=production/,
  );
});

test("config: staging dashboard hash is staging-only", () => {
  const hash = "a".repeat(64);
  const staging = loadConfig({
    ...base,
    APP_ENV: "staging",
    APP_ORIGIN: "https://staging.siwapalace.com",
    STAGING_ACCESS_PASSWORD_SHA256: hash,
  });
  assert.equal(staging.stagingAccessPasswordSha256, hash);
  assert.throws(
    () =>
      loadConfig({
        ...base,
        APP_ENV: "production",
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://siwa_runtime:secret@db.example.com/siwa",
        APP_ORIGIN: "https://siwapalace.com",
        STAGING_ACCESS_PASSWORD_SHA256: hash,
      }),
    /only allowed when APP_ENV=staging/,
  );
});
