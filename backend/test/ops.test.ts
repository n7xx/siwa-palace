import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { runMigrations } from "../src/db/index.js";
import { MockOutboxMailer, NoopOutboxMailer, EmailOutboxDispatcher } from "../src/email.js";
import { hashToken } from "../src/identity.js";
import { StorageService } from "../src/storage.js";

/**
 * Ops integration tests (email outbox dispatcher, Turnstile wiring, storage
 * retention/orphan sweep) on a disposable PostgreSQL 18 cluster with
 * synthetic data only. The outbox mailer is a mock; Turnstile siteverify is
 * a fake fetch; no real credential or provider is involved.
 */
const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-ops-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + (process.pid % 40000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let adminCookie = "";
let staffCookie = "";
const mails: AuthMail[] = [];
const mockMailer = new MockOutboxMailer();
let pgStarted = false;
let siteverifyCalls = 0;

function asPgUser(bin: string, args: string[]): void {
  if (process.getuid?.() === 0) {
    execFileSync(
      "runuser",
      [
        "-u",
        "nobody",
        "--",
        "env",
        "HOME=/tmp",
        `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
        join(BIN, bin),
        ...args,
      ],
      { stdio: "pipe" },
    );
  } else {
    execFileSync(join(BIN, bin), args, { stdio: "pipe" });
  }
}

before(async () => {
  assert.ok(
    existsSync(join(BIN, "initdb")),
    `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN`,
  );
  if (process.getuid?.() === 0 && BIN.startsWith(homedir())) {
    const copied = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-backend-pgprefix`;
    if (!existsSync(join(copied, "bin", "initdb"))) {
      rmSync(copied, { recursive: true, force: true });
      execFileSync("cp", ["-a", join(BIN, ".."), copied]);
      execFileSync("chown", ["-R", "nobody:nogroup", copied]);
    }
    BIN = join(copied, "bin");
  }
  rmSync(ROOT, { recursive: true, force: true });
  mkdirSync(SOCK, { recursive: true });
  if (process.getuid?.() === 0) execFileSync("chown", ["-R", "nobody:nogroup", ROOT]);
  asPgUser("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust"]);
  asPgUser("pg_ctl", [
    "-D",
    DATA,
    "-l",
    join(ROOT, "pg.log"),
    "-o",
    `-k ${SOCK} -p ${PORT} -c listen_addresses=''`,
    "start",
  ]);
  pgStarted = true;
  asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_ops_test"]);
  const databaseUrl = `postgresql://postgres@/siwa_ops_test?host=${SOCK}&port=${PORT}`;
  built = buildApp(
    {
      databaseUrl,
      authSecret: "synthetic-test-secret-at-least-32-characters",
      appOrigin: ORIGIN,
      host: "127.0.0.1",
      port: 3001,
      nodeEnv: "test",
      appEnv: "development" as const,
      secureCookies: true,
      storageRoot: join(ROOT, "storage"),
      storageSweepDeleteEnabled: true,
      turnstile: {
        siteKey: "test-site-key",
        secretKey: "test-secret-key",
        allowedHostnames: ["app.siwa.test"],
        allowedActions: ["booking", "contact"],
        mode: "live" as const,
      },
      email: { provider: "mock", from: "stay@siwa.test" },
    },
    {
      mailer: async (mail) => {
        mails.push(mail);
      },
      outboxMailer: mockMailer,
      turnstileFetch: async (_url, init) => {
        siteverifyCalls += 1;
        const form = new URLSearchParams(String(init?.body));
        const token = form.get("response");
        const body =
          token === "turnstile-ok" || token === "turnstile-contact"
            ? {
                success: true,
                hostname: "app.siwa.test",
                action: token === "turnstile-contact" ? "contact" : "booking",
                challenge_ts: new Date().toISOString(),
              }
            : token === "turnstile-wrong-host"
              ? {
                  success: true,
                  hostname: "evil.example.com",
                  action: "contact",
                  challenge_ts: new Date().toISOString(),
                }
              : { success: false, "error-codes": ["invalid-input-response"] };
        return new Response(JSON.stringify(body), {
          headers: { "content-type": "application/json" },
        });
      },
    },
  );
  await runMigrations(built.pool);
  await built.storage.init();
  adminCookie = await makeUser("admin@ops.test", "admin");
  staffCookie = await makeUser("staff@ops.test", "staff");
});

after(async () => {
  await built?.close();
  if (pgStarted) {
    const args = ["-D", DATA, "-m", "immediate", "stop"];
    if (process.getuid?.() === 0) {
      spawnSync(
        "runuser",
        [
          "-u",
          "nobody",
          "--",
          "env",
          "HOME=/tmp",
          `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
          join(BIN, "pg_ctl"),
          ...args,
        ],
        { stdio: "pipe" },
      );
    } else {
      spawnSync(join(BIN, "pg_ctl"), args, { stdio: "pipe" });
    }
  }
  rmSync(ROOT, { recursive: true, force: true });
});

async function req(
  method: string,
  url: string,
  opts: { cookie?: string; body?: unknown; origin?: string | null } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await built.app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.body as never,
  });
  const setCookie = res.headers["set-cookie"];
  const cookieList = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test response shape varies
  let json: any = null;
  try {
    json = res.json();
  } catch {
    /* non-JSON */
  }
  return {
    status: res.statusCode,
    json,
    body: res.body,
    cookies: cookieList.map((c) => String(c).split(";")[0]).join("; "),
  };
}

async function makeUser(email: string, role: "admin" | "staff"): Promise<string> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail ${email}`);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(r.status, 200, `signin ${email}`);
  const row = await built.pool.query(`SELECT id FROM "user" WHERE email = $1`, [email]);
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [
    row.rows[0].id,
    role,
  ]);
  return r.cookies;
}

async function enqueue(kind: string, dedupe: string, payload: Record<string, unknown> = {}) {
  const row = await built.pool.query<{ id: string }>(
    `INSERT INTO email_outbox (kind, dedupe_key, to_email, payload)
     VALUES ($1, $2, 'guest@ops.test', $3) RETURNING id`,
    [kind, dedupe, JSON.stringify(payload)],
  );
  return row.rows[0]?.id as string;
}

test("ops: admin-only status, list, and authorization", async () => {
  let r = await req("GET", "/api/admin/ops/status", { origin: null });
  assert.equal(r.status, 401);
  r = await req("GET", "/api/admin/ops/status", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 403);
  r = await req("GET", "/api/admin/ops/status", { cookie: adminCookie, origin: null });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.email.provider, "mock");
  assert.equal(r.json.email.configured, true);
  assert.equal(r.json.turnstile.configured, true);
  assert.deepEqual(r.json.turnstile.allowedHostnames, ["app.siwa.test"]);
  assert.equal(r.json.storage.sweepDeleteEnabled, true);
  assert.equal(r.json.maintenance.enabled, false, "maintenance scheduler off by default");
  assert.equal(r.json.maintenance.running, false);
  assert.equal(r.json.maintenance.storageSweepDryRun, false);
  assert.equal(r.json.maintenance.lastTickAt, null);
  assert.doesNotMatch(r.body, /test-secret-key/);

  const id = await enqueue("confirmed", "ops:list:confirmed", { reference: "SP-OPS001" });
  r = await req("GET", "/api/admin/ops/email-outbox?status=pending&kind=confirmed", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200, r.body);
  assert.ok(r.json.rows.some((row: { id: string }) => row.id === id));
  assert.equal(r.json.rows[0].payload, undefined, "payload is never listed");
  r = await req("GET", "/api/admin/ops/email-outbox?status=bogus", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 400);
  r = await req("GET", "/api/admin/ops/email-outbox", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 403);
});

test("ops: branded email preview is admin-only and audited", async () => {
  let r = await req("POST", "/api/admin/ops/email-preview", {
    cookie: staffCookie,
    body: { to: "owner@example.com", kind: "confirmed" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/admin/ops/email-preview", {
    cookie: adminCookie,
    body: { to: "not-an-email", kind: "confirmed" },
  });
  assert.equal(r.status, 400);
  const before = mockMailer.sent.length;
  r = await req("POST", "/api/admin/ops/email-preview", {
    cookie: adminCookie,
    body: { to: "owner@example.com", kind: "confirmed" },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.ok, true);
  assert.equal(mockMailer.sent.length, before + 1);
  const sent = mockMailer.sent[mockMailer.sent.length - 1];
  assert.equal(sent?.to, "owner@example.com");
  assert.match(sent?.subject ?? "", /^\[Preview\]/);
  assert.match(sent?.html ?? "", /Siwa Palace/);
  assert.match(sent?.html ?? "", /Design preview with sample data/);
  const row = await built.pool.query(
    `SELECT kind, status, payload FROM email_outbox
      WHERE kind = 'email_preview' ORDER BY created_at DESC LIMIT 1`,
  );
  assert.equal(row.rows[0].status, "sent");
  assert.equal(row.rows[0].payload.sample_data, true);
  const audit = await built.pool.query(
    `SELECT detail FROM audit_events WHERE action = 'email_preview.sent'
      ORDER BY created_at DESC LIMIT 1`,
  );
  assert.equal(audit.rows[0].detail.recipientDomain, "example.com");
  assert.doesNotMatch(JSON.stringify(audit.rows[0].detail), /owner@/);
});

test("ops: flush sends via mock, ignores auth intents, backs off on failure", async () => {
  // Send the earlier confirmed row first so the injected failure below
  // deterministically lands on the cancelled row (FIFO dispatch).
  const setup = await req("POST", "/api/admin/ops/email-outbox/flush", {
    cookie: adminCookie,
    body: { limit: 50 },
  });
  assert.equal(setup.status, 200, setup.body);
  assert.ok(mockMailer.sent.some((m) => m.subject.includes("confirmed")));
  const authId = await enqueue("auth_verify-email", "ops:auth-intent");
  const failId = await enqueue("cancelled", "ops:will-fail", { reference: "SP-OPS002" });
  mockMailer.failNext(1);

  // Dry-run mutates nothing.
  let r = await req("POST", "/api/admin/ops/email-outbox/flush", {
    cookie: adminCookie,
    body: { dryRun: true, limit: 50 },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.dryRun, true);
  assert.equal(r.json.sent, 0);
  assert.equal(r.json.due, 1, "auth intents are not dispatchable due rows");

  r = await req("POST", "/api/admin/ops/email-outbox/flush", {
    cookie: adminCookie,
    body: { limit: 50 },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.sent, 0, JSON.stringify(r.json));
  assert.equal(r.json.failed, 1);
  assert.equal(r.json.skipped, 0);

  const rows = await built.pool.query(
    `SELECT id, status, attempts, last_error, provider_message_id
       FROM email_outbox WHERE id = ANY($1::uuid[])`,
    [[authId, failId]],
  );
  const byId = new Map(rows.rows.map((row) => [row.id, row]));
  assert.equal(byId.get(authId).status, "pending", "auth intent is never claimed by worker/flush");
  assert.equal(byId.get(authId).attempts, 0);
  assert.equal(byId.get(failId).status, "pending", "failure backs off, not lost");
  assert.equal(byId.get(failId).attempts, 1);
  assert.ok(mockMailer.sent.some((m) => m.subject.includes("confirmed")));

  const audit = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events WHERE action = 'email_outbox.flushed'`,
  );
  assert.ok(audit.rows[0].n >= 1);
});

test("ops: retry resets failed rows and refuses sent/auth rows", async () => {
  const failedId = await enqueue("rejected", "ops:retry-me");
  await built.pool.query(
    `UPDATE email_outbox SET status = 'failed', attempts = 5, last_error = 'boom'
      WHERE id = $1`,
    [failedId],
  );
  let r = await req("POST", `/api/admin/ops/email-outbox/${failedId}/retry`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.row.status, "pending");
  assert.equal(r.json.row.attempts, 0);

  r = await req("POST", "/api/admin/ops/email-outbox/flush", {
    cookie: adminCookie,
    body: { limit: 50 },
  });
  assert.equal(r.status, 200);
  r = await req("POST", `/api/admin/ops/email-outbox/${failedId}/retry`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 409, "sent rows are not retryable");

  const authRow = await built.pool.query(
    `SELECT id FROM email_outbox WHERE kind = 'auth_verify-email' LIMIT 1`,
  );
  r = await req("POST", `/api/admin/ops/email-outbox/${authRow.rows[0].id}/retry`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 409, "auth intents hold no token and cannot retry");

  r = await req("POST", "/api/admin/ops/email-outbox/not-a-uuid/retry", {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 404);
});

test("ops: unconfigured dispatcher flush is a no-op that consumes nothing", async () => {
  const id = await enqueue("request_received", "ops:noop-flush");
  const dispatcher = new EmailOutboxDispatcher(built.pool, new NoopOutboxMailer());
  const summary = await dispatcher.flush({ limit: 50 });
  assert.equal(summary.configured, false);
  assert.equal(summary.reason, "email_provider_not_configured");
  assert.equal(summary.sent, 0);
  assert.equal(summary.claimed, 0);
  const row = await built.pool.query(`SELECT status, attempts FROM email_outbox WHERE id = $1`, [
    id,
  ]);
  assert.equal(row.rows[0].status, "pending");
  assert.equal(row.rows[0].attempts, 0);
});

test("ops: turnstile wiring guards contact, wrong host and replay fail", async () => {
  const contact = (captchaToken: string, email: string) =>
    req("POST", "/api/public/contact", {
      body: {
        name: "Synthetic Guest",
        email,
        subject: "Hello there",
        message: "A synthetic contact message.",
        captchaToken,
      },
    });

  let r = await contact("turnstile-contact", "contact1@ops.test");
  assert.equal(r.status, 201, r.body);

  r = await contact("turnstile-wrong-host", "contact2@ops.test");
  assert.equal(r.status, 403);

  r = await contact("bogus-token", "contact3@ops.test");
  assert.equal(r.status, 403);

  // A token hash already consumed (e.g. by a booking) is rejected locally
  // without another siteverify call.
  await built.pool.query(`INSERT INTO used_captcha_tokens (token_hash) VALUES ($1)`, [
    hashToken("turnstile-ok"),
  ]);
  const callsBefore = siteverifyCalls;
  r = await contact("turnstile-ok", "contact4@ops.test");
  assert.equal(r.status, 403);
  assert.equal(siteverifyCalls, callsBefore);
});

test("ops: storage sweep dry-run plans, confirmed run deletes only candidates", async () => {
  const bucketDir = join(ROOT, "storage", "site-media");
  const old = new Date(Date.now() - 72 * 3600_000);
  const writeAged = (name: string, when: Date) => {
    const path = join(bucketDir, name);
    writeFileSync(path, "synthetic");
    utimesSync(path, when, when);
    return path;
  };
  const orphanPath = writeAged("orphan-old.jpg", old);
  const youngPath = writeAged("orphan-young.jpg", new Date());
  const tempPath = writeAged(".tmp-abandoned", old);
  mkdirSync(join(bucketDir, "a-directory"), { recursive: true });

  // Unreferenced old object + referenced old object + missing binary.
  const sha = "a".repeat(64);
  const insertObject = async (key: string, createdDaysAgo: number) => {
    const row = await built.pool.query<{ id: string }>(
      `INSERT INTO storage_objects
         (bucket, object_key, content_type, size_bytes, sha256, original_filename, created_at)
       VALUES ('site-media', $1, 'image/jpeg', 9, $2, $1, now() - ($3 || ' days')::interval)
       RETURNING id`,
      [key, sha, String(createdDaysAgo)],
    );
    return row.rows[0]?.id as string;
  };
  const unreferencedId = await insertObject("unreferenced-old.jpg", 90);
  writeAged("unreferenced-old.jpg", old);
  const referencedId = await insertObject("referenced-old.jpg", 90);
  const referencedPath = writeAged("referenced-old.jpg", old);
  await built.pool.query(
    `INSERT INTO gallery_items (url, storage_object_id, visible)
     VALUES ('placeholder.svg', $1, true)`,
    [referencedId],
  );
  const missingId = await insertObject("missing.jpg", 90);
  await built.pool.query(
    `INSERT INTO gallery_items (url, storage_object_id, visible) VALUES ('placeholder.svg', $1, true)`,
    [missingId],
  );
  const youngObjectId = await insertObject("young-object.jpg", 1);
  const youngObjectPath = writeAged("young-object.jpg", new Date());

  // Default is dry-run: plan only, nothing deleted.
  let r = await req("POST", "/api/admin/ops/storage/sweep", {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.dryRun, true);
  assert.ok(r.json.orphanFiles.some((f: { name: string }) => f.name === "orphan-old.jpg"));
  assert.ok(r.json.tempFiles.some((f: { name: string }) => f.name === ".tmp-abandoned"));
  assert.equal(r.json.youngOrphanFiles, 1);
  assert.ok(r.json.unreferencedObjects.some((o: { id: string }) => o.id === unreferencedId));
  assert.ok(!r.json.unreferencedObjects.some((o: { id: string }) => o.id === referencedId));
  assert.ok(!r.json.unreferencedObjects.some((o: { id: string }) => o.id === youngObjectId));
  assert.ok(r.json.missingFiles.some((o: { id: string }) => o.id === missingId));
  assert.ok(existsSync(orphanPath), "dry-run deletes nothing");

  // Real run needs explicit confirmation.
  r = await req("POST", "/api/admin/ops/storage/sweep", {
    cookie: adminCookie,
    body: { dryRun: false },
  });
  assert.equal(r.status, 400);
  assert.ok(existsSync(orphanPath));

  r = await req("POST", "/api/admin/ops/storage/sweep", {
    cookie: staffCookie,
    body: { dryRun: false, confirm: "DELETE" },
  });
  assert.equal(r.status, 403);
  assert.ok(existsSync(orphanPath));

  r = await req("POST", "/api/admin/ops/storage/sweep", {
    cookie: adminCookie,
    body: { dryRun: false, confirm: "DELETE" },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.deletedOrphanFiles, 1);
  assert.equal(r.json.deletedTempFiles, 1);
  assert.equal(r.json.deletedUnreferencedObjects, 1);
  assert.ok(!existsSync(orphanPath));
  assert.ok(!existsSync(tempPath));
  assert.ok(existsSync(youngPath), "young orphan kept");
  assert.ok(existsSync(referencedPath), "referenced object kept");
  assert.ok(existsSync(youngObjectPath), "young unreferenced object kept");
  assert.ok(existsSync(join(bucketDir, "a-directory")), "directories never touched");

  const remaining = await built.pool.query(
    `SELECT id FROM storage_objects WHERE id = ANY($1::uuid[])`,
    [[unreferencedId, referencedId, missingId, youngObjectId]],
  );
  const remainingIds = new Set(remaining.rows.map((row) => row.id));
  assert.ok(!remainingIds.has(unreferencedId));
  assert.ok(remainingIds.has(referencedId));
  assert.ok(remainingIds.has(missingId), "missing binary metadata is report-only");

  const audit = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events WHERE action = 'storage.sweep_completed'`,
  );
  assert.equal(audit.rows[0].n, 1);
});

test("ops: sweep deletion refuses when the master switch is off", async () => {
  const disabled = new StorageService(built.pool, {
    ...built.config,
    storageSweepDeleteEnabled: false,
  });
  const plan = await disabled.runSweep({});
  assert.equal(plan.dryRun, true);
  assert.equal(plan.deleteEnabled, false);
  await assert.rejects(
    disabled.runSweep({ dryRun: false, actorId: "admin" }),
    /storage_sweep_delete_disabled/,
  );
});
