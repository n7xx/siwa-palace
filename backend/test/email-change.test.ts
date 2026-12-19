import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { runMigrations } from "../src/db/index.js";
import { hashToken } from "../src/identity.js";

/**
 * Verified email change (Instinct #68) integration tests on a
 * disposable PostgreSQL cluster: reauth-bound request, token mailed
 * to the new address only, confirmation applies + revokes sessions,
 * username-only/disabled/viewer refusals, supersede/expiry, Google
 * staff self-reauth, pending redaction and rate limits.
 */
const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-email-change-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + (process.pid % 40000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let unconfigured: BuiltApp;
const mails: AuthMail[] = [];
let pgStarted = false;
let adminCookie = "";
let staffCookie = "";
let staff2Cookie = "";
let viewerCookie = "";
let adminId = "";
let staffId = "";
let staff2Id = "";
let viewerId = "";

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
  // Always a disposable cluster of its own (like platform.test.ts):
  // TEST_DATABASE_URL is shared with backend.test.ts in CI.
  {
    assert.ok(existsSync(join(BIN, "initdb")), `PostgreSQL binaries not found in ${BIN}`);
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
    asPgUser("createdb", [
      "-h",
      SOCK,
      "-p",
      String(PORT),
      "-U",
      "postgres",
      "siwa_email_change_test",
    ]);
  }
  const databaseUrl = `postgresql://postgres@/siwa_email_change_test?host=${SOCK}&port=${PORT}`;
  const config = {
    databaseUrl,
    authSecret: "synthetic-test-secret-at-least-32-characters",
    appOrigin: ORIGIN,
    host: "127.0.0.1",
    port: 3001,
    nodeEnv: "test",
    appEnv: "development" as const,
    secureCookies: true,
  };
  built = buildApp(config, {
    mailer: async (mail) => {
      mails.push(mail);
    },
    captchaVerifier: async (token) => token === "valid-captcha",
  });
  const first = await runMigrations(built.pool);
  assert.ok(first.applied.includes("0036_email_change_requests.sql"), first.applied.join(","));
  // Same pool/secret, but no mail provider: email change must refuse.
  unconfigured = buildApp(config, { pool: built.pool });

  adminCookie = await makeUser("admin@ec.test", "admin");
  staffCookie = await makeUser("staff@ec.test", "staff");
  staff2Cookie = await makeUser("staff2@ec.test", "staff");
  viewerCookie = await makeUser("viewer@ec.test", "viewer");
  adminId = await userId("admin@ec.test");
  staffId = await userId("staff@ec.test");
  staff2Id = await userId("staff2@ec.test");
  viewerId = await userId("viewer@ec.test");
});

