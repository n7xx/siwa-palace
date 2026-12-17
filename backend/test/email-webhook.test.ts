import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { Pool } from "pg";
import { buildApp } from "../src/app.js";
import { loadConfig, type BackendConfig } from "../src/config.js";
import { decodeWebhookSecret, verifyResendWebhookSignature } from "../src/email-webhook.js";

// Published Svix test vector (docs.svix.com): secret, id, timestamp, body.
const VECTOR = {
  secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
  id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
  timestamp: "1614265330",
  body: '{"test": 2432232314}',
  signature: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
};

function sign(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  const digest = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return `v1,${digest}`;
}

test("webhook signature: Svix test vector verifies, tampering and replay fail", () => {
  const headers = { id: VECTOR.id, timestamp: VECTOR.timestamp, signature: VECTOR.signature };
  const now = Number(VECTOR.timestamp);
  assert.equal(
    verifyResendWebhookSignature({
      secret: VECTOR.secret,
      headers,
      rawBody: VECTOR.body,
      nowSeconds: now,
    }),
    true,
  );
  // One changed byte, a stale timestamp, and a wrong secret all fail.
  assert.equal(
    verifyResendWebhookSignature({
      secret: VECTOR.secret,
      headers,
      rawBody: '{"test": 2432232315}',
      nowSeconds: now,
    }),
    false,
  );
  assert.equal(
    verifyResendWebhookSignature({
      secret: VECTOR.secret,
      headers,
      rawBody: VECTOR.body,
      nowSeconds: now + 301,
    }),
    false,
  );
  assert.equal(
    verifyResendWebhookSignature({
      secret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSx",
      headers,
      rawBody: VECTOR.body,
      nowSeconds: now,
    }),
    false,
  );
  // Multiple space-separated entries: any matching v1 wins (key rotation).
  assert.equal(
    verifyResendWebhookSignature({
      secret: VECTOR.secret,
      headers: { ...headers, signature: `v1,AAAA ${VECTOR.signature}` },
      rawBody: VECTOR.body,
      nowSeconds: now,
    }),
    true,
  );
  assert.equal(decodeWebhookSecret("not-a-secret"), null);
  assert.equal(decodeWebhookSecret("whsec_!!!"), null);
  assert.ok(decodeWebhookSecret(VECTOR.secret));
});

test("config: webhook secret must be a whsec_ value when set", () => {
  const base = {
    DATABASE_URL: "postgresql://postgres@/unused?host=/tmp",
    BETTER_AUTH_SECRET: "synthetic-test-secret-at-least-32-characters",
    APP_ORIGIN: "https://app.siwa.test",
  } as NodeJS.ProcessEnv;
  assert.equal(loadConfig({ ...base }).email?.resendWebhookSecret, undefined);
  assert.equal(
    loadConfig({ ...base, RESEND_WEBHOOK_SECRET: VECTOR.secret }).email?.resendWebhookSecret,
    VECTOR.secret,
  );
  assert.throws(
    () => loadConfig({ ...base, RESEND_WEBHOOK_SECRET: "plain-secret" }),
    /RESEND_WEBHOOK_SECRET/,
  );
});

const baseConfig: BackendConfig = {
  databaseUrl: "postgresql://postgres@/unused?host=/tmp",
  authSecret: "synthetic-test-secret-at-least-32-characters",
  appOrigin: "https://app.siwa.test",
  host: "127.0.0.1",
  port: 3001,
  nodeEnv: "test",
  appEnv: "development",
  secureCookies: true,
};

test("webhook route: fail-closed without secret, signature is the only auth", async () => {
  // Unmatched provider id: recordProviderEvent commits with matched=false.
  const client = {
    query: async () => ({ rows: [], rowCount: 0 }),
    release: () => undefined,
  };
  const pool = {
    connect: async () => client,
    query: client.query,
    on: () => pool,
    end: async () => undefined,
    totalCount: 0,
    idleCount: 0,
    waitingCount: 0,
  };

  const unconfigured = buildApp(baseConfig, {
    mailer: async () => undefined,
    pool: pool as unknown as Pool,
  });
  try {
    const refused = await unconfigured.app.inject({
      method: "POST",
      url: "/api/webhooks/resend",
      headers: { "content-type": "application/json" },
      payload: VECTOR.body,
    });
    assert.equal(refused.statusCode, 503);
    assert.deepEqual(refused.json(), { error: "webhook_not_configured" });
  } finally {
    await unconfigured.app.close();
  }

  const configured = buildApp(
    { ...baseConfig, email: { provider: "resend", resendWebhookSecret: VECTOR.secret } },
    { mailer: async () => undefined, pool: pool as unknown as Pool },
  );
  try {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({
      type: "email.bounced",
      data: { email_id: "msg-unmatched", bounce: { type: "Permanent" } },
    });
    // No Origin header: Resend never sends one; the signature authorizes.
    const accepted = await configured.app.inject({
      method: "POST",
      url: "/api/webhooks/resend",
      headers: {
        "content-type": "application/json",
        "svix-id": "msg_test_1",
        "svix-timestamp": timestamp,
        "svix-signature": sign(VECTOR.secret, "msg_test_1", timestamp, body),
      },
      payload: body,
    });
    assert.equal(accepted.statusCode, 200);
    assert.deepEqual(accepted.json(), {
      received: true,
      matched: false,
      transitioned: false,
      duplicate: false,
    });

    const forged = await configured.app.inject({
      method: "POST",
      url: "/api/webhooks/resend",
      headers: {
        "content-type": "application/json",
        "svix-id": "msg_test_2",
        "svix-timestamp": timestamp,
        "svix-signature": "v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      },
      payload: body,
    });
    assert.equal(forged.statusCode, 401);
    assert.deepEqual(forged.json(), { error: "invalid_signature" });

    // Unknown event types are acked and ignored so retries stop.
    const opened = JSON.stringify({ type: "email.opened", data: { email_id: "msg-x" } });
    const ignored = await configured.app.inject({
      method: "POST",
      url: "/api/webhooks/resend",
      headers: {
        "content-type": "application/json",
        "svix-id": "msg_test_3",
        "svix-timestamp": timestamp,
        "svix-signature": sign(VECTOR.secret, "msg_test_3", timestamp, opened),
      },
      payload: opened,
    });
    assert.equal(ignored.statusCode, 200);
    assert.deepEqual(ignored.json(), { received: true, ignored: true });

    // Other JSON routes still get parsed bodies, not raw strings: the
    // origin guard still rejects a cross-origin contact POST with 403.
    const contact = await configured.app.inject({
      method: "POST",
      url: "/api/public/contact",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      payload: {},
    });
    assert.equal(contact.statusCode, 403);
  } finally {
    await configured.app.close();
  }
});
