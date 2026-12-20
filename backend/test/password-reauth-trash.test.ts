import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { runMigrations } from "../src/db/index.js";
import { purgeExpiredTrashedUsers } from "../src/user-trash.js";
import { hashToken } from "../src/identity.js";

/**
 * Password-only reauth + user trash integration (migrations 0042
 * trash, 0044 password-only). Synthetic accounts only, on a
 * throwaway PostgreSQL like backend.test.ts. Covers: retired
 * sudo/Google/passkey endpoints, set-password for Google-only
 * admin/staff, session-bound provider-free grants required for every
 * sensitive operation, admin invitation grants, credential unlink
 * guard, self/last-admin protection, trash hide/login-block/
 * identifier reuse, restore, permanent delete from trash only with
 * typed confirmation, bounded purge, and the audit trail.
 */

const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const TEAM_PW = "Team-Password-123!";
const SUFFIX = `${process.pid}`;
const ADMIN_EMAIL = `pw-admin-${SUFFIX}@siwa.test`;
const ADMIN2_EMAIL = `pw-admin2-${SUFFIX}@siwa.test`;
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-pw-reauth-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 24000 + (process.pid % 30000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
const mails: AuthMail[] = [];
let pgStarted = false;
let adminCookie = "";
let adminId = "";
let admin2Id = "";
let staffId = "";
let viewerId = "";

interface Json {
  [key: string]: unknown;
  error?: string;
  grant?: string;
  challenge?: string;
  active?: boolean;
  expiresAt?: string;
  remainingSeconds?: number;
  authMethod?: string;
  methods?: { password: boolean; google: boolean; passkey: boolean };
  items?: Array<Record<string, unknown>>;
  user?: { id: string; email?: string; username?: string | null } | null;
  trashed?: boolean;
  restored?: boolean;
  accountStatus?: string;
}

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

async function req(
  method: string,
  url: string,
  opts: {
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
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
  let json: Json = {};
  try {
    json = res.json() as Json;
  } catch {
    /* non-JSON */
  }
  return {
    status: res.statusCode,
    json,
    cookies: cookieList.map((c) => String(c).split(";")[0]).join("; "),
  };
}

async function clearRateLimits(): Promise<void> {
  await built.pool.query(`DELETE FROM rate_limits`);
}

async function mintGrant(
  action: string,
  subjectId?: string,
  cookie = adminCookie,
  password = PW,
): Promise<string> {
  await clearRateLimits();
  const r = await req("POST", "/api/reauth", {
    cookie,
    body: { password, purpose: "admin", action, ...(subjectId ? { subjectId } : {}) },
  });
  assert.equal(r.status, 200, `mint ${action}: ${JSON.stringify(r.json)}`);
  assert.ok(r.json.grant);
  return r.json.grant as string;
}

async function teamSignIn(identifier: string, password = TEAM_PW) {
  return req("POST", "/api/auth/team/sign-in", { body: { identifier, password } });
}

async function createTeamUser(body: Record<string, unknown>, opts: { grant?: string } = {}) {
  return req("POST", "/api/admin/users", {
    cookie: adminCookie,
    body: { password: TEAM_PW, mustChangePassword: false, ...body },
    ...(opts.grant ? { headers: { "x-reauth-grant": opts.grant } } : {}),
  });
}

before(async () => {
  let databaseUrl = process.env.TEST_PW_REAUTH_DATABASE_URL;
  if (!databaseUrl) {
    assert.ok(
      existsSync(join(BIN, "initdb")),
      `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN or TEST_PW_REAUTH_DATABASE_URL`,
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
    asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_pw_reauth_test"]);
    databaseUrl = `postgresql://postgres@/siwa_pw_reauth_test?host=${SOCK}&port=${PORT}`;
  }
  built = buildApp(
    {
      databaseUrl,
      authSecret: "synthetic-test-secret-at-least-32-characters",
      appOrigin: ORIGIN,
      host: "127.0.0.1",
      port: 3002,
      nodeEnv: "test",
      appEnv: "development" as const,
      secureCookies: true,
    },
    {
      mailer: async (mail) => {
        mails.push(mail);
      },
      captchaVerifier: async (token) => token === "valid-captcha",
    },
  );
  // This branch deliberately carries 0042 while a parallel task owns
  // 0041, and the runner refuses sequence gaps. Stage a copy with a
  // no-op 0041 placeholder to simulate the merged tree; the real 0041
  // must land (or this file renumber) before this branch can migrate
  // a real database.
  const migrationDir = mkdtempSync(
    join(process.env.TEST_TMP_ROOT ?? "/tmp", "siwa-pw-reauth-migrations-"),
  );
  const sourceDir = join(process.cwd(), "migrations");
  const files = readdirSync(sourceDir).filter((file) => file.endsWith(".sql"));
  for (const file of files) copyFileSync(join(sourceDir, file), join(migrationDir, file));
  if (!files.some((file) => file.startsWith("0041_"))) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(migrationDir, "0041_parallel_placeholder.sql"), "SELECT 1;\n");
  }
  const applied = await runMigrations(built.pool, migrationDir);
  rmSync(migrationDir, { recursive: true, force: true });
  assert.ok(
    applied.applied.includes("0042_sudo_mode_user_trash.sql") ||
      applied.alreadyApplied.includes("0042_sudo_mode_user_trash.sql"),
    "migration 0042 applied",
  );

  // Synthetic admin fixture: sign up, verify mailbox, grant admin role.
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email: ADMIN_EMAIL, password: PW, name: "Password Admin" },
  });
  assert.equal(r.status, 200);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === ADMIN_EMAIL);
  assert.ok(mail);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", { body: { email: ADMIN_EMAIL, password: PW } });
  assert.equal(r.status, 200);
  adminCookie = r.cookies;
  r = await req("GET", "/api/me", { cookie: adminCookie, origin: null });
  adminId = r.json.user!.id;
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin') ON CONFLICT DO NOTHING`,
    [adminId],
  );

  // Second admin through the real create route (fresh grant, as always
  // for admin creation).
  r = await createTeamUser(
    { name: "Second Admin", role: "admin", email: ADMIN2_EMAIL },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201, `create admin2: ${JSON.stringify(r.json)}`);
  admin2Id = (r.json.user as { id: string }).id;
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

