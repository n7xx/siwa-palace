import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EmailNotConfiguredError,
  MockOutboxMailer,
  NoopOutboxMailer,
  ResendOutboxMailer,
  createOutboxMailer,
  renderOutboxEmail,
} from "../src/email.js";
import { createProviderAuthMailer } from "../src/auth.js";
import { createTurnstileVerifier } from "../src/turnstile.js";

const turnstileConfig = {
  siteKey: "site-key",
  secretKey: "secret-key",
  allowedHostnames: ["app.example.com"],
  allowedActions: ["booking", "contact"],
  mode: "live" as const,
};

function siteverify(body: unknown, status = 200): typeof fetch {
  return async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
}

const okBody = (overrides: Record<string, unknown> = {}) => ({
  success: true,
  hostname: "app.example.com",
  action: "booking",
  challenge_ts: new Date().toISOString(),
  ...overrides,
});

test("turnstile: valid token passes, adapter accepts allowlisted actions", async () => {
  const verifier = createTurnstileVerifier(turnstileConfig, { fetchFn: siteverify(okBody()) });
  assert.deepEqual(await verifier.verify("tok", { expectedAction: "booking" }), {
    ok: true,
    hostname: "app.example.com",
    action: "booking",
  });
  assert.equal(await verifier.asCaptchaVerifier()("tok", "127.0.0.1"), true);
});

test("turnstile: hostname, action, and stale challenge are rejected", async () => {
  const wrongHost = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ hostname: "evil.example.com" })),
  });
  assert.deepEqual(await wrongHost.verify("tok"), { ok: false, reason: "hostname_mismatch" });

  const wrongAction = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ action: "login" })),
  });
  assert.deepEqual(await wrongAction.verify("tok"), { ok: false, reason: "action_mismatch" });
  assert.deepEqual(await wrongAction.verify("tok", { expectedAction: "booking" }), {
    ok: false,
    reason: "action_mismatch",
  });

  const stale = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ challenge_ts: new Date(Date.now() - 10 * 60_000).toISOString() })),
  });
  assert.deepEqual(await stale.verify("tok"), { ok: false, reason: "stale_challenge" });

  const missingTs = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ challenge_ts: undefined })),
  });
  assert.equal((await missingTs.verify("tok")).ok, false);
});

test("turnstile: duplicate, invalid, and unavailable fail closed", async () => {
  const duplicate = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] }),
  });
  assert.deepEqual(await duplicate.verify("tok"), {
    ok: false,
    reason: "expired_or_duplicate",
  });

  const invalid = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify({ success: false, "error-codes": ["invalid-input-response"] }),
  });
  assert.deepEqual(await invalid.verify("tok"), { ok: false, reason: "invalid" });

  const down = createTurnstileVerifier(turnstileConfig, {
    fetchFn: async () => {
      throw new Error("network");
    },
  });
  assert.deepEqual(await down.verify("tok"), { ok: false, reason: "unavailable" });
  assert.equal(await down.asCaptchaVerifier()("tok", "127.0.0.1"), false);

  const httpError = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify({}, 500),
  });
  assert.deepEqual(await httpError.verify("tok"), { ok: false, reason: "unavailable" });

  assert.deepEqual(await down.verify(""), { ok: false, reason: "missing_token" });
  assert.deepEqual(await down.verify("x".repeat(4097)), {
    ok: false,
    reason: "token_too_long",
  });
});

test("turnstile: replay pre-check rejects consumed tokens without calling out", async () => {
  let fetchCalls = 0;
  const pool = {
    query: async () => ({ rowCount: 1, rows: [{ "?column?": 1 }] }),
  };
  const verifier = createTurnstileVerifier(turnstileConfig, {
    pool: pool as never,
    fetchFn: async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify(okBody()));
    },
  });
  assert.deepEqual(await verifier.verify("tok"), { ok: false, reason: "reused" });
  assert.equal(fetchCalls, 0);

  const brokenPool = {
    query: async () => {
      throw new Error("db down");
    },
  };
  const failClosed = createTurnstileVerifier(turnstileConfig, {
    pool: brokenPool as never,
    fetchFn: siteverify(okBody()),
  });
  assert.deepEqual(await failClosed.verify("tok"), { ok: false, reason: "unavailable" });
});

