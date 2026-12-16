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