async function sessionIdOf(userId: string): Promise<string> {
  const row = await built.pool.query<{ id: string }>(
    `SELECT id FROM session WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  assert.ok(row.rows[0]);
  return row.rows[0].id;
}

test("retired sudo/Google/passkey endpoints 404; legacy sudo row authorizes nothing", async () => {
  for (const [method, url, body] of [
    ["GET", "/api/admin/sudo/status", undefined],
    ["POST", "/api/admin/sudo/open", { scope: "user-management", password: PW }],
    ["POST", "/api/admin/sudo/close", {}],
    ["POST", "/api/reauth/google/start", { purpose: "admin", action: "create_user" }],
    ["POST", "/api/reauth/google/complete", { challenge: "x".repeat(40) }],
    ["GET", "/api/me/passkeys", undefined],
    ["POST", "/api/me/passkeys/register/options", {}],
    ["POST", "/api/reauth/passkey/start", { purpose: "admin", action: "create_user" }],
    ["POST", "/api/reauth/passkey/complete", { challengeId: "x", response: {} }],
  ] as const) {
    const r = await req(method, url, {
      cookie: adminCookie,
      ...(body === undefined ? { origin: null } : { body }),
    });
    assert.equal(r.status, 404, `${method} ${url} retired`);
  }
  // open_sudo is no longer a mintable action, and a providerId on an
  // admin grant is refused at mint time.
  await clearRateLimits();
  let r = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: PW, purpose: "admin", action: "open_sudo" },
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: PW, purpose: "admin", action: "create_user", providerId: "google" },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "provider_not_allowed_for_purpose");

  // Even a manually planted open legacy sudo row substitutes for
  // nothing: creating staff without a grant still refuses.
  const sessionId = await sessionIdOf(adminId);
  await built.pool.query(
    `INSERT INTO sudo_sessions (user_id, session_id, scope, auth_method, expires_at)
     VALUES ($1, $2, 'user-management', 'password', now() + interval '10 minutes')
     ON CONFLICT DO NOTHING`,
    [adminId, sessionId],
  );
  r = await createTeamUser({ name: "No Grant", role: "staff", username: `nogrant${SUFFIX}` });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");
  await built.pool.query(`DELETE FROM sudo_sessions WHERE user_id = $1`, [adminId]);
});

test("grants are session-bound, provider-free, single-use and action-bound", async () => {
  // Mint in the admin session, try to spend from a second session.
  const grant = await mintGrant("create_user");
  const second = await req("POST", "/api/auth/sign-in/email", {
    body: { email: ADMIN_EMAIL, password: PW },
  });
  assert.equal(second.status, 200);
  let r = await req("POST", "/api/admin/users", {
    cookie: second.cookies,
    body: {
      name: "Cross Session",
      role: "staff",
      username: `xsession${SUFFIX}`,
      password: TEAM_PW,
      mustChangePassword: false,
    },
    headers: { "x-reauth-grant": grant },
  });
  assert.equal(r.status, 403, "grant cannot move to another session");
  // The same grant still spends in its own session, exactly once.
  r = await createTeamUser(
    { name: "Bound Staff", role: "staff", username: `bound${SUFFIX}` },
    { grant },
  );
  assert.equal(r.status, 201, `bound create: ${JSON.stringify(r.json)}`);
  const boundStaffId = (r.json.user as { id: string }).id;
  r = await createTeamUser(
    { name: "Replay Staff", role: "staff", username: `replay${SUFFIX}` },
    { grant },
  );
  assert.equal(r.status, 403, "grant is single-use");

  // A legacy provider-bound grant row can never authorize, even with
  // the right action/subject/session.
  const sessionId = await sessionIdOf(adminId);
  const rawProviderGrant = `provider-grant-${SUFFIX}-0123456789abcdef`;
  await built.pool
    .query(
      `INSERT INTO reauth_grants
       (user_id, token_hash, purpose, provider_id, action, subject_id, session_id, expires_at)
     VALUES ($1, $2, 'admin', 'google', 'disable_user', $3, $4, now() + interval '2 minutes')`,
      [adminId, hashToken(rawProviderGrant), boundStaffId, sessionId],
    )
    .catch(async () => {
      // The 0044 constraint itself refuses the row: equally fail-closed.
    });
  r = await req("POST", `/api/admin/users/${boundStaffId}/disable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": rawProviderGrant },
  });
  assert.equal(r.status, 403, "provider grant never authorizes");

  // A grant bound to one subject cannot disable another.
  const wrongSubject = await mintGrant("disable_user", admin2Id);
  r = await req("POST", `/api/admin/users/${boundStaffId}/disable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": wrongSubject },
  });
  assert.equal(r.status, 403);
  // Clean up the bound staff account through the real trash path.
  r = await req("DELETE", `/api/admin/users/${boundStaffId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", boundStaffId) },
  });
  assert.equal(r.status, 200);
  r = await req("DELETE", `/api/admin/users/${boundStaffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `bound${SUFFIX}` },
    headers: { "x-reauth-grant": await mintGrant("permanent_delete_user", boundStaffId) },
  });
  assert.equal(r.status, 200);
});

async function makeVerifiedUser(
  email: string,
  role: string | null,
): Promise<{ id: string; cookie: string }> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(r.status, 200);
  const cookie = r.cookies;
  const row = await built.pool.query<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, [
    email,
  ]);
  const id = row.rows[0]!.id;
  if (role) {
    await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [id, role]);
  }
  return { id, cookie };
}

test("set-password: Google-only admin sets internal password, then signs in and reauths with it", async () => {
  const email = `google-admin-${SUFFIX}@siwa.test`;
  const { id, cookie } = await makeVerifiedUser(email, "admin");
  // Second session that must die on set-password.
  const other = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(other.status, 200);
  // Simulate Google-only: linked Google account, no credential row.
  await built.pool.query(
    `INSERT INTO account (id, account_id, provider_id, user_id)
     VALUES ($1, $2, 'google', $3)`,
    [`google-setpw-${SUFFIX}`, `google-setpw-subject-${SUFFIX}`, id],
  );
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    id,
  ]);
  // Unused legacy proofs that set-password must delete.
  const sessionId = await sessionIdOf(id);
  await built.pool.query(
    `INSERT INTO reauth_grants (user_id, token_hash, purpose, session_id, expires_at)
     VALUES ($1, $2, 'sensitive', $3, now() + interval '5 minutes')`,
    [id, hashToken(`setpw-grant-${SUFFIX}`), sessionId],
  );
  await built.pool.query(
    `INSERT INTO google_reauth_challenges
       (user_id, token_hash, purpose, provider_id, session_id_at_start, expires_at)
     VALUES ($1, $2, 'admin', 'google', $3, now() + interval '5 minutes')`,
    [id, hashToken(`setpw-google-${SUFFIX}`), sessionId],
  );
  await built.pool.query(
    `INSERT INTO passkey_stepup_challenges
       (user_id, session_id, purpose, action, subject_id, challenge, expires_at)
     VALUES ($1, $2, 'admin', 'delete_user', $1, 'challenge', now() + interval '2 minutes')`,
    [id, sessionId],
  );

  await clearRateLimits();
  let r = await req("POST", "/api/me/set-password", {
    cookie,
    body: { password: "short" },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "password_too_short");
  r = await req("POST", "/api/me/set-password", {
    cookie,
    body: { password: "Internal-Password-123!", confirmPassword: "Different-Password-123!" },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "password_confirmation_mismatch");

  r = await req("POST", "/api/me/set-password", {
    cookie,
    body: { password: "Internal-Password-123!" },
  });
  assert.equal(r.status, 200, `set-password: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.ok, true);
  assert.ok((r.json.revokedOtherSessions as number) >= 1);

  const credential = await built.pool.query<{ account_id: string; password: string }>(
    `SELECT account_id, password FROM account WHERE user_id = $1 AND provider_id = 'credential'`,
    [id],
  );
  assert.equal(credential.rowCount, 1);
  assert.equal(credential.rows[0]!.account_id, id);
  assert.notEqual(credential.rows[0]!.password, "Internal-Password-123!");
  const teamCredential = await built.pool.query(
    `SELECT 1 FROM team_credentials WHERE user_id = $1`,
    [id],
  );
  assert.equal(teamCredential.rowCount, 0, "no team_credentials row created");
  for (const table of ["reauth_grants", "google_reauth_challenges", "passkey_stepup_challenges"]) {
    const left = await built.pool.query(
      `SELECT 1 FROM ${table} WHERE user_id = $1 AND used_at IS NULL`,
      [id],
    );
    assert.equal(left.rowCount, 0, `${table} unused proofs deleted`);
  }
  const auditRows = await built.pool.query<{ detail: Record<string, unknown> }>(
    `SELECT detail FROM audit_events WHERE actor_id = $1 AND action = 'auth.password_set'`,
    [id],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.ok(!JSON.stringify(auditRows.rows[0]!.detail).includes("Internal-Password"));

  // Other session dead, current session alive, second set refused.
  r = await req("GET", "/api/me", { cookie: other.cookies, origin: null });
  assert.equal(r.json.user, null);
  r = await req("GET", "/api/me", { cookie, origin: null });
  assert.equal(r.json.user?.id, id);
  await clearRateLimits();
  r = await req("POST", "/api/me/set-password", {
    cookie,
    body: { password: "Another-Password-123!" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "password_already_set");

  // Email sign-in and reauth both use the new internal password.
  r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.notEqual(r.status, 200, "old password no longer signs in");
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email, password: "Internal-Password-123!" },
  });
  assert.equal(r.status, 200);
  const freshCookie = r.cookies;
  await clearRateLimits();
  r = await req("POST", "/api/reauth", {
    cookie: freshCookie,
    body: { password: "Internal-Password-123!", purpose: "admin", action: "create_user" },
  });
  assert.equal(r.status, 200, "reauth mints with the internal password");
  assert.ok(r.json.grant);

  // Credential unlink is refused for an admin; the password stays.
  r = await req("POST", "/api/auth/unlink-account", {
    cookie: freshCookie,
    body: { providerId: "credential" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "credential_unlink_forbidden");
  const stillThere = await built.pool.query(
    `SELECT 1 FROM account WHERE user_id = $1 AND provider_id = 'credential' AND password IS NOT NULL`,
    [id],
  );
  assert.equal(stillThere.rowCount, 1);
});