after(async () => {
  await unconfigured?.app.close();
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
  opts: {
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
    app?: BuiltApp;
  } = {},
) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await (opts.app ?? built).app.inject({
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

async function userId(email: string): Promise<string> {
  const row = await built.pool.query(`SELECT id FROM "user" WHERE email = $1`, [email]);
  return row.rows[0].id as string;
}

async function makeUser(email: string, role: "admin" | "staff" | "viewer"): Promise<string> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail ${email}`);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  const cookie = await signin(email);
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [
    await userId(email),
    role,
  ]);
  return cookie;
}

async function signin(email: string): Promise<string> {
  const r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(r.status, 200, `signin ${email}: ${r.body}`);
  return r.cookies;
}

async function passwordGrant(
  cookie: string,
  purpose: "admin" | "sensitive",
  subjectId: string,
): Promise<string> {
  const r = await req("POST", "/api/reauth", {
    cookie,
    body: { password: PW, purpose, action: "change_email", subjectId },
  });
  assert.equal(r.status, 200, `reauth grant: ${r.body}`);
  assert.equal(r.json.action, "change_email");
  assert.equal(r.json.subjectId, subjectId);
  return r.json.grant as string;
}

function changeMailToken(to: string): string {
  const mail = [...mails].reverse().find((m) => m.kind === "change-email" && m.to === to);
  assert.ok(mail, `change-email mail to ${to}`);
  const url = new URL(mail.url);
  assert.equal(url.pathname, "/auth/email-change");
  const token = url.searchParams.get("token");
  assert.ok(token);
  return token;
}

async function clearRateBuckets(keys: string[]): Promise<void> {
  for (const key of keys) {
    await built.pool.query(`DELETE FROM rate_limits WHERE bucket_key = $1`, [hashToken(key)]);
  }
}

test("admin request mails the new address only; anonymous confirm applies and revokes sessions", async () => {
  // No grant, then a grant bound to another subject: both refused,
  // nothing pending, account untouched.
  let r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: adminCookie,
    body: { email: "staff-new@ec.test" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "reauth_required");
  const wrongSubject = await passwordGrant(adminCookie, "admin", staff2Id);
  r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": wrongSubject },
    body: { email: "staff-new@ec.test" },
  });
  assert.equal(r.status, 403, "grant bound to another subject cannot be spent here");

  const grant = await passwordGrant(adminCookie, "admin", staffId);
  r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: " Staff-New@EC.test " },
  });
  assert.equal(r.status, 202, r.body);
  assert.equal(r.json.status, "pending_verification");
  assert.equal(r.json.email, "staff-new@ec.test");
  const token = changeMailToken("staff-new@ec.test");
  assert.ok(!r.body.includes(token), "token is never returned to the requester");

  const pending = await built.pool.query(
    `SELECT token_hash, status, new_email FROM email_change_requests WHERE user_id = $1`,
    [staffId],
  );
  assert.equal(pending.rows.length, 1);
  assert.equal(pending.rows[0].status, "pending");
  assert.equal(
    pending.rows[0].token_hash,
    createHash("sha256").update(token).digest("hex"),
    "only the token hash is stored",
  );
  const before = await built.pool.query(`SELECT email, email_verified FROM "user" WHERE id = $1`, [
    staffId,
  ]);
  assert.equal(before.rows[0].email, "staff@ec.test", "email unchanged until confirmation");
  const leaked = await built.pool.query(
    `SELECT (SELECT count(*) FROM email_outbox WHERE payload::text LIKE '%' || $1 || '%') AS outbox,
            (SELECT count(*) FROM audit_events WHERE detail::text LIKE '%' || $1 || '%') AS audit`,
    [token],
  );
  assert.equal(Number(leaked.rows[0].outbox), 0, "token never enters the outbox");
  assert.equal(Number(leaked.rows[0].audit), 0, "token never enters the audit log");

  // The admin's own session cannot spend the staff token.
  r = await req("POST", "/api/email-change/confirm", { cookie: adminCookie, body: { token } });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "email_change_session_mismatch");

  // Anonymous confirmation from the new mailbox applies the change.
  r = await req("POST", "/api/email-change/confirm", { body: { token } });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.email, "staff-new@ec.test");
  assert.equal(r.json.emailVerified, true);
  assert.ok(r.json.sessionsRevoked >= 1);
  const afterRow = await built.pool.query(
    `SELECT u.email, u.email_verified, p.email AS profile_email
       FROM "user" u LEFT JOIN profiles p ON p.id = u.id WHERE u.id = $1`,
    [staffId],
  );
  assert.equal(afterRow.rows[0].email, "staff-new@ec.test");
  assert.equal(afterRow.rows[0].email_verified, true);
  assert.equal(afterRow.rows[0].profile_email, "staff-new@ec.test");
  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.equal(r.json.user, null, "target sessions revoked on email change");
  r = await req("POST", "/api/email-change/confirm", { body: { token } });
  assert.equal(r.status, 409, "token is single-use");
  assert.equal(r.json.error, "email_change_already_confirmed");
  staffCookie = await signin("staff-new@ec.test");
});

test("staff self-service: sensitive grant pinned to self, case-insensitive uniqueness", async () => {
  // Minting a sensitive grant for someone else is refused.
  let r = await req("POST", "/api/reauth", {
    cookie: staffCookie,
    body: { password: PW, purpose: "sensitive", action: "change_email", subjectId: staff2Id },
  });
  assert.equal(r.status, 403);
  // Staff cannot request a change for another account.
  const grant = await passwordGrant(staffCookie, "sensitive", staffId);
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: staffCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "hijack@ec.test" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "profile_edit_forbidden");
  // Taken address, different case: refused without burning the grant.
  r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: staffCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "ADMIN@ec.test" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "email_in_use");
  r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: staffCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff-self@ec.test" },
  });
  assert.equal(r.status, 202, r.body);
  const token = changeMailToken("staff-self@ec.test");
  r = await req("POST", "/api/email-change/confirm", { cookie: staffCookie, body: { token } });
  assert.equal(r.status, 200, "own session may confirm");
  staffCookie = await signin("staff-self@ec.test");
});

test("username-only, disabled and viewer accounts are refused", async () => {
  await built.pool.query(
    `INSERT INTO "user" (id, name, email, email_verified) VALUES ('username-user', 'Desk', 'desk@team.invalid', false)`,
  );
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ('username-user', 'staff')`,
  );
  await built.pool.query(
    `INSERT INTO team_credentials (user_id, credential_kind, username, must_change_password)
     VALUES ('username-user', 'username', 'desk.one', false)`,
  );
  await clearRateBuckets([`email-change-request:${adminId}`]);
  let grant = await passwordGrant(adminCookie, "admin", "username-user");
  let r = await req("POST", "/api/admin/users/username-user/email-change", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "desk@ec.test" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "username_account_no_email");

  await built.pool.query(`UPDATE "user" SET disabled_at = now() WHERE id = $1`, [staff2Id]);
  grant = await passwordGrant(adminCookie, "admin", staff2Id);
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-new@ec.test" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "account_disabled");
  await built.pool.query(`UPDATE "user" SET disabled_at = NULL WHERE id = $1`, [staff2Id]);
  staff2Cookie = await signin("staff2@ec.test");

  r = await req("POST", `/api/admin/users/${viewerId}/email-change`, {
    cookie: viewerCookie,
    body: { email: "viewer-new@ec.test" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "viewer_read_only");
});

test("superseded and expired links never apply; unchanged/invalid refused", async () => {
  await clearRateBuckets([`email-change-request:${adminId}`, `email-change-target:${staff2Id}`]);
  let grant = await passwordGrant(adminCookie, "admin", staff2Id);
  let r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-a@ec.test" },
  });
  assert.equal(r.status, 202);
  const tokenA = changeMailToken("staff2-a@ec.test");
  grant = await passwordGrant(adminCookie, "admin", staff2Id);
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-b@ec.test" },
  });
  assert.equal(r.status, 202);
  const tokenB = changeMailToken("staff2-b@ec.test");
  r = await req("POST", "/api/email-change/confirm", { body: { token: tokenA } });
  assert.equal(r.status, 409, "superseded link refused");
  assert.equal(r.json.error, "email_change_not_pending");
  await built.pool.query(
    `UPDATE email_change_requests SET expires_at = now() - interval '1 minute'
      WHERE user_id = $1 AND status = 'pending'`,
    [staff2Id],
  );
  r = await req("POST", "/api/email-change/confirm", { body: { token: tokenB } });
  assert.equal(r.status, 410);
  assert.equal(r.json.error, "email_change_expired");
  const row = await built.pool.query(`SELECT email FROM "user" WHERE id = $1`, [staff2Id]);
  assert.equal(row.rows[0].email, "staff2@ec.test");

  grant = await passwordGrant(adminCookie, "admin", staff2Id);
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "Staff2@ec.test" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "email_unchanged");
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "sneaky@team.invalid" },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_email");
});

