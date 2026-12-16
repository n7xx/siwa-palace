import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { TURNSTILE_TEST_SECRET_KEY, TURNSTILE_TEST_SITE_KEY, loadConfig } from "../src/config.js";
import { createTurnstileVerifier, TURNSTILE_DUMMY_TOKEN } from "../src/turnstile.js";
import { validationFieldDetails } from "../src/validation.js";

const base = {
  DATABASE_URL: "postgres://siwa_runtime:pass@localhost:5432/db",
  BETTER_AUTH_SECRET: "test-secret-with-enough-length-123456",
  APP_ORIGIN: "https://staging.siwapalace.com",
  NODE_ENV: "production",
  APP_ENV: "staging",
} as NodeJS.ProcessEnv;

test("u15a config: dummy Turnstile pair only in explicit staging test mode", () => {
  const staging = loadConfig({
    ...base,
    TURNSTILE_MODE: "test",
    TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
    TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEY,
  });
  assert.equal(staging.appEnv, "staging");
  assert.equal(staging.turnstile?.mode, "test");

  assert.throws(
    () =>
      loadConfig({
        ...base,
        APP_ENV: "production",
        APP_ORIGIN: "https://siwapalace.com",
        TURNSTILE_MODE: "test",
        TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
        TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEY,
      }),
    /only allowed on an explicit staging/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
        TURNSTILE_SECRET_KEY: TURNSTILE_TEST_SECRET_KEY,
      }),
    /refused unless TURNSTILE_MODE=test/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        TURNSTILE_MODE: "test",
        TURNSTILE_SITE_KEY: "real-site",
        TURNSTILE_SECRET_KEY: "real-secret",
      }),
    /official Cloudflare dummy/,
  );
  assert.throws(() => loadConfig({ ...base, APP_ENV: "preview" }), /APP_ENV/);
});

test("u15a turnstile: dummy token passes siteverify shape only in test mode", async () => {
  const verifier = createTurnstileVerifier(
    {
      siteKey: TURNSTILE_TEST_SITE_KEY,
      secretKey: TURNSTILE_TEST_SECRET_KEY,
      allowedHostnames: ["staging.siwapalace.com"],
      allowedActions: ["booking", "contact"],
      mode: "test",
    },
    {
      pool: {
        query: async () => {
          throw new Error("replay store must not be consulted for dummy token");
        },
      } as never,
      fetchFn: async () =>
        new Response(JSON.stringify({ success: true, hostname: "example.com" }), {
          headers: { "content-type": "application/json" },
        }),
    },
  );
  assert.deepEqual(await verifier.verify(TURNSTILE_DUMMY_TOKEN), {
    ok: true,
    hostname: "example.com",
    action: "",
  });
  assert.deepEqual(await verifier.verify("not-the-dummy-token"), {
    ok: false,
    reason: "invalid",
  });
});

test("u15a validation: field details carry path and code, never submitted values", () => {
  const schema = z.object({
    guest: z.object({ email: z.string().email() }),
    rooms: z.number().int().min(1).max(10),
  });
  const parsed = schema.safeParse({ guest: { email: "private-value" }, rooms: 99 });
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const fields = validationFieldDetails(parsed.error);
    assert.deepEqual(fields.map((field) => field.path).sort(), ["guest.email", "rooms"]);
    assert.equal(JSON.stringify(fields).includes("private-value"), false);
  }
});