test("set-password guards: staff allowed, viewer/guest/unverified/stale refused", async () => {
  // Staff without a password may set one.
  const staff = await makeVerifiedUser(`google-staff-${SUFFIX}@siwa.test`, "staff");
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    staff.id,
  ]);
  await clearRateLimits();
  let r = await req("POST", "/api/me/set-password", {
    cookie: staff.cookie,
    body: { newPassword: "Staff-Internal-123!" },
  });
  assert.equal(r.status, 200, `staff set-password: ${JSON.stringify(r.json)}`);

  // Viewer and guest may not.
  const viewer = await makeVerifiedUser(`google-viewer-${SUFFIX}@siwa.test`, "viewer");
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    viewer.id,
  ]);
  r = await req("POST", "/api/me/set-password", {
    cookie: viewer.cookie,
    body: { password: "Viewer-Internal-123!" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "staff_required");
  const guest = await makeVerifiedUser(`google-guest-${SUFFIX}@siwa.test`, null);
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    guest.id,
  ]);
  r = await req("POST", "/api/me/set-password", {
    cookie: guest.cookie,
    body: { password: "Guest-Internal-123!" },
  });
  assert.equal(r.status, 403);

  // Unverified staff email is refused.
  const unverifiedEmail = `unverified-staff-${SUFFIX}@siwa.test`;
  r = await req("POST", "/api/auth/sign-up/email", {
    body: { email: unverifiedEmail, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200);
  const unverifiedSignupCookie = r.cookies;
  const unverifiedRow = await built.pool.query<{ id: string }>(
    `SELECT id FROM "user" WHERE email = $1`,
    [unverifiedEmail],
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [
    unverifiedRow.rows[0]!.id,
  ]);
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    unverifiedRow.rows[0]!.id,
  ]);
  // The sign-up session is still live; set-password must refuse it
  // for the unverified mailbox before anything else.
  const unverifiedCookie = unverifiedSignupCookie;
  assert.ok(unverifiedCookie, "sign-up session cookie present");
  await clearRateLimits();
  r = await req("POST", "/api/me/set-password", {
    cookie: unverifiedCookie,
    body: { password: "Unverified-Internal-123!" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "email_unverified");

  // Stale session: verified staff, session older than five minutes.
  const stale = await makeVerifiedUser(`stale-staff-${SUFFIX}@siwa.test`, "staff");
  await built.pool.query(`DELETE FROM account WHERE user_id = $1 AND provider_id = 'credential'`, [
    stale.id,
  ]);
  await built.pool.query(
    `UPDATE session SET created_at = now() - interval '10 minutes' WHERE user_id = $1`,
    [stale.id],
  );
  await clearRateLimits();
  r = await req("POST", "/api/me/set-password", {
    cookie: stale.cookie,
    body: { password: "Stale-Internal-123!" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "session_not_fresh");
});

test("every user-management operation needs its own bound grant", async () => {
  let r = await createTeamUser({ name: "Desk Staff", role: "staff", username: `desk${SUFFIX}` });
  assert.equal(r.status, 403, "create staff without grant refused");
  r = await createTeamUser(
    { name: "Desk Staff", role: "staff", username: `desk${SUFFIX}` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201, `create staff: ${JSON.stringify(r.json)}`);
  staffId = (r.json.user as { id: string }).id;

  r = await createTeamUser(
    { name: "Viewer One", role: "viewer", username: `view${SUFFIX}` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201);
  viewerId = (r.json.user as { id: string }).id;

  r = await createTeamUser({
    name: "Sneaky Admin",
    role: "admin",
    email: `sneaky-${SUFFIX}@siwa.test`,
  });
  assert.equal(r.status, 403, "create admin without grant refused");

  r = await req("POST", `/api/admin/users/${staffId}/disable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 403);
  r = await req("POST", `/api/admin/users/${staffId}/disable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("disable_user", staffId) },
  });
  assert.equal(r.status, 200);
  r = await req("POST", `/api/admin/users/${staffId}/enable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("enable_user", staffId) },
  });
  assert.equal(r.status, 200);

  r = await req("POST", `/api/admin/users/${staffId}/reset-password`, {
    cookie: adminCookie,
    body: { password: "Reset-Password-123!", mustChangePassword: false },
  });
  assert.equal(r.status, 403);
  r = await req("POST", `/api/admin/users/${staffId}/reset-password`, {
    cookie: adminCookie,
    body: { password: "Reset-Password-123!", mustChangePassword: false },
    headers: { "x-reauth-grant": await mintGrant("reset_password", staffId) },
  });
  assert.equal(r.status, 200);

  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: viewerId, role: "viewer" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: viewerId, role: "viewer" },
    headers: { "x-reauth-grant": await mintGrant("revoke_role", viewerId) },
  });
  assert.equal(r.status, 200);
  // Restore the viewer role for the trash tests below.
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'viewer') ON CONFLICT DO NOTHING`,
    [viewerId],
  );
});

test("admin invitation create/resend need a create_user grant; bulk skips admin", async () => {
  const email = `invited-admin-${SUFFIX}@siwa.test`;
  let r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email, role: "admin" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email, role: "admin" },
    headers: { "x-reauth-grant": await mintGrant("create_user") },
  });
  assert.equal(r.status, 201, `admin invitation: ${JSON.stringify(r.json)}`);
  const invitationId = r.json.id as string;
  const tokenBefore = await built.pool.query<{ token_hash: string }>(
    `SELECT token_hash FROM invitations WHERE id = $1`,
    [invitationId],
  );

  r = await req("POST", `/api/admin/invitations/${invitationId}/resend`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403, "admin invitation resend without grant refused");

  await clearRateLimits();
  r = await req("POST", "/api/admin/invitations/resend-pending", {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200);
  assert.ok(((r.json.skippedAdmin as number) ?? 0) >= 1, "bulk skips admin invitations");
  const tokenAfterBulk = await built.pool.query<{ token_hash: string }>(
    `SELECT token_hash FROM invitations WHERE id = $1`,
    [invitationId],
  );
  assert.equal(tokenAfterBulk.rows[0]!.token_hash, tokenBefore.rows[0]!.token_hash);

  r = await req("POST", `/api/admin/invitations/${invitationId}/resend`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("create_user") },
  });
  assert.equal(r.status, 200, `admin invitation resend: ${JSON.stringify(r.json)}`);
  const tokenAfterResend = await built.pool.query<{ token_hash: string }>(
    `SELECT token_hash FROM invitations WHERE id = $1`,
    [invitationId],
  );
  assert.notEqual(tokenAfterResend.rows[0]!.token_hash, tokenBefore.rows[0]!.token_hash);
  // Leave no pending admin invitation behind.
  await built.pool.query(`UPDATE invitations SET status = 'revoked' WHERE id = $1`, [invitationId]);
});