test("staff Google reauth mints a sensitive change_email grant; pending email redacted", async () => {
  await built.pool.query(
    `INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
     VALUES ('google-staff-account', 'google-staff-subject', 'google', $1, now() - interval '1 hour')
     ON CONFLICT (user_id, provider_id) DO UPDATE SET updated_at = now() - interval '1 hour'`,
    [staffId],
  );
  // Staff cannot start an admin-purpose challenge, nor a sensitive
  // one for somebody else.
  let r = await req("POST", "/api/reauth/google/start", {
    cookie: staffCookie,
    body: { purpose: "admin", action: "change_email", subjectId: staffId },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/reauth/google/start", {
    cookie: staffCookie,
    body: { purpose: "sensitive", action: "change_email", subjectId: staff2Id },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/reauth/google/start", {
    cookie: staffCookie,
    body: { purpose: "sensitive", action: "change_email", subjectId: staffId },
  });
  assert.equal(r.status, 200, r.body);
  const challenge = r.json.challenge as string;
  r = await req("POST", "/api/reauth/google/complete", {
    cookie: staffCookie,
    body: { challenge },
  });
  assert.equal(r.status, 403, "pre-challenge session cannot complete");
  const fresh = await signin("staff-self@ec.test");
  r = await req("POST", "/api/reauth/google/complete", { cookie: fresh, body: { challenge } });
  assert.equal(r.status, 403, "fresh session without Google proof cannot complete");
  await built.pool.query(
    `UPDATE account SET updated_at = now() WHERE user_id = $1 AND provider_id = 'google'`,
    [staffId],
  );
  r = await req("POST", "/api/reauth/google/complete", { cookie: fresh, body: { challenge } });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.purpose, "sensitive");
  assert.equal(r.json.action, "change_email");
  assert.equal(r.json.subjectId, staffId);
  staffCookie = fresh;
  await clearRateBuckets([`email-change-request:${staffId}`, `email-change-target:${staffId}`]);
  r = await req("POST", `/api/admin/users/${staffId}/email-change`, {
    cookie: staffCookie,
    headers: { "x-reauth-grant": r.json.grant },
    body: { email: "staff-google@ec.test" },
  });
  assert.equal(r.status, 202, r.body);

  // Pending address: visible to admin and self, redacted for others.
  r = await req("GET", "/api/admin/team-profiles", { cookie: staff2Cookie, origin: null });
  const seenByOther = r.json.items.find((item: { id: string }) => item.id === staffId);
  assert.equal(seenByOther.pending_email, null);
  r = await req("GET", "/api/admin/team-profiles", { cookie: adminCookie, origin: null });
  const seenByAdmin = r.json.items.find((item: { id: string }) => item.id === staffId);
  assert.equal(seenByAdmin.pending_email, "staff-google@ec.test");
  assert.ok(seenByAdmin.pending_email_expires_at);
  r = await req("GET", "/api/admin/team-profiles", { cookie: staffCookie, origin: null });
  const seenBySelf = r.json.items.find((item: { id: string }) => item.id === staffId);
  assert.equal(seenBySelf.pending_email, "staff-google@ec.test");

  const token = changeMailToken("staff-google@ec.test");
  r = await req("POST", "/api/email-change/confirm", { body: { token } });
  assert.equal(r.status, 200);
  staffCookie = await signin("staff-google@ec.test");
});

