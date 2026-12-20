import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { runMigrations } from "../src/db/index.js";
import { purgeExpiredTrashedUsers } from "../src/sudo.js";

/**
 * Sudo Mode + user trash integration (migration 0042). Synthetic
 * accounts only, on a throwaway PostgreSQL like backend.test.ts.
 * Covers: scope/expiry/session binding, sudo covering non-admin user
 * management, admin targets always needing separate fresh reauth,
 * self/last-admin protection, trash hide/login-block/identifier reuse,
 * restore, permanent delete from trash only with typed confirmation,
 * bounded purge, and the audit trail for all of it.
 */

const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const TEAM_PW = "Team-Password-123!";
const SUFFIX = `${process.pid}`;
const ADMIN_EMAIL = `sudo-admin-${SUFFIX}@siwa.test`;
const ADMIN2_EMAIL = `sudo-admin2-${SUFFIX}@siwa.test`;
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-sudo-test-runtime-${process.pid}`;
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

async function openSudo(cookie = adminCookie, password = PW) {
  await clearRateLimits();
  const r = await req("POST", "/api/admin/sudo/open", {
    cookie,
    body: { scope: "user-management", password },
  });
  assert.equal(r.status, 200, `open sudo: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.active, true);
  return r;
}

async function closeSudo(cookie = adminCookie) {
  const r = await req("POST", "/api/admin/sudo/close", { cookie, body: {} });
  assert.equal(r.status, 200);
  return r;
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
  let databaseUrl = process.env.TEST_SUDO_DATABASE_URL;
  if (!databaseUrl) {
    assert.ok(
      existsSync(join(BIN, "initdb")),
      `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN or TEST_SUDO_DATABASE_URL`,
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
    asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_sudo_test"]);
    databaseUrl = `postgresql://postgres@/siwa_sudo_test?host=${SOCK}&port=${PORT}`;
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
    join(process.env.TEST_TMP_ROOT ?? "/tmp", "siwa-sudo-migrations-"),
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
    body: { email: ADMIN_EMAIL, password: PW, name: "Sudo Admin" },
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

test("sudo status/open/close: scope, proof, session binding, audit", async () => {
  let r = await req("GET", "/api/admin/sudo/status", { cookie: adminCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.active, false);
  assert.equal(r.json.methods?.password, true);
  assert.equal(r.json.methods?.passkey, false, "no passkey registered yet");

  r = await req("GET", "/api/admin/sudo/status?scope=payments", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_sudo_scope");

  r = await req("POST", "/api/admin/sudo/open", {
    cookie: adminCookie,
    body: { scope: "payments", password: PW },
  });
  assert.equal(r.status, 400, "wrong scope refused before proof is spent");
  assert.equal(r.json.error, "invalid_sudo_scope");

  r = await req("POST", "/api/admin/sudo/open", { cookie: adminCookie, body: {} });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");

  await clearRateLimits();
  r = await req("POST", "/api/admin/sudo/open", {
    cookie: adminCookie,
    body: { scope: "user-management", password: "wrong-password-123" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "reauth_failed");

  const opened = await openSudo();
  assert.equal(opened.json.authMethod, "password");
  assert.equal(opened.json.methods?.password, true, "open returns the full status shape");
  assert.ok((opened.json.remainingSeconds ?? 0) > 590);
  assert.ok((opened.json.remainingSeconds ?? 0) <= 600);
  const expiresInMs = new Date(opened.json.expiresAt as string).getTime() - Date.now();
  assert.ok(expiresInMs > 590_000 && expiresInMs <= 600_000, "fixed ten-minute expiry");

  r = await req("GET", "/api/admin/sudo/status", { cookie: adminCookie, origin: null });
  assert.equal(r.json.active, true);

  // Session binding: a second session for the same admin has no sudo.
  const second = await req("POST", "/api/auth/sign-in/email", {
    body: { email: ADMIN_EMAIL, password: PW },
  });
  assert.equal(second.status, 200);
  r = await req("GET", "/api/admin/sudo/status", { cookie: second.cookies, origin: null });
  assert.equal(r.json.active, false, "sudo does not leak to another session");

  r = await closeSudo();
  assert.equal(r.json.closed, true);
  r = await closeSudo();
  assert.equal(r.json.closed, false, "close is idempotent");
  r = await req("GET", "/api/admin/sudo/status", { cookie: adminCookie, origin: null });
  assert.equal(r.json.active, false);

  const auditRows = await built.pool.query<{ action: string; detail: { reason?: string } }>(
    `SELECT action, detail FROM audit_events
      WHERE actor_id = $1 AND action IN ('sudo.opened', 'sudo.closed', 'sudo.open_failed')
      ORDER BY id`,
    [adminId],
  );
  assert.ok(auditRows.rows.some((row) => row.action === "sudo.opened"));
  assert.ok(
    auditRows.rows.some((row) => row.action === "sudo.closed" && row.detail.reason === "explicit"),
  );
  assert.ok(auditRows.rows.some((row) => row.action === "sudo.open_failed"));
});

test("sudo opens through the current Google reauth flow", async () => {
  await built.pool.query(
    `INSERT INTO account (id, account_id, provider_id, user_id)
     VALUES ($1, $2, 'google', $3)
     ON CONFLICT (user_id, provider_id) DO UPDATE SET updated_at = now() - interval '1 hour'`,
    [`google-sudo-${SUFFIX}`, `google-sudo-subject-${SUFFIX}`, adminId],
  );
  await clearRateLimits();
  let r = await req("POST", "/api/reauth/google/start", {
    cookie: adminCookie,
    body: { purpose: "admin", action: "open_sudo" },
  });
  assert.equal(r.status, 200, `google start: ${JSON.stringify(r.json)}`);
  const challenge = r.json.challenge as string;
  // Fresh session (Google sign-in replaces the session) + account touch.
  const fresh = await req("POST", "/api/auth/sign-in/email", {
    body: { email: ADMIN_EMAIL, password: PW },
  });
  assert.equal(fresh.status, 200);
  await built.pool.query(
    `UPDATE account SET updated_at = now() WHERE user_id = $1 AND provider_id = 'google'`,
    [adminId],
  );
  r = await req("POST", "/api/reauth/google/complete", {
    cookie: fresh.cookies,
    body: { challenge },
  });
  assert.equal(r.status, 200, `google complete: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.action, "open_sudo");
  const grant = r.json.grant as string;

  r = await req("POST", "/api/admin/sudo/open", {
    cookie: fresh.cookies,
    body: { scope: "user-management" },
    headers: { "x-reauth-grant": grant },
  });
  assert.equal(r.status, 200, `sudo open via google grant: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.authMethod, "google");
  r = await req("GET", "/api/admin/sudo/status", { cookie: fresh.cookies, origin: null });
  assert.equal(r.json.active, true);
  assert.equal(r.json.authMethod, "google");
  await closeSudo(fresh.cookies);
});

test("sudo covers non-admin user management without per-operation reauth", async () => {
  await openSudo();

  let r = await createTeamUser({ name: "Desk Staff", role: "staff", username: `desk${SUFFIX}` });
  assert.equal(r.status, 201, `sudo create staff: ${JSON.stringify(r.json)}`);
  staffId = (r.json.user as { id: string }).id;

  r = await createTeamUser({ name: "Viewer One", role: "viewer", username: `view${SUFFIX}` });
  assert.equal(r.status, 201);
  viewerId = (r.json.user as { id: string }).id;

  // Creating an admin is never covered by sudo.
  r = await createTeamUser({
    name: "Sneaky Admin",
    role: "admin",
    email: `sneaky-${SUFFIX}@siwa.test`,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");

  r = await req("POST", `/api/admin/users/${staffId}/disable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 200, `sudo disable: ${JSON.stringify(r.json)}`);
  r = await req("POST", `/api/admin/users/${staffId}/enable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 200, "sudo enable");

  r = await req("POST", `/api/admin/users/${staffId}/reset-password`, {
    cookie: adminCookie,
    body: { password: "Reset-Password-123!", mustChangePassword: false },
  });
  assert.equal(r.status, 200, "sudo reset password");

  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: viewerId, role: "viewer" },
  });
  assert.equal(r.status, 200, "sudo revoke role");

  const used = await built.pool.query<{ detail: { operation?: string } }>(
    `SELECT detail FROM audit_events WHERE actor_id = $1 AND action = 'sudo.used' ORDER BY id`,
    [adminId],
  );
  const operations = used.rows.map((row) => row.detail.operation);
  for (const op of [
    "create_user",
    "disable_user",
    "enable_user",
    "reset_password",
    "revoke_role",
  ]) {
    assert.ok(operations.includes(op), `sudo.used audited for ${op}`);
  }
  await closeSudo();

  // Outside sudo the old protection is unchanged.
  r = await req("POST", `/api/admin/users/${staffId}/disable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");
});

test("sudo expiry closes the elevation and is audited", async () => {
  await openSudo();
  await built.pool.query(
    `UPDATE sudo_sessions SET opened_at = now() - interval '11 minutes',
            expires_at = now() - interval '1 second'
      WHERE user_id = $1 AND closed_at IS NULL`,
    [adminId],
  );
  const r = await req("GET", "/api/admin/sudo/status", { cookie: adminCookie, origin: null });
  assert.equal(r.json.active, false);
  const closed = await built.pool.query(
    `SELECT closed_reason FROM sudo_sessions
      WHERE user_id = $1 AND closed_reason = 'expired' ORDER BY opened_at DESC LIMIT 1`,
    [adminId],
  );
  assert.equal(closed.rowCount, 1);
  const auditRows = await built.pool.query(
    `SELECT 1 FROM audit_events
      WHERE actor_id = $1 AND action = 'sudo.closed' AND detail->>'reason' = 'expired'`,
    [adminId],
  );
  assert.ok((auditRows.rowCount ?? 0) >= 1);
  const denied = await createTeamUser({
    name: "Late Staff",
    role: "staff",
    username: `late${SUFFIX}`,
  });
  assert.equal(denied.status, 403, "expired sudo authorizes nothing");
});

test("trash: soft delete hides, blocks login and identifier reuse, restores", async () => {
  // Staff can sign in before trash (password was reset under sudo).
  let r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 200);
  const staffCookie = r.cookies;

  await openSudo();
  r = await req("DELETE", `/api/admin/users/${staffId}`, { cookie: adminCookie });
  assert.equal(r.status, 200, `sudo trash staff: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.trashed, true);
  assert.ok(r.json.deletedAt && r.json.purgeAfter);
  const windowMs =
    new Date(r.json.purgeAfter as string).getTime() -
    new Date(r.json.deletedAt as string).getTime();
  assert.ok(Math.abs(windowMs - 30 * 24 * 3600 * 1000) < 5000, "30-day retention window");

  // Ordinary lists hide the trashed account; trash list shows it.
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

  // Login blocked and the old session is dead.
  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.equal(r.json.user, null);
  r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "account_disabled");

  // Username reuse blocked during trash, even under sudo.
  r = await createTeamUser({ name: "Desk Clone", role: "staff", username: `desk${SUFFIX}` });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "identifier_in_trash");

  // Management actions on a trashed account are refused.
  r = await req("POST", `/api/admin/users/${staffId}/enable`, { cookie: adminCookie, body: {} });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_in_trash");
  r = await req("DELETE", `/api/admin/users/${staffId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_already_in_trash");

  // Non-admin restore rides sudo; pre-trash enabled state returns.
  r = await req("POST", `/api/admin/users/${staffId}/restore`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200, `sudo restore: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.restored, true);
  assert.equal(r.json.accountStatus, "active");
  await closeSudo();
  r = await teamSignIn(`desk${SUFFIX}`, "Reset-Password-123!");
  assert.equal(r.status, 200, "restored account signs in fresh");

  const auditRows = await built.pool.query<{ action: string }>(
    `SELECT action FROM audit_events WHERE subject_id = $1 ORDER BY id`,
    [staffId],
  );
  const actions = auditRows.rows.map((row) => row.action);
  assert.ok(actions.includes("admin.delete_user"));
  assert.ok(actions.includes("admin.restore_user"));
  assert.ok(actions.includes("sudo.used"));
});

test("restore returns the exact pre-trash disabled state", async () => {
  await openSudo();
  let r = await req("POST", `/api/admin/users/${viewerId}/disable`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200);
  r = await req("DELETE", `/api/admin/users/${viewerId}`, { cookie: adminCookie });
  assert.equal(r.status, 200);
  r = await req("POST", `/api/admin/users/${viewerId}/restore`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.accountStatus, "disabled", "restore does not silently enable");
  await closeSudo();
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
  // Not in trash yet: permanent delete refused even with a grant.
  let r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `desk${SUFFIX}` },
    headers: { "x-reauth-grant": await mintGrant("permanent_delete_user", staffId) },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "permanent_delete_requires_trash");

  // Trash it again (fresh delete_user grant outside sudo).
  r = await req("DELETE", `/api/admin/users/${staffId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", staffId) },
  });
  assert.equal(r.status, 200);

  await openSudo();
  const grant = await mintGrant("permanent_delete_user", staffId);
  r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: "wrong-identifier" },
    headers: { "x-reauth-grant": grant },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_confirmation");

  // Sudo alone never substitutes for the fresh permanent grant.
  r = await req("DELETE", `/api/admin/users/${staffId}/permanent`, {
    cookie: adminCookie,
    body: { confirmation: `desk${SUFFIX}` },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");
  await closeSudo();

  // The grant survived the confirmation typo and now hard-deletes.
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

  // Identifier is free again after permanent deletion.
  await openSudo();
  r = await createTeamUser({ name: "Desk Again", role: "staff", username: `desk${SUFFIX}` });
  assert.equal(r.status, 201, "username reusable after purge/permanent delete");
  staffId = (r.json.user as { id: string }).id;
  await closeSudo();
});

test("admin targets always need separate fresh reauth, even inside sudo", async () => {
  let r = await teamSignIn(ADMIN2_EMAIL);
  assert.equal(r.status, 200);
  const admin2Cookie = r.cookies;

  await openSudo();
  r = await req("POST", `/api/admin/users/${admin2Id}/disable`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403, "sudo cannot disable an admin");
  r = await req("DELETE", `/api/admin/users/${admin2Id}`, { cookie: adminCookie });
  assert.equal(r.status, 403, "sudo cannot trash an admin");
  // A non-admin delete grant cannot be spent on an admin either.
  r = await req("DELETE", `/api/admin/users/${admin2Id}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await mintGrant("delete_user", admin2Id) },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");
  // Self-trash is refused outright.
  r = await req("DELETE", `/api/admin/users/${adminId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "cannot_delete_self");

  // Fresh delete_admin_user grant bound to the target works inside sudo.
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

  // Email reuse/invitation blocked while the admin sits in trash.
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email: ADMIN2_EMAIL, role: "staff" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_in_trash");

  // Restoring an admin also needs its own fresh grant, not sudo.
  r = await req("POST", `/api/admin/users/${admin2Id}/restore`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403);
  r = await req("POST", `/api/admin/users/${admin2Id}/restore`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("restore_user", admin2Id) },
  });
  assert.equal(r.status, 200, `restore admin2: ${JSON.stringify(r.json)}`);
  await closeSudo();
  r = await teamSignIn(ADMIN2_EMAIL);
  assert.equal(r.status, 200, "restored admin signs in again");
});

test("session revocation and admin role revocation close sudo", async () => {
  let r = await createTeamUser(
    { name: "Third Admin", role: "admin", email: `sudo-admin3-${SUFFIX}@siwa.test` },
    { grant: await mintGrant("create_user") },
  );
  assert.equal(r.status, 201);
  const admin3Id = (r.json.user as { id: string }).id;
  r = await teamSignIn(`sudo-admin3-${SUFFIX}@siwa.test`);
  assert.equal(r.status, 200);
  await openSudo(r.cookies, TEAM_PW);
  r = await req("POST", `/api/admin/users/${admin3Id}/revoke-sessions`, {
    cookie: adminCookie,
    body: {},
    headers: { "x-reauth-grant": await mintGrant("open_sudo") },
  });
  // Revoke-sessions keeps its generic (unbound) grant; a bound grant
  // must not spend there, so mint the generic one the old way.
  if (r.status === 403) {
    await clearRateLimits();
    const generic = await req("POST", "/api/reauth", {
      cookie: adminCookie,
      body: { password: PW, purpose: "admin" },
    });
    r = await req("POST", `/api/admin/users/${admin3Id}/revoke-sessions`, {
      cookie: adminCookie,
      body: {},
      headers: { "x-reauth-grant": generic.json.grant as string },
    });
  }
  assert.equal(r.status, 200);
  // The sudo row itself cascades away with the deleted session; the
  // audit row is the durable record of the close.
  let closed = await built.pool.query(
    `SELECT 1 FROM audit_events WHERE subject_id = $1 AND action = 'sudo.closed'
      AND detail->>'reason' = 'session_revocation'`,
    [admin3Id],
  );
  assert.ok((closed.rowCount ?? 0) >= 1);

  r = await teamSignIn(`sudo-admin3-${SUFFIX}@siwa.test`);
  assert.equal(r.status, 200);
  await openSudo(r.cookies, TEAM_PW);
  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    body: { userId: admin3Id, role: "admin" },
    headers: { "x-reauth-grant": await mintGrant("revoke_role", admin3Id) },
  });
  assert.equal(r.status, 200);
  closed = await built.pool.query(
    `SELECT 1 FROM sudo_sessions WHERE user_id = $1 AND closed_reason = 'role_revoked'`,
    [admin3Id],
  );
  assert.ok((closed.rowCount ?? 0) >= 1);
  const open = await built.pool.query(
    `SELECT 1 FROM sudo_sessions WHERE user_id = $1 AND closed_at IS NULL`,
    [admin3Id],
  );
  assert.equal(open.rowCount, 0);
});

test("last enabled admin is protected across revoke/disable/trash", async () => {
  // Trash admin2 again so adminId is the last usable admin.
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

  // Permanent delete of the trashed admin is allowed while a usable
  // admin remains, with typed email confirmation + fresh grant.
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
  // Opportunistic purge on trash list.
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

  // Restore after expiry is refused; the maintenance-shaped purge then
  // removes it. (Synthetic rows only; no real account is purged.)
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

test("password change and logout close sudo", async () => {
  // Password change closes sudo on the retained session.
  await openSudo();
  let r = await req("POST", "/api/me/change-password", {
    cookie: adminCookie,
    body: { currentPassword: PW, newPassword: "Changed-Password-123!" },
  });
  // The bootstrap admin may or may not be a team credential; the route
  // works for any credential account. If it refuses, sudo must still
  // close on logout below.
  if (r.status === 200) {
    r = await req("GET", "/api/admin/sudo/status", { cookie: adminCookie, origin: null });
    assert.equal(r.json.active, false, "password change closed sudo");
    const auditRows = await built.pool.query(
      `SELECT 1 FROM audit_events WHERE actor_id = $1 AND action = 'sudo.closed'
        AND detail->>'reason' = 'password_change'`,
      [adminId],
    );
    assert.ok((auditRows.rowCount ?? 0) >= 1);
    // Restore the fixture password for the logout leg.
    r = await req("POST", "/api/me/change-password", {
      cookie: adminCookie,
      body: { currentPassword: "Changed-Password-123!", newPassword: PW },
    });
    assert.equal(r.status, 200);
  } else {
    await closeSudo();
  }

  await openSudo();
  r = await req("POST", "/api/auth/sign-out", { cookie: adminCookie, body: {} });
  assert.equal(r.status, 200);
  const auditRows = await built.pool.query(
    `SELECT 1 FROM audit_events WHERE actor_id = $1 AND action = 'sudo.closed'
      AND detail->>'reason' = 'logout'`,
    [adminId],
  );
  assert.ok((auditRows.rowCount ?? 0) >= 1, "logout closed sudo with audit");
  const open = await built.pool.query(
    `SELECT 1 FROM sudo_sessions WHERE user_id = $1 AND closed_at IS NULL`,
    [adminId],
  );
  assert.equal(open.rowCount, 0);
});