test("trash: soft delete hides, blocks login and identifier reuse, restores", async () => {
  let r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 200);
  const staffCookie = r.cookies;

  r = await req("DELETE", `/api/admin/users/${staffId}`, { cookie: adminCookie });
  assert.equal(r.status, 403, "trash without grant refused");
  r = await req("DELETE", `/api/admin/users/${staffId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", staffId) },
  });
  assert.equal(r.status, 200, `trash staff: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.trashed, true);
  assert.ok(r.json.deletedAt && r.json.purgeAfter);
  const windowMs =
    new Date(r.json.purgeAfter as string).getTime() -
    new Date(r.json.deletedAt as string).getTime();
  assert.ok(Math.abs(windowMs - 30 * 24 * 3600 * 1000) < 5000, "30-day retention window");

  r = await req("GET", "/api/admin/users?limit=100", { cookie: adminCookie, origin: null });
  assert.ok(!r.json.items!.some((item) => item.id === staffId), "hidden from users list");
  r = await req("GET", "/api/admin/team-profiles", { cookie: adminCookie, origin: null });
  assert.ok(!r.json.items!.some((item) => item.id === staffId), "hidden from team profiles");
  r = await req("GET", "/api/admin/users/trash", { cookie: adminCookie, origin: null });
  const trashRow = r.json.items!.find((item) => item.id === staffId);
  assert.ok(trashRow, "visible in trash");
  assert.equal(trashRow.account_status, "trashed");
  assert.equal(trashRow.confirmation_identifier, `desk${SUFFIX}`);
  assert.equal(trashRow.deleted_by, adminId);

  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.equal(r.json.user, null);
  r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "account_disabled");

  r = await createTeamUser(
    { name: "Desk Clone", role: "staff", username: `desk${SUFFIX}` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "identifier_in_trash");

  r = await req("POST", `/api/admin/users/${staffId}/enable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_in_trash");
  r = await req("DELETE", `/api/admin/users/${staffId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_already_in_trash");

  r = await req("POST", `/api/admin/users/${staffId}/restore`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 403, "restore without grant refused");
  r = await req("POST", `/api/admin/users/${staffId}/restore`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("restore_user", staffId) },
  });
  assert.equal(r.status, 200, `restore: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.restored, true);
  assert.equal(r.json.accountStatus, "active");
  r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 200, "restored account signs in fresh");

  const auditRows = await built.pool.query<{ action: string; detail: { authorization?: string } }>(
    `SELECT action, detail FROM audit_events WHERE subject_id = $1 ORDER BY id`,
    [staffId],
  );
  const actions = auditRows.rows.map((row) => row.action);
  assert.ok(actions.includes("admin.delete_user"));
  assert.ok(actions.includes("admin.restore_user"));
  assert.ok(
    auditRows.rows.some(
      (row) => row.action === "admin.delete_user" && row.detail.authorization === "reauth",
    ),
  );
});

test("restore returns the exact pre-trash disabled state", async () => {
  let r = await req("POST", `/api/admin/users/${viewerId}/disable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("disable_user", viewerId) },
  });
  assert.equal(r.status, 200);
  r = await req("DELETE", `/api/admin/users/${viewerId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", viewerId) },
  });
  assert.equal(r.status, 200);
  r = await req("POST", `/api/admin/users/${viewerId}/restore`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("restore_user", viewerId) },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.accountStatus, "disabled", "restore does not silently enable");
  r = await teamSignIn(`view${SUFFIX}`);
  assert.equal(r.status, 403);
  r = await req("POST", `/api/admin/users/${viewerId}/enable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("enable_user", viewerId) },
  });
  assert.equal(r.status, 200);
});