test("no mail provider: request refused up front and the grant survives", async () => {
  await clearRateBuckets([`email-change-request:${adminId}`, `email-change-target:${staff2Id}`]);
  const grant = await passwordGrant(adminCookie, "admin", staff2Id);
  let r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-final@ec.test" },
    app: unconfigured,
  });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, "email_provider_not_configured");
  r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-final@ec.test" },
  });
  assert.equal(r.status, 202, "same grant still spendable where mail is configured");
  const token = changeMailToken("staff2-final@ec.test");
  r = await req("POST", "/api/email-change/confirm", { body: { token } });
  assert.equal(r.status, 200);
  staff2Cookie = await signin("staff2-final@ec.test");
});

test("request rate limit and audit trail", async () => {
  await clearRateBuckets([
    `email-change-request:${adminId}`,
    `email-change-target:${staff2Id}`,
    `reauth:${adminId}`,
  ]);
  for (let i = 0; i < 5; i += 1) {
    const grant = await passwordGrant(adminCookie, "admin", staff2Id);
    const r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
      cookie: adminCookie,
      headers: { "x-reauth-grant": grant },
      body: { email: "staff2-final@ec.test" },
    });
    assert.equal(r.status, 409, `attempt ${i + 1} reaches validation`);
  }
  const grant = await passwordGrant(adminCookie, "admin", staff2Id);
  const r = await req("POST", `/api/admin/users/${staff2Id}/email-change`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: { email: "staff2-other@ec.test" },
  });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, "rate_limited");

  const audit = await built.pool.query(
    `SELECT action, count(*)::int AS n FROM audit_events
      WHERE action LIKE 'account.email%' GROUP BY action ORDER BY action`,
  );
  const byAction = Object.fromEntries(audit.rows.map((row) => [row.action, row.n]));
  assert.ok(byAction["account.email_change_requested"] >= 5, JSON.stringify(byAction));
  assert.ok(byAction["account.email_changed"] >= 4, JSON.stringify(byAction));
  assert.ok(byAction["account.email_change_rejected"] >= 5, JSON.stringify(byAction));
});
