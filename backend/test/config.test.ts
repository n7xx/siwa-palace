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