test("permanent delete: trash only, typed confirmation, fresh grant always", async () => {
  let r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `desk${SUFFIX}` },
    headers: { "x-reauth-grant": await mintGrant("permanent_delete_user", staffId) },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "permanent_delete_requires_trash");

  r = await req("DELETE", `/api/admin/users/${staffId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", staffId) },
  });
  assert.equal(r.status, 200);

  const grant = await mintGrant("permanent_delete_user", staffId);
  r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: "wrong-identifier" },
    headers: { "x-reauth-grant": grant },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_confirmation");

  r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `desk${SUFFIX}` },
  });
  assert.equal(r.status, 403, "permanent delete without grant refused");
  assert.equal(r.json.error, "admin_reauth_required");

  r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `Desk${SUFFIX}` },
    headers: { "x-reauth-grant": grant },
  });
  assert.equal(r.status, 200, `permanent delete: ${JSON.stringify(r.json)}`);
  const gone = await built.pool.query(`SELECT id FROM "user" WHERE id = $1`, [staffId]);
  assert.equal(gone.rowCount, 0);
  const auditRows = await built.pool.query(
    `SELECT 1 FROM audit_events WHERE subject_id = $1 AND action = 'admin.permanent_delete_user'`,
    [staffId],
  );
  assert.equal(auditRows.rowCount, 1);

  r = await createTeamUser(
    { name: "Desk Again", role: "staff", username: `desk${SUFFIX}` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201, "username reusable after permanent delete");
  staffId = (r.json.user as { id: string }).id;
});

test("admin targets need delete_admin_user; self and last-admin protected", async () => {
  let r = await teamSignIn(ADMIN2_EMAIL);
  assert.equal(r.status, 200);
  const admin2Cookie = r.cookies;

  r = await req("POST", `/api/admin/users/${admin2Id}/disable`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403, "disable admin without grant refused");
  r = await req("DELETE", `/api/admin/users/${admin2Id}`, { cookie: adminCookie });
  assert.equal(r.status, 403, "trash admin without grant refused");
  r = await req("DELETE", `/api/admin/users/${admin2Id}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", admin2Id) },
  });
  assert.equal(r.status, 403, "non-admin delete grant cannot trash an admin");
  assert.equal(r.json.error, "admin_reauth_required");
  r = await req("DELETE", `/api/admin/users/${adminId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "cannot_delete_self");

  r = await req("DELETE", `/api/admin/users/${admin2Id}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_admin_user", admin2Id) },
  });
  assert.equal(r.status, 200, `trash admin2: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.trashed, true);

  r = await req("GET", "/api/me", { cookie: admin2Cookie, origin: null });
  assert.equal(r.json.user, null, "trashed admin session is dead");
  r = await teamSignIn(ADMIN2_EMAIL);
  assert.equal(r.status, 403, "trashed admin cannot sign in");

  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email: ADMIN2_EMAIL, role: "staff" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_in_trash");

  r = await req("POST", `/api/admin/users/${admin2Id}/restore`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403, "restore admin without grant refused");
  r = await req("POST", `/api/admin/users/${admin2Id}/restore`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("restore_user", admin2Id) },
  });
  assert.equal(r.status, 200, `restore admin2: ${JSON.stringify(r.json)}`);
  r = await teamSignIn(ADMIN2_EMAIL);
  assert.equal(r.status, 200, "restored admin signs in again");
});

test("revoke-sessions is bound; role revocation deletes unused proofs", async () => {
  let r = await createTeamUser(
    { name: "Third Admin", role: "admin", email: `pw-admin3-${SUFFIX}@siwa.test` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201);
  const admin3Id = (r.json.user as { id: string }).id;
  r = await teamSignIn(`pw-admin3-${SUFFIX}@siwa.test`);
  assert.equal(r.status, 200);
  const admin3Cookie = r.cookies;

  // A generic unbound admin grant no longer spends here.
  await clearRateLimits();
  const generic = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: PW, purpose: "admin" },
  });
  assert.equal(generic.status, 200);
  r = await req("POST", `/api/admin/users/${admin3Id}/revoke-sessions`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": generic.json.grant as string },
  });
  assert.equal(r.status, 403, "generic grant refused for revoke-sessions");
  r = await req("POST", `/api/admin/users/${admin3Id}/revoke-sessions`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("revoke_sessions", admin3Id) },
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/me", { cookie: admin3Cookie, origin: null });
  assert.equal(r.json.user, null, "revoked session is dead");

  // Admin role revocation deletes the target's unused proofs.
  r = await teamSignIn(`pw-admin3-${SUFFIX}@siwa.test`);
  assert.equal(r.status, 200);
  const admin3Session = await sessionIdOf(admin3Id);
  await built.pool.query(
    `INSERT INTO reauth_grants (user_id, token_hash, purpose, session_id, expires_at)
     VALUES ($1, $2, 'admin', $3, now() + interval '2 minutes')`,
    [admin3Id, hashToken(`admin3-grant-${SUFFIX}`), admin3Session],
  );
  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: admin3Id, role: "admin" },
    headers: { "x-reauth-grant": await mintGrant("revoke_role", admin3Id) },
  });
  assert.equal(r.status, 200);
  const left = await built.pool.query(
    `SELECT 1 FROM reauth_grants WHERE user_id = $1 AND used_at IS NULL`,
    [admin3Id],
  );
  assert.equal(left.rowCount, 0, "unused proofs deleted on admin role loss");
});

test("last enabled admin is protected across revoke/disable/trash", async () => {
  // Other admins created above (Google-only, third) would defeat the
  // last-admin setup; remove their admin roles directly as fixtures.
  await built.pool.query(
    `DELETE FROM user_roles WHERE role = 'admin' AND user_id NOT IN ($1, $2)`,
    [adminId, admin2Id],
  );
  let r = await req("DELETE", `/api/admin/users/${admin2Id}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_admin_user", admin2Id) },
  });
  assert.equal(r.status, 200);

  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: adminId, role: "admin" },
    headers: { "x-reauth-grant": await mintGrant("revoke_role", adminId) },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "last_admin_protected");

  r = await req("POST", `/api/admin/users/${adminId}/disable`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("disable_user", adminId) },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "cannot_disable_self");

  r = await req("DELETE", `/api/admin/users/${admin2Id}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: ADMIN2_EMAIL },
    headers: { "x-reauth-grant": await mintGrant("permanent_delete_user", admin2Id) },
  });
  assert.equal(r.status, 200, `permanent delete admin2: ${JSON.stringify(r.json)}`);
  const gone = await built.pool.query(`SELECT id FROM "user" WHERE id = $1`, [admin2Id]);
  assert.equal(gone.rowCount, 0);
});

test("purge removes only expired trash, bounded and audited", async () => {
  const expiredId = `purge-expired-${SUFFIX}`;
  const freshId = `purge-fresh-${SUFFIX}`;
  await built.pool.query(
    `INSERT INTO "user" (id, name, email, email_verified, disabled_at, deleted_at, purge_after)
     VALUES ($1, 'Expired Trash', $2, true, now() - interval '31 days',
             now() - interval '31 days', now() - interval '1 day'),
            ($3, 'Fresh Trash', $4, true, now(), now(), now() + interval '29 days')`,
    [expiredId, `expired-${SUFFIX}@siwa.test`, freshId, `fresh-${SUFFIX}@siwa.test`],
  );
  let r = await req("GET", "/api/admin/users/trash", { cookie: adminCookie, origin: null });
  assert.equal(r.status, 200);
  assert.ok(!r.json.items!.some((item) => item.id === expiredId), "expired purged");
  assert.ok(
    r.json.items!.some((item) => item.id === freshId),
    "in-window trash kept",
  );
  const auditRows = await built.pool.query<{ detail: { trigger?: string } }>(
    `SELECT detail FROM audit_events WHERE subject_id = $1 AND action = 'admin.user_purged'`,
    [expiredId],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.equal(auditRows.rows[0]!.detail.trigger, "opportunistic");

  await built.pool.query(
    `UPDATE "user" SET deleted_at = now() - interval '31 days',
            purge_after = now() - interval '1 hour' WHERE id = $1`,
    [freshId],
  );
  r = await req("POST", `/api/admin/users/${freshId}/restore`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("restore_user", freshId) },
  });
  assert.equal(r.status, 410);
  assert.equal(r.json.error, "trash_expired");
  const result = await purgeExpiredTrashedUsers(built.pool, {
    actorId: "maintenance-worker",
    trigger: "maintenance",
  });
  assert.equal(result.purged, 1);
  const gone = await built.pool.query(`SELECT id FROM "user" WHERE id = $1`, [freshId]);
  assert.equal(gone.rowCount, 0);
});

test("password change deletes unused proofs; logout closes legacy sudo", async () => {
  const grant = await mintGrant("create_user");
  let r = await req("POST", "/api/me/change-password", {
    cookie: adminCookie,
    body: { currentPassword: PW, newPassword: "Changed-Password-123!" },
  });
  assert.equal(r.status, 200, `change-password: ${JSON.stringify(r.json)}`);
  r = await createTeamUser(
    { name: "Stale Grant", role: "staff", username: `stalegrant${SUFFIX}` },
    { grant },
  );
  assert.equal(r.status, 403, "grant minted under the old password is deleted");
  const left = await built.pool.query(
    `SELECT 1 FROM reauth_grants WHERE user_id = $1 AND used_at IS NULL`,
    [adminId],
  );
  assert.equal(left.rowCount, 0);
  r = await req("POST", "/api/me/change-password", {
    cookie: adminCookie,
    body: { currentPassword: "Changed-Password-123!", newPassword: PW },
  });
  assert.equal(r.status, 200);

  // A planted legacy sudo row closes (audited) on logout.
  const sessionId = await sessionIdOf(adminId);
  await built.pool.query(
    `INSERT INTO sudo_sessions (user_id, session_id, scope, auth_method, expires_at)
     VALUES ($1, $2, 'user-management', 'password', now() + interval '10 minutes')
     ON CONFLICT DO NOTHING`,
    [adminId, sessionId],
  );
  r = await req("POST", "/api/auth/sign-out", { cookie: adminCookie, body: {} });
  assert.equal(r.status, 200);
  const auditRows = await built.pool.query(
    `SELECT 1 FROM audit_events WHERE actor_id = $1 AND action = 'sudo.closed'
      AND detail->>'reason' = 'logout'`,
    [adminId],
  );
  assert.ok((auditRows.rowCount ?? 0) >= 1, "logout closed legacy sudo with audit");
  const open = await built.pool.query(
    `SELECT 1 FROM sudo_sessions WHERE user_id = $1 AND closed_at IS NULL`,
    [adminId],
  );
  assert.equal(open.rowCount, 0);
});