test("turnstile: future challenge, internal errors, and malformed bodies fail closed", async () => {
  const future = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ challenge_ts: new Date(Date.now() + 10 * 60_000).toISOString() })),
  });
  assert.deepEqual(await future.verify("tok"), { ok: false, reason: "stale_challenge" });

  const internal = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify({ success: false, "error-codes": ["internal-error"] }),
  });
  assert.deepEqual(await internal.verify("tok"), { ok: false, reason: "unavailable" });

  const malformed = createTurnstileVerifier(turnstileConfig, {
    fetchFn: async () =>
      new Response("not-json", { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.deepEqual(await malformed.verify("tok"), { ok: false, reason: "invalid" });

  const truthyString = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ success: "true" })),
  });
  assert.deepEqual(await truthyString.verify("tok"), { ok: false, reason: "invalid" });

  const missingHostname = createTurnstileVerifier(turnstileConfig, {
    fetchFn: siteverify(okBody({ hostname: undefined })),
  });
  assert.deepEqual(await missingHostname.verify("tok"), {
    ok: false,
    reason: "hostname_mismatch",
  });
});

test("turnstile: siteverify request carries secret, token, ip, and a fresh idempotency key", async () => {
  const forms: URLSearchParams[] = [];
  const verifier = createTurnstileVerifier(turnstileConfig, {
    fetchFn: async (url, init) => {
      assert.equal(String(url), "https://challenges.cloudflare.com/turnstile/v0/siteverify");
      assert.equal(init?.method, "POST");
      forms.push(init?.body as URLSearchParams);
      return new Response(JSON.stringify(okBody()), {
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.equal((await verifier.verify("tok-1", { remoteIp: "203.0.113.7" })).ok, true);
  assert.equal((await verifier.verify("tok-2")).ok, true);
  assert.equal(forms[0]?.get("secret"), "secret-key");
  assert.equal(forms[0]?.get("response"), "tok-1");
  assert.equal(forms[0]?.get("remoteip"), "203.0.113.7");
  assert.equal(forms[1]?.get("remoteip"), null);
  const keys = forms.map((form) => form.get("idempotency_key"));
  assert.ok(keys[0] && keys[1] && keys[0] !== keys[1], "fresh idempotency key per attempt");
});

test("email: noop mailer refuses and mock records", async () => {
  const noop = new NoopOutboxMailer();
  assert.equal(noop.configured, false);
  await assert.rejects(
    noop.send({
      id: "1",
      kind: "confirmed",
      to: "a@example.com",
      subject: "s",
      text: "t",
      html: "h",
    }),
    EmailNotConfiguredError,
  );

  const mock = new MockOutboxMailer();
  const sent = await mock.send({
    id: "row-1",
    kind: "confirmed",
    to: "a@example.com",
    subject: "s",
    text: "t",
    html: "h",
  });
  assert.equal(sent.providerMessageId, "mock-row-1");
  assert.equal(mock.sent.length, 1);
  mock.failNext();
  await assert.rejects(
    mock.send({
      id: "2",
      kind: "confirmed",
      to: "a@example.com",
      subject: "s",
      text: "t",
      html: "h",
    }),
    /mock_provider_failure/,
  );

  assert.equal(createOutboxMailer(undefined).configured, false);
  assert.equal(createOutboxMailer({ provider: "mock" }).provider, "mock");
  assert.equal(createOutboxMailer({ provider: "resend" }).configured, false);
});

test("email: resend sends with idempotency and sanitizes provider failures", async () => {
  let request: { url: string; init: RequestInit | undefined } | undefined;
  const mailer = new ResendOutboxMailer("secret-test-key", "stay@example.com", {
    fetchFn: async (url, init) => {
      request = { url: String(url), init };
      return new Response(JSON.stringify({ id: "resend-message-1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.equal(mailer.configured, true);
  assert.deepEqual(
    await mailer.send({
      id: "outbox-row-1",
      kind: "confirmed",
      to: "guest@example.com",
      replyTo: "hello@example.com",
      subject: "Confirmed",
      text: "Text",
      html: "<p>Text</p>",
    }),
    { providerMessageId: "resend-message-1" },
  );
  assert.equal(request?.url, "https://api.resend.com/emails");
  const headers = request?.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer secret-test-key");
  assert.equal(headers["Idempotency-Key"], "outbox-row-1");
  assert.deepEqual(JSON.parse(String(request?.init?.body)), {
    from: "stay@example.com",
    to: ["guest@example.com"],
    subject: "Confirmed",
    text: "Text",
    html: "<p>Text</p>",
    reply_to: "hello@example.com",
  });

  const rejected = new ResendOutboxMailer("secret-test-key", "stay@example.com", {
    fetchFn: async () =>
      new Response(JSON.stringify({ message: "secret-test-key guest@example.com" }), {
        status: 422,
        headers: { "content-type": "application/json" },
      }),
  });
  await assert.rejects(
    rejected.send({
      id: "outbox-row-2",
      kind: "confirmed",
      to: "guest@example.com",
      subject: "Confirmed",
      text: "Text",
      html: "<p>Text</p>",
    }),
    (error: unknown) => error instanceof Error && error.message === "resend_http_422",
  );

  const unavailable = createOutboxMailer(
    { provider: "resend", from: "stay@example.com", resendApiKey: "secret-test-key" },
    {
      fetchFn: async () => {
        throw new Error("network secret-test-key");
      },
    },
  );
  await assert.rejects(
    unavailable.send({
      id: "outbox-row-3",
      kind: "confirmed",
      to: "guest@example.com",
      subject: "Confirmed",
      text: "Text",
      html: "<p>Text</p>",
    }),
    /resend_unavailable/,
  );
});

test("email: provider auth mailer sends token link without storing it", async () => {
  const mock = new MockOutboxMailer();
  const audits: unknown[][] = [];
  const pool = {
    query: async (_sql: string, values: unknown[]) => {
      audits.push(values);
    },
  };
  const mailer = createProviderAuthMailer(mock, "stay@example.com", pool as never);
  await mailer({
    kind: "reset-password",
    to: "guest@example.com",
    url: "https://staging.siwapalace.com/reset?token=abc&next=/account",
  });
  assert.equal(mock.sent.length, 1);
  assert.equal(mock.sent[0]?.from, "stay@example.com");
  assert.match(mock.sent[0]?.text ?? "", /token=abc/);
  assert.match(mock.sent[0]?.html ?? "", /token=abc&amp;next/);
  assert.match(mock.sent[0]?.id ?? "", /^auth-reset-password-/);
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.[0], "auth_reset-password");
  assert.doesNotMatch(JSON.stringify(audits), /token=/);
});

test("email: rendering allowlists fields and escapes html", () => {
  const rendered = renderOutboxEmail("confirmed", {
    reference: "SP-ABC123",
    guest_name: "<script>alert(1)</script>",
    check_in: "2027-01-01",
    check_out: "2027-01-03",
    nights: 2,
    status: "confirmed",
    secret_field: "must-not-appear",
  });
  assert.ok(rendered);
  assert.match(rendered.subject, /confirmed/);
  assert.match(rendered.text, /SP-ABC123/);
  assert.doesNotMatch(rendered.text, /must-not-appear/);
  assert.doesNotMatch(rendered.html, /<script>/);
  assert.match(rendered.html, /&lt;script&gt;/);

  // Auth intents and unknown kinds are never dispatchable.
  assert.equal(renderOutboxEmail("auth_verify-email", {}), null);
  assert.equal(renderOutboxEmail("something_else", {}), null);
});

test("email worker: drains queued booking rows automatically and stops cleanly", async () => {
  const { EmailOutboxWorker } = await import("../src/email.js");
  let flushes = 0;
  const summaries: unknown[] = [];
  const dispatcher = {
    status: () => ({ provider: "resend", configured: true }),
    flush: async () => {
      flushes += 1;
      return {
        provider: "resend",
        configured: true,
        dryRun: false,
        due: flushes === 1 ? 2 : 0,
        claimed: flushes === 1 ? 2 : 0,
        sent: flushes === 1 ? 2 : 0,
        failed: 0,
        skipped: 0,
        pending: 0,
      };
    },
  };
  const worker = new EmailOutboxWorker(dispatcher as never, {
    intervalMs: 10,
    batchSize: 2,
    onSummary: (summary) => summaries.push(summary),
  });
  assert.equal(worker.start(), true);
  await new Promise((resolve) => setTimeout(resolve, 35));
  await worker.stop();
  assert.ok(flushes >= 2, "startup drain plus polling flush");
  assert.equal(summaries.length, 1);
  assert.equal(worker.running, false);
});

test("email worker: unconfigured provider never starts and errors do not kill polling", async () => {
  const { EmailOutboxWorker } = await import("../src/email.js");
  const unconfigured = new EmailOutboxWorker(
    {
      status: () => ({
        provider: "none",
        configured: false,
        reason: "email_provider_not_configured",
      }),
      flush: async () => {
        throw new Error("must not flush");
      },
    } as never,
    { intervalMs: 10 },
  );
  assert.equal(unconfigured.start(), false);
  assert.equal(unconfigured.running, false);

  let calls = 0;
  const errors: unknown[] = [];
  const worker = new EmailOutboxWorker(
    {
      status: () => ({ provider: "resend", configured: true }),
      flush: async () => {
        calls += 1;
        if (calls === 1) throw new Error("db temporarily unavailable");
        return {
          provider: "resend",
          configured: true,
          dryRun: false,
          due: 0,
          claimed: 0,
          sent: 0,
          failed: 0,
          skipped: 0,
          pending: 0,
        };
      },
    } as never,
    { intervalMs: 10, onError: (error) => errors.push(error) },
  );
  assert.equal(worker.start(), true);
  await new Promise((resolve) => setTimeout(resolve, 35));
  await worker.stop();
  assert.ok(calls >= 2);
  assert.equal(errors.length, 1);
});
